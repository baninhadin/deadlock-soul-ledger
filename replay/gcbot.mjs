// Our own tiny "deadlock-api": a headless Steam account that asks Deadlock's game server for a match's replay key.
// The request needs only the match ID. The reply carries the replay key (salt) and the server group, which build the address:
//   http://replay<group>.valve.net/1422450/<match>_<salt>.dem.bz2
// Run once by hand to log the bot account in:   node replay\\gcbot.mjs login
// Try one match:                                node replay\\gcbot.mjs ask 151398445
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import protobuf from 'protobufjs';

export const APP_ID = 1422450;
const HELLO = 4006, WELCOME = 4004;                                  // the game-server handshake (GC SDK base messages)
const GET_MATCH_METADATA = 9167, GET_MATCH_METADATA_RESPONSE = 9168;
const GET_MATCH_HISTORY = 9112, GET_MATCH_HISTORY_RESPONSE = 9113;
const PROTO_MASK = 0x80000000;
const MIN_GAP_MS = 20e3;                                             // the ingest tool waits this long between requests; Steam rate-limits faster callers
const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const TOKEN_FILE = join(process.env.LEDGER_OUT || join(ROOT, 'out'), 'gcbot.json');

// only the messages we use, copied from Valve's public definitions (SteamDatabase/GameTracking-Deadlock)
const schema = protobuf.parse(`
    syntax = "proto2";
    message ClientHello { optional uint32 version = 1; optional uint32 client_session_need = 3; optional uint32 client_language = 6; optional uint32 platform_id = 9; }
    message MatchMetaDataRequest { optional uint64 match_id = 1; optional uint32 metadata_salt = 3; optional uint32 target_account_id = 4; }
    message MatchMetaDataResponse { optional int32 result = 1; optional uint32 replay_salt = 2; optional uint32 metadata_salt = 3;
        optional uint32 replay_valid_through = 4; optional uint32 replay_group_id = 5; optional uint32 replay_processing_through = 6; }
    message HistoryRequest { optional uint32 account_id = 1; optional uint64 continue_cursor = 2; optional int32 game_mode = 4; optional int32 match_mode = 5; }
    message HistoryMatch { optional uint64 match_id = 1; optional uint32 hero_id = 2; optional uint32 match_duration_s = 3; optional uint32 start_time = 4;
        optional uint32 match_result = 5; optional uint32 player_kills = 7; optional uint32 player_deaths = 8; optional uint32 player_assists = 9;
        optional int32 match_mode = 19; optional int32 game_mode = 20; }
    message HistoryResponse { optional int32 result = 1; optional uint64 continue_cursor = 2; repeated HistoryMatch matches = 3; }
`, { keepCase: true }).root;
const T = { hello: schema.lookupType('ClientHello'), ask: schema.lookupType('MatchMetaDataRequest'), answer: schema.lookupType('MatchMetaDataResponse'),
    historyAsk: schema.lookupType('HistoryRequest'), history: schema.lookupType('HistoryResponse') };

export const encodeAsk = matchId => Buffer.from(T.ask.encode(T.ask.create({ match_id: matchId })).finish());
export const decodeAnswer = bytes => T.answer.toObject(T.answer.decode(bytes), { longs: Number, defaults: true });
export const encodeHistoryAsk = (accountId, cursor = 0, filter = {}) => Buffer.from(T.historyAsk.encode(T.historyAsk.create({ account_id: accountId, ...(cursor ? { continue_cursor: cursor } : {}), ...filter })).finish());
export const decodeHistory = bytes => T.history.toObject(T.history.decode(bytes), { longs: Number, defaults: true });
export const encodeAnswer = values => Buffer.from(T.answer.encode(T.answer.create(values)).finish());      // used by the tests

/** What a reply means for us. 'ready' carries the address. */
export function interpret(matchId, answer) {
    const base = { 1: 'ready', 2: 'forbidden', 3: 'later', 4: 'later', 5: 'ratelimited', 6: 'invalid', 7: 'inflight', 8: 'later' }[answer.result] || 'error';
    if (base !== 'ready') return { state: base, code: answer.result };
    return {
        state: 'ready', code: 1, url: replayAddress(matchId, answer.replay_group_id, answer.replay_salt),
        validThrough: answer.replay_valid_through ? answer.replay_valid_through * 1000 : 0,
    };
}
export const replayAddress = (matchId, group, salt) => `http://replay${group}.valve.net/${APP_ID}/${matchId}_${salt}.dem.bz2`;

const readToken = () => existsSync(TOKEN_FILE) ? JSON.parse(readFileSync(TOKEN_FILE, 'utf8')) : null;
export const botConfigured = () => !!readToken()?.refreshToken;

export class GcBot {
    constructor(log = console.log) {
        this.log = log;
        this.state = 'off';                 // off, connecting, handshake, ready, blocked
        this.client = null;
        this.pending = null;                // { type, resolve, timer }
        this.lastRequest = 0;
        this.queue = Promise.resolve();
        this.blockedUntil = 0;              // history requests
        this.keysBlockedUntil = 0;          // key requests: Steam limits them separately
        this.limitStreak = 0;               // consecutive rate-limit answers: each one doubles the pause
        this.account = '';
    }

    status() { return { state: this.state, account: this.account, blockedUntil: this.keysBlockedUntil }; }

    start() {
        const token = readToken();
        if (!token?.refreshToken) { this.state = 'off'; return false; }
        const SteamUser = createRequire(import.meta.url)('steam-user');
        this.account = token.account || '';
        this.client = new SteamUser({ autoRelogin: true, dataDirectory: null, enablePicsCache: false, machineIdType: SteamUser.EMachineIDType.PersistentRandom });
        const c = this.client;
        c.on('loggedOn', () => { this.log(`gcbot: logged in as ${this.account || 'the bot account'}`); this.state = 'handshake'; c.gamesPlayed([APP_ID]); this.#hello(); });
        c.on('error', error => { this.state = 'off'; this.log(`gcbot: Steam error ${error.message}${error.eresult ? ` (eresult ${error.eresult})` : ''}`); });
        c.on('disconnected', (eresult, message) => { this.state = 'connecting'; this.log(`gcbot: disconnected (${message || eresult}), reconnecting`); });
        c.on('receivedFromGC', (appid, msgType, payload) => this.#fromGc(appid, msgType, payload));
        this.state = 'connecting';
        c.logOn({ refreshToken: token.refreshToken });
        return true;
    }

    stop() { try { this.client?.logOff(); } catch { /* already gone */ } this.state = 'off'; }

    #hello() {
        // the game server answers with a welcome; until it does, say hello again every few seconds
        const send = () => {
            if (this.state !== 'handshake') return;
            this.client.sendToGC(APP_ID, HELLO, {}, Buffer.from(T.hello.encode(T.hello.create({ client_session_need: 0, client_language: 0 })).finish()));
            this.handshakeTimer = setTimeout(send, 5000);
            this.handshakeTimer.unref?.();
        };
        send();
    }

    #fromGc(appid, msgType, payload) {
        if (appid !== APP_ID) return;
        const type = msgType & ~PROTO_MASK;
        if (type === WELCOME) { clearTimeout(this.handshakeTimer); this.state = 'ready'; this.log('gcbot: the game server welcomed us'); return; }
        if (this.pending?.type === type) { clearTimeout(this.pending.timer); const p = this.pending; this.pending = null; p.resolve(p.decode(payload)); }
    }

    /** Sends one request and waits for its reply. Requests are queued and spaced out; never more than one is in flight. */
    #call(sendType, bytes, replyType, decode, timeoutAnswer) {
        const run = async () => {
            if (this.state !== 'ready') return { notReady: true };
            const isKey = sendType === GET_MATCH_METADATA;
            if (Date.now() < (isKey ? this.keysBlockedUntil : this.blockedUntil)) return { limited: true };
            const wait = this.lastRequest + MIN_GAP_MS - Date.now();
            if (wait > 0) await new Promise(r => setTimeout(r, wait));
            this.lastRequest = Date.now();
            const answer = await new Promise(resolve => {
                this.pending = { type: replyType, decode, resolve, timer: setTimeout(() => { this.pending = null; resolve(timeoutAnswer); }, 30e3) };
                this.client.sendToGC(APP_ID, sendType, {}, bytes);
            });
            if (answer.result === 5 && !isKey) { this.blockedUntil = Date.now() + 15 * 60e3; this.log('gcbot: history requests rate limited, pausing 15 minutes'); }
            else if (answer.result === 5) {
                const minutes = Math.min(15 * 2 ** this.limitStreak, 240);       // 15, 30, 60, 120, 240: Steam kept limiting after a flat 15 minutes
                this.limitStreak++;
                this.keysBlockedUntil = Date.now() + minutes * 60e3;
                this.log(`gcbot: key requests rate limited by Steam, pausing ${minutes} minutes`);
            } else if (isKey && answer.result === 1) this.limitStreak = 0;
            return answer;
        };
        const next = this.queue.then(run, run);
        this.queue = next.catch(() => {});
        return next;
    }

    /** Asks for one match's replay key. */
    async requestReplay(matchId) {
        const answer = await this.#call(GET_MATCH_METADATA, encodeAsk(matchId), GET_MATCH_METADATA_RESPONSE, decodeAnswer, { result: 8 });
        if (answer.notReady) return { state: 'notready', code: -1 };
        if (answer.limited) return { state: 'ratelimited', code: 5 };
        const outcome = interpret(matchId, answer);
        this.log(`gcbot: match ${matchId} -> ${outcome.state}`);
        return outcome;
    }

    /** The newest matches of an account, straight from the game server: { result, matches: [{ match_id, start_time, match_mode, game_mode, ... }] } */
    async requestHistory(accountId, cursor = 0, filter = {}) {
        const answer = await this.#call(GET_MATCH_HISTORY, encodeHistoryAsk(accountId, cursor, filter), GET_MATCH_HISTORY_RESPONSE, decodeHistory, { result: 8, matches: [] });
        if (answer.notReady) return { result: -1, matches: [] };
        if (answer.limited) return { result: 5, matches: [] };
        return answer;
    }
}

// ---------------------------------------------------------------------------------------------- command line
async function prompt(question, hidden = false) {
    const { createInterface } = await import('node:readline');
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = text => { if (text.includes(question)) process.stdout.write(question); };
    return new Promise(done => rl.question(question, answer => { rl.close(); if (hidden) process.stdout.write('\n'); done(answer.trim()); }));
}

async function login() {
    const { LoginSession, EAuthTokenPlatformType, EAuthSessionGuardType } = createRequire(import.meta.url)('steam-session');
    console.log('Log in the spare Steam account that will act as the bot. Nothing you type is stored except the login token.');
    const accountName = await prompt('Steam account name: ');
    const password = await prompt('Password (hidden): ', true);
    const session = new LoginSession(EAuthTokenPlatformType.SteamClient);
    const done = new Promise((resolve, reject) => { session.on('authenticated', resolve); session.on('timeout', () => reject(new Error('login timed out'))); session.on('error', reject); });
    const started = await session.startWithCredentials({ accountName, password });
    if (started.actionRequired) {
        const guard = started.validActions.find(a => a.type === EAuthSessionGuardType.DeviceCode || a.type === EAuthSessionGuardType.EmailCode);
        if (guard) {
            const code = await prompt(guard.type === EAuthSessionGuardType.EmailCode ? `Steam Guard code sent to ${guard.detail}: ` : 'Steam Guard code from your phone app: ');
            await session.submitSteamGuardCode(code);
        } else console.log('Approve the login in the Steam mobile app now.');
    }
    await done;
    mkdirSync(dirname(TOKEN_FILE), { recursive: true });
    writeFileSync(TOKEN_FILE, JSON.stringify({ account: accountName, refreshToken: session.refreshToken, savedAt: Date.now() }, null, 2));
    console.log(`Logged in. The login token is saved to ${TOKEN_FILE}. Keep that file private.`);
    process.exit(0);
}

async function ask(matchId) {
    const bot = new GcBot(text => console.log(text));
    if (!bot.start()) { console.log('No bot login yet. Run: node replay\\gcbot.mjs login'); process.exit(1); }
    for (let i = 0; i < 60 && bot.state !== 'ready'; i++) await new Promise(r => setTimeout(r, 1000));
    if (bot.state !== 'ready') { console.log(`The game server did not welcome us (state ${bot.state}).`); process.exit(2); }
    const outcome = await bot.requestReplay(matchId);
    console.log('result:', JSON.stringify({ ...outcome, url: outcome.url ? outcome.url.replace(/_\d+\./, '_<salt>.') : undefined }));
    process.exit(0);
}

async function history(accountId) {
    const bot = new GcBot(text => console.log(text));
    if (!bot.start()) { console.log('No bot login yet. Run: node replay\\gcbot.mjs login'); process.exit(1); }
    for (let i = 0; i < 60 && bot.state !== 'ready'; i++) await new Promise(r => setTimeout(r, 1000));
    const answer = await bot.requestHistory(accountId);
    console.log('result code', answer.result, '| matches', answer.matches.length);
    for (const m of answer.matches.slice(0, 12)) console.log(m.match_id, new Date(m.start_time * 1000).toLocaleString('en-GB'), `${Math.round(m.match_duration_s / 60)}min`, `K/D/A ${m.player_kills}/${m.player_deaths}/${m.player_assists}`, 'mode', m.match_mode, '/', m.game_mode);
    process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const [command, argument] = process.argv.slice(2);
    if (command === 'login') await login();
    else if (command === 'ask' && Number(argument)) await ask(Number(argument));
    else if (command === 'history' && Number(argument)) await history(Number(argument));
    else console.log('usage: node replay\\gcbot.mjs login | ask <matchId> | history <accountId>');
}
