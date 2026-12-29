// Background replay collector: asks deadlock-api for each friend's match history, downloads the replays one at a time,
// reads each with replay.mjs, keeps the small result in the store and deletes the 250 MB file.
// A match shared by several friends is fetched once. Matches already sitting in the game's replay folder are read from there.
import { execFile, spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, watch } from 'node:fs';
import { open } from 'node:fs/promises';
import { constants as osConstants, setPriority } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createZstdDecompress } from 'node:zlib';
import { announce } from './discord.mjs';
import { ingestKey } from './ingest.mjs';
import { DOWNLOADS, dataFreeBytes, OUT, VISITOR_RANK, getMeta, holdUpgrade, keylessWaiting, listPlayers, markChecked, newestWaiting, nextToFetch, nextWithoutSlices, noteWanted, queueCounts, saveHistory, twoQueues, saveKey, saveMatch, setMeta, setState, db } from './store.mjs';

const API = 'https://api.deadlock-api.com/v1';
const AGENT = { 'User-Agent': 'soul-ledger/1.0' };
const GAME_REPLAYS = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Deadlock\\game\\citadel\\replays';
const READER = fileURLToPath(new URL('./replay.mjs', import.meta.url));
const SLICER = fileURLToPath(new URL('./slices.mjs', import.meta.url));
const TEMP = DOWNLOADS;

const STEAM_KEYS_PER_HOUR = 3;          // the API's limit for keys it has to ask Steam for, without an API key
const MIN_FREE_GB = 15;
const VISITORS_PER_ROUND = 4;
const RETRY_NO_KEY_MS = 3600e3;        // asking the database is free; only Steam is capped (3 an hour), and that is counted separately
// a dropped connection is usually gone on the next try: wait 10 min, then 1 h, then 6 h, then daily, until the replay is too old
const retryAfterFailure = tries => Date.now() + Math.min(24 * 3600e3, 10 * 60e3 * 6 ** Math.max(0, tries - 1));
const HISTORY_EVERY_MS = 5 * 60e3;             // a match you just finished shows up in the history within minutes: look every five
const RETRY_NEW_MATCH_MS = 5 * 60e3;           // a key may be uploaded any minute after a match, so look often for the first day
const ONLY_ASK_STEAM_YOUNGER_THAN_S = 21 * 86400;
const REPLAYS_KEPT_S = 33 * 86400;        // Valve's copy is gone after about a month (the oldest we ever fetched was 30.6 days); keys from Steam stop at 21 days
const sleep = ms => new Promise(done => setTimeout(done, ms));

async function getJson(url) {
    const response = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw Object.assign(new Error(`${response.status} from ${new URL(url).pathname}`), { status: response.status });
    return response.json();
}

const gameRunning = () => new Promise(done => execFile('tasklist', ['/FI', 'IMAGENAME eq deadlock.exe'], { windowsHide: true },
    (error, stdout) => done(!error && stdout.toLowerCase().includes('deadlock.exe'))));

/** Runs the replay reader in its own process (it needs 0.8 to 1.5 GB and gives it all back when it exits). */
function readReplay(file, id, note) {
    const temporary = join(OUT, 'matches', `${id}.tmp`);
    const richTemporary = join(OUT, 'matches', `${id}.rich.tmp`);
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['--max-old-space-size=1500', '--disable-warning=ExperimentalWarning', READER, file, temporary, richTemporary], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        try { setPriority(child.pid, osConstants.priority.PRIORITY_BELOW_NORMAL); } catch { /* the reader still works at normal priority */ }
        let stderr = '';
        child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-400); });
        const timer = setTimeout(() => child.kill(), 40 * 60e3);       // a Raspberry Pi needs about ten minutes for a big replay: be patient
        child.on('error', reject);
        child.on('close', code => {
            clearTimeout(timer);
            try {
                if (code !== 0 || !existsSync(temporary)) throw new Error((stderr || `reader exited with ${code}`).trim());
                saveMatch(id, readFileSync(temporary, 'utf8'), note, existsSync(richTemporary) ? readFileSync(richTemporary) : '');
                resolve();
            } catch (error) { reject(error); } finally { rmSync(temporary, { force: true }); rmSync(richTemporary, { force: true }); }
        });
    });
}

/** Builds the small per-tab views for one match that has its full extract; true if it did one (the extract is large, so a child process does it). */
function buildOneSlices() {
    const id = nextWithoutSlices();
    if (!id) return Promise.resolve(false);
    return new Promise(resolve => {
        const child = spawn(process.execPath, ['--max-old-space-size=2000', '--disable-warning=ExperimentalWarning', SLICER, String(id)], { windowsHide: true, stdio: 'ignore' });
        try { setPriority(child.pid, osConstants.priority.PRIORITY_BELOW_NORMAL); } catch { /* fine at normal priority */ }
        const timer = setTimeout(() => child.kill(), 30 * 60e3);
        child.on('error', () => { clearTimeout(timer); resolve(false); });
        child.on('close', code => { clearTimeout(timer); resolve(code === 0); });
    });
}

/** Fetches the replay into target.part, picking up from the bytes already on disk when the connection drops (Valve's server cuts big files now and then). */
async function fetchWithResume(url, part) {
    let total = 0;
    for (let attempt = 1; ; attempt++) {
        let have = existsSync(part) ? statSync(part).size : 0;
        try {
            const response = await fetch(url, { headers: have ? { ...AGENT, Range: `bytes=${have}-` } : AGENT, signal: AbortSignal.timeout(20 * 60e3) });
            if (response.status === 404) throw Object.assign(new Error('replay no longer on Valve servers'), { gone: true });
            if (response.status === 416 && have) break;                          // the file on disk is already complete
            if (!response.ok) throw new Error(`replay server answered ${response.status}`);
            if (response.status === 200 && have) have = 0;                       // the server ignored the range: start from the top
            const whole = /\/(\d+)\s*$/.exec(response.headers.get('content-range') || '')?.[1];
            total = Number(whole || (Number(response.headers.get('content-length') || 0) + have));
            await pipeline(Readable.fromWeb(response.body), createWriteStream(part, { flags: have ? 'a' : 'w' }));
            if (total && statSync(part).size !== total) throw new Error('download ended early');
            break;
        } catch (error) {
            if (error.gone || attempt >= 8) throw error;
            await sleep(2000 * attempt);                                          // then try again from the bytes we already have
        }
    }
}

async function download(url, target) {
    const part = `${target}.part`;
    rmSync(part, { force: true });
    await fetchWithResume(url, part);
    // the files are named .bz2 but are zstd inside, so look before unpacking
    const head = Buffer.alloc(4);
    const file = await open(part, 'r');
    await file.read(head, 0, 4, 0);
    await file.close();
    if (!head.equals(Buffer.from([0x28, 0xb5, 0x2f, 0xfd]))) throw new Error(`unknown replay format ${head.toString('hex')}`);
    await pipeline(createReadStream(part), createZstdDecompress(), createWriteStream(target));
    rmSync(part, { force: true });
}

/** { url, source } or null for no key for now. Keys come from deadlock-api (its database, or a lookup it makes at Steam); our own bot is the last resort. */
async function replayUrl(id, startedSeconds, allowSteam) {
    const local = ingestKey(id);                                          // the ingest tool on this PC saw the key in the game: no waiting for anyone
    if (local) return { url: local, source: 'ingest tool on this PC' };
    const url = `${API}/matches/${id}/salts`;
    try {
        const salts = await getJson(`${url}?disable_steam=true`);          // from their database: no meaningful limit
        if (salts.demo_url) return { url: salts.demo_url, source: 'deadlock-api database' };
    } catch (error) { if (error.status !== 404) throw error; }
    const now = Date.now();
    const asks = (getMeta('steam_asks', [])).filter(t => now - t < 3600e3);
    // the 3 lookups an hour are kept for the newest matches: an older one never spends them while a newer one is waiting.
    // Two more rules, from a match that waited 30 minutes for a key because an old match with no key had spent all three while it was still being played:
    // a match that Steam has just failed to find is not asked again for two hours, and one of the three an hour is always kept for a match from the last four hours
    const tried = Object.fromEntries(Object.entries(getMeta('steam_tried', {})).filter(([, t]) => now - t < 24 * 3600e3));
    const fresh = now / 1000 - startedSeconds < 4 * 3600;
    if (!allowSteam || asks.length >= STEAM_KEYS_PER_HOUR - (fresh ? 0 : 1) || now - (tried[id] || 0) < 2 * 3600e3 || now / 1000 - startedSeconds > ONLY_ASK_STEAM_YOUNGER_THAN_S) { setMeta('steam_asks', asks); return null; }
    setMeta('steam_asks', [...asks, now]);
    setMeta('steam_tried', { ...tried, [id]: now });
    try { const found = (await getJson(url)).demo_url; return found ? { url: found, source: 'deadlock-api, looked up at Steam' } : null; } catch (error) { if (error.status === 404 || error.status === 429) return null; throw error; }
}

// Valve's match-mode numbers worth keeping: unranked, private lobby, ranked, new-player placement
const NORMAL_MATCH_MODES = new Set([1, 2, 4, 8]);

/** The person who plays on this PC: set once in the database (meta ownerAccount), else the first listed player. */
export const ownerAccount = () => getMeta('ownerAccount', null) ?? listPlayers()[0]?.account_id;

export function createFetcher(log, { bot } = {}) {
    const status = { phase: 'starting', job: null, since: Date.now(), paused: false, lastRefresh: 0, wanted: 0, lastError: '' };
    let stopped = false, wake = () => {}, refreshNow = true;
    mkdirSync(TEMP, { recursive: true });
    // a replay you download in game lands in this folder: wake up once it has stopped growing instead of waiting for the next round
    if (existsSync(GAME_REPLAYS)) {
        let settle = 0;
        try { watch(GAME_REPLAYS, () => { clearTimeout(settle); settle = setTimeout(() => wake(), 20000); }).unref(); } catch { /* the folder is checked every round anyway */ }
    }
    for (const stale of readdirSync(TEMP)) rmSync(join(TEMP, stale), { force: true });

    /** Our own Steam bot, for your matches only and only when deadlock-api has no key: asked as soon as the match is due
     *  (4 minutes after it ends), 3 tries a match. Never for backlog: Steam once blocked it a whole day for asking too much. */
    async function botKey(id, started) {
        const age = Date.now() - started;
        if (bot?.state !== 'ready' || Date.now() < bot.keysBlockedUntil || age > 21 * 86400e3) return null;
        const tried = getMeta('botKeyTried', []);                          // kept in the database, so restarts don't reset it
        const mine = JSON.parse(db.prepare('SELECT friends FROM matches WHERE id = ?').get(id)?.friends || '[]').includes(ownerAccount());
        if (!mine || tried.filter(x => x === id).length >= 3) return null;
        // right after a match every try counts; for older ones the bot spends one request an hour at most
        if (age > 24 * 3600e3 && Date.now() - getMeta('botKeyAsked', 0) < 3600e3) return null;
        setMeta('botKeyAsked', Date.now());
        setMeta('botKeyTried', [...tried, id].slice(-100));
        const answer = await bot.requestReplay(id);
        return answer.state === 'ready' ? { url: answer.url, source: 'our Steam bot' } : null;
    }

    const phase = (name, job = null) => Object.assign(status, { phase: name, job, since: Date.now() });
    const idle = ms => new Promise(done => { wake = done; setTimeout(done, ms); });

    /** Valve's game server through our own bot: instant, and says what kind of match it was. Your own account every round, friends at most every 15 minutes (Steam limits how often an account may ask). Otherwise deadlock-api, which lags by hours. */
    const askedBot = new Map();
    async function historyOf(player) {
        const own = player.account_id === ownerAccount();
        if (bot?.state === 'ready' && Date.now() >= bot.blockedUntil && (own || Date.now() - (askedBot.get(player.account_id) || 0) > 15 * 60e3)) {
            askedBot.set(player.account_id, Date.now());
            const answer = await bot.requestHistory(player.account_id);
            if (answer.result === 1) return answer.matches.filter(m => !m.match_mode || NORMAL_MATCH_MODES.has(m.match_mode)).filter(m => !m.game_mode || m.game_mode === 1)
                .map(m => ({ match_id: m.match_id, start_time: m.start_time }));
            log(`bot history for ${player.name}: result ${answer.result}, using deadlock-api`);
        }
        return getJson(`${API}/players/${player.account_id}/match-history`);
    }

    /** every match of every friend, newest first, taking turns so nobody waits for another's whole history */
    async function refresh() {
        phase('asking for histories');
        const turns = new Map();
        for (const player of listPlayers().filter(p => p.source !== 'visitor')) {
            let history;
            try { history = await historyOf(player); }
            catch (error) { log(`history failed for ${player.name}: ${error.message}`); continue; }
            history.sort((a, b) => b.start_time - a.start_time);
            history.forEach((match, position) => {
                const rank = Math.floor(position / 5) * 1e10 + (2e9 - match.start_time) + 1;   // everyone's latest 5, then the next 5, ...
                const seen = turns.get(match.match_id) || { id: match.match_id, started: match.start_time, friends: [], rank };
                seen.rank = Math.min(seen.rank, rank);
                seen.friends.push(player.account_id);
                turns.set(match.match_id, seen);
            });
            await sleep(500);
        }
        // players a visitor added: a few a round, only to keep their history fresh. Which matches get downloaded is up to whoever unlocks them.
        const now = Date.now();
        // a visitor someone looked at in the last day is checked every 10 minutes (new matches appear as locked cards); one seen this week, daily
        const due = listPlayers().filter(p => p.source === 'visitor' && (p.checked_at === 0
            || (p.requested_at > now - 24 * 3600e3 && p.checked_at < now - 10 * 60e3)
            || (p.requested_at > now - 7 * 86400e3 && p.checked_at < now - 24 * 3600e3))).sort((a, b) => a.checked_at - b.checked_at).slice(0, VISITORS_PER_ROUND);
        for (const player of due) {
            try {
                const history = (await getJson(`${API}/players/${player.account_id}/match-history`)).filter(m => m.game_mode === undefined || m.game_mode === 1);
                saveHistory(player.account_id, history);
                markChecked(player.account_id);
                log(`visitor player ${player.account_id}: history refreshed (${history.length} matches)`);
            } catch (error) {
                if (error.status === 404) markChecked(player.account_id);          // nobody by that id: do not ask again today
                else log(`history failed for visitor player ${player.account_id}: ${error.message}`);
            }
            await sleep(500);
        }
        noteWanted([...turns.values()]);
        status.wanted = turns.size;
        status.lastRefresh = Date.now();
        refreshNow = false;
        log(`${turns.size} matches wanted; ${JSON.stringify(queueCounts())}`);
    }

    async function readGameFolder() {
        if (!existsSync(GAME_REPLAYS)) return false;
        for (const name of readdirSync(GAME_REPLAYS)) {
            const id = /^(\d+)\.dem$/.exec(name)?.[1];
            if (!id) continue;
            const file = join(GAME_REPLAYS, name);
            if (Date.now() - statSync(file).mtimeMs < 15000) continue;           // still being written
            const row = db.prepare('SELECT status, rich, attempts FROM matches WHERE id = ?').get(Number(id));
            if (row && (row.rich !== 0 || row.status === 'excluded')) continue;          // already has the full extract, cannot be upgraded, or is not a normal match
            if (row?.status === 'read' && !getMeta('richUpgrade', false)) continue;      // upgrades are switched on in settings
            if ((row?.attempts ?? 0) >= 3) continue;
            phase('reading', { id, from: 'game folder' });
            try { await readReplay(file, Number(id), 'read from the game folder'); saveKey(Number(id), '', 'replay file you saved in the game folder'); log(`${id}  read from your game folder`); if (row?.status !== 'read') await announce(Number(id), log); return true; }
            catch (error) {
                setState(Number(id), 'failed', { note: error.message.slice(0, 200), retryAfter: retryAfterFailure((row?.attempts ?? 0) + 1), attempt: true });
                log(`${id}  failed to read game-folder replay: ${error.message}`);
            }
        }
        return false;
    }

    /** The key queue: matches that were asked for and have no key yet. Asks deadlock-api's database (no real limit), keeps the 3 Steam lookups an hour
     *  for the newest, and uses our own bot only for the owner's matches, unless the 'botKeys' setting is switched off (the ingest tool often delivers only the metadata key, not the replay key). */
    let resolving = false;
    async function resolveKeys() {
        const now = Date.now();
        let looked = 0, found = 0;
        for (const todo of keylessWaiting(now, 15)) {
            const { id, started } = todo;
            if (started > 0 && now - started > REPLAYS_KEPT_S * 1000) { setState(id, 'gone', { note: 'older than 33 days: Valve has deleted the replay' }); continue; }
            status.keying = id;
            looked++;
            try {
                const key = await replayUrl(id, started / 1000, newestWaiting(now - 21 * 86400e3, ownerAccount()).includes(id)) || (getMeta('botKeys', true) ? await botKey(id, started) : null);
                if (key) { saveKey(id, key.url, key.source); found++; }
                else setState(id, 'no_key', { note: 'no replay key yet', retryAfter: now + (now - started < 24 * 3600e3 ? RETRY_NEW_MATCH_MS : RETRY_NO_KEY_MS) });
            } catch (error) { log(`${id}  key lookup failed: ${error.message}`); setState(id, 'no_key', { note: 'key lookup failed, will retry', retryAfter: Date.now() + 120e3 }); }
            await sleep(250);
        }
        status.keying = null;
        if (looked) log(`key queue: looked at ${looked}, found ${found}`);
        return found;
    }
    /** runs beside the downloads, so keys keep being found while a long replay downloads */
    const keyPass = async () => {
        if (resolving || stopped || status.paused) return;
        resolving = true;
        try { await resolveKeys(); } catch (error) { log(`key queue error: ${error.message}`); } finally { resolving = false; status.keying = null; }
    };
    const keyTimer = setInterval(keyPass, 20000);
    keyTimer.unref();

    async function fetchOne(todo) {
        const { id, started } = todo;
        const upgrade = todo.status === 'read';                                  // already on the site: being re-read for the full extract
        const target = join(TEMP, `${id}.dem`);
        // a match on the site is never demoted: it stays read, only its retry time moves (giveUp marks it deprecated for good)
        const hold = (note, retry, giveUp = false, attempt = false) => holdUpgrade(id, { note, retryAfter: retry, giveUp, attempt });
        try {
            if (started > 0 && Date.now() - started > REPLAYS_KEPT_S * 1000) {
                if (upgrade) hold('deprecated: Valve has deleted the replay', 0, true);
                else setState(id, 'gone', { note: 'older than 33 days: Valve has deleted the replay' });
                log(`${id}  too old, Valve keeps replays about 30 days`);
                return;
            }
            // a key saved from an earlier read needs nobody to be asked
            const saved = db.prepare('SELECT replay_url AS url, key_source AS source FROM matches WHERE id = ?').get(id);
            const found = saved?.url ? saved : await replayUrl(id, started / 1000, !upgrade && newestWaiting(Date.now() - 21 * 86400e3, ownerAccount()).includes(id)) || (getMeta('botKeys', true) ? await botKey(id, started) : null);
            if (!found) {
                if (upgrade) {
                    // after 21 days Steam hands out no more keys, so a match with no saved key stays with its old data
                    const hopeless = Date.now() - started > 21 * 86400e3;
                    hold(hopeless ? 'deprecated: no replay key is left for it' : 'upgrade: waiting for a key', Date.now() + RETRY_NO_KEY_MS, hopeless);
                    log(`${id}  upgrade: ${hopeless ? 'no key left, stays deprecated' : 'no key yet'}`);
                } else {
                    setState(id, 'no_key', { note: 'no replay key yet', retryAfter: Date.now() + (Date.now() - started < 24 * 3600e3 ? RETRY_NEW_MATCH_MS : RETRY_NO_KEY_MS) });
                    log(`${id}  no key yet`);
                }
                return;
            }
            saveKey(id, found.url, found.source);
            const begun = Date.now();
            phase('downloading', { id });
            await download(found.url, target);
            const size = statSync(target).size >> 20;
            phase('reading', { id });
            await readReplay(target, id, upgrade ? 'upgraded to the full extract' : 'downloaded');
            if (!upgrade) await announce(id, log);
            log(`${id}  done: ${size} MB in ${Math.round((Date.now() - begun) / 1000)} s${upgrade ? ' (upgrade)' : ''}`);
        } catch (error) {
            if (error.gone) {
                if (upgrade) hold('deprecated: Valve has deleted the replay', 0, true); else setState(id, 'gone', { note: error.message });
                log(`${id}  ${error.message}`);
                return;
            }
            const note = String(error.message).slice(0, 200);
            if (upgrade) hold(note, retryAfterFailure(todo.attempts + 1), todo.attempts + 1 >= 5, true);
            else setState(id, 'failed', { note, retryAfter: retryAfterFailure(todo.attempts + 1), attempt: true });
            log(`${id}  failed (${todo.attempts + 1}): ${error.message}`);
            status.lastError = `${id}: ${error.message}`;
            await idle(30000);
        } finally {
            rmSync(target, { force: true });
            rmSync(`${target}.part`, { force: true });
        }
    }

    async function loop() {
        while (!stopped) {
            try {
                if (status.paused) { phase('paused'); await idle(5000); continue; }
                if (refreshNow || Date.now() - status.lastRefresh > HISTORY_EVERY_MS) await refresh();
                if (dataFreeBytes() < MIN_FREE_GB * 2 ** 30) { if (!status.phase.startsWith('stopped')) log(`downloads stopped: less than ${MIN_FREE_GB} GB free for replays`); phase(`stopped: less than ${MIN_FREE_GB} GB free`); await idle(10 * 60e3); continue; }
                // off by default: downloads and low-priority reading run while you play. Set the 'pauseWhilePlaying' setting to true to hold them.
                if (getMeta('pauseWhilePlaying', false) && await gameRunning()) { phase('waiting: Deadlock is running'); await idle(60000); continue; }
                if (await readGameFolder()) continue;
                if (await buildOneSlices()) continue;
                const todo = nextToFetch(Date.now());
                if (todo) { await fetchOne(todo); await sleep(2000); continue; }
                phase('idle: nothing left to fetch');
                await idle(5 * 60e3);
            } catch (error) {
                status.lastError = error.message;
                log(`fetcher loop error: ${error.stack || error.message}`);
                await idle(60000);
            }
        }
    }
    loop();

    return {
        status: () => ({ ...status, queue: { ...queueCounts(), ...(() => { const q = twoQueues(); return { keyQueue: q.keys, downloadQueue: q.downloads }; })() } }),
        pause: () => { status.paused = true; },
        resume: () => { status.paused = false; wake(); },
        /** after a friend is added: look at their history now instead of within the hour */
        refreshNow: () => { refreshNow = true; wake(); keyPass(); },
        stop: () => { stopped = true; clearInterval(keyTimer); wake(); },
    };
}
