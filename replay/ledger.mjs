// The Soul Ledger app. One hidden process that runs the website, the replay collector and the Cloudflare tunnel.
//   node replay\ledger.mjs         run (ledger.bat start does this with no window)
// Logs: out/logs/ledger.log (rotated). Control page: /admin. Health: /healthz.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createAdmin } from './admin.mjs';
import { startBackups } from './backup.mjs';
import { createFetcher, ownerAccount } from './fetcher.mjs';
import { GAME_LOG, followFile, matchTracker, parseLobbyLine } from './gamelog.mjs';
import { GcBot, botConfigured } from './gcbot.mjs';
import { ROOT, OUT, db, expireVisitorMatches, getMeta, listPlayers, exclude, noteOwnMatch, setMeta, sweepExcluded } from './store.mjs';
import { createWebHandler, invalidateLists, warmFriends } from './web.mjs';

const PORT = Number(process.env.PORT) || 8126;
const started = Date.now();
const LOGS = join(OUT, 'logs');
const LOG = join(LOGS, 'ledger.log');
const PIDFILE = join(OUT, `ledger-${PORT}.pid`);     // per port, so a test copy on another port never hides the real one
mkdirSync(LOGS, { recursive: true });

// ---- log with rotation: 5 MB per file, three kept ----
function log(text) {
    const line = `${new Date().toLocaleString('sv-SE').replace(',', '')}  ${text}\n`;
    try {
        if (existsSync(LOG) && statSync(LOG).size > 5 * 2 ** 20) {
            rmSync(`${LOG}.3`, { force: true });
            for (const n of [2, 1]) if (existsSync(`${LOG}.${n}`)) renameSync(`${LOG}.${n}`, `${LOG}.${n + 1}`);
            renameSync(LOG, `${LOG}.1`);
        }
        appendFileSync(LOG, line);
    } catch { /* logging must never take the site down */ }
}

// ---- supervised child programs: no window, restarted with a growing pause, killed with us ----
const children = new Map();
function supervise(name, command, args, { keep = () => true } = {}) {
    const info = { running: false, pid: 0, restarts: 0, since: 0, lastExit: '', stopping: false, child: null };
    children.set(name, info);
    let delay = 2000;
    const launch = () => {
        const child = spawn(command, args, { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        Object.assign(info, { running: true, pid: child.pid, since: Date.now(), child });
        log(`${name}: started (pid ${child.pid})`);
        const forward = chunk => String(chunk).split(/\r?\n/).filter(l => l && keep(l)).forEach(l => log(`${name}: ${l.slice(0, 300)}`));
        child.stdout.on('data', forward);
        child.stderr.on('data', forward);
        child.on('error', error => log(`${name}: could not start: ${error.message}`));
        child.on('exit', (code, signal) => {
            info.running = false;
            info.lastExit = `code ${code ?? signal} after ${Math.round((Date.now() - info.since) / 1000)} s`;
            if (info.stopping) return;
            if (Date.now() - info.since > 60000) delay = 2000;       // it ran well for a while: forget the earlier trouble
            info.restarts++;
            log(`${name}: exited (${info.lastExit}), restarting in ${delay / 1000} s`);
            setTimeout(launch, delay);
            delay = Math.min(delay * 2, 60000);
        });
    };
    launch();
}
const stopChild = name => { const info = children.get(name); if (info?.child && info.running) { info.child.kill(); } };

// the tunnel only needs its warnings and connection changes in the log (NO_TUNNEL=1 is for testing next to the live site)
if (!process.env.NO_TUNNEL) supervise('tunnel', 'cloudflared', ['tunnel', '--config', join(ROOT, 'tunnel.yml'), 'run'], { keep: l => /\bERR\b|\bWRN\b|Registered tunnel|Unregistered|Retrying|Lost connection/.test(l) });

// ---- the app ----
if (!process.env.LEDGER_OUT && !getMeta('sweptExcluded1', false)) { log(`set aside ${sweepExcluded()} bot and side-mode matches`); setMeta('sweptExcluded1', true); }

// the spare Steam account that asks the game server for replay keys; stays off until it has been logged in once
const bot = new GcBot(log);
if (botConfigured() && !process.env.NO_BOT) bot.start();

const fetcher = process.env.NO_FETCH
    ? { status: () => ({ phase: 'disabled for testing', queue: {} }), pause() {}, resume() {}, refreshNow() {}, stop() {} }
    : createFetcher(log, { bot });
const supervisor = {
    status: () => Object.fromEntries([...children].map(([name, i]) => [name, { running: i.running, pid: i.pid, restarts: i.restarts, since: i.since, lastExit: i.lastExit }])),
    restart: name => { log(`${name}: restart requested`); stopChild(name); },
};
const health = () => ({ ok: true, uptime: Math.round((Date.now() - started) / 1000), tunnel: children.get('tunnel')?.running ? 'up' : 'down' });
const handle = createWebHandler({ admin: createAdmin({ log, fetcher, supervisor, health, bot }), health, fetcher });

const server = createServer((request, response) => {
    handle(request, response).catch(error => {
        log(`${request.method} ${request.url}: ${error.stack || error.message}`);
        if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        response.end('Something broke on our end. Try again in a moment.');
    });
});
server.keepAliveTimeout = 120000;
server.headersTimeout = 125000;
server.requestTimeout = 30000;
// a port that is already taken means another copy is serving: say so and stop instead of idling
server.on('error', error => { log(`cannot start: ${error.message}`); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => {
    writeFileSync(PIDFILE, String(process.pid));
    log(`Soul Ledger up on http://127.0.0.1:${PORT}`);
    warmFriends();
});

// matches that only visitors asked for and nobody opened for two weeks lose their data (a match can be asked for again while Valve still has its replay).
// Anything with a followed player in it stays. The setting expireDays turns it off with 0.
if (!process.env.NO_EXPIRE) {
    const expire = () => {
        try {
            const days = getMeta('expireDays', 14);
            if (!days) return;
            const core = new Set([...listPlayers().filter(p => p.source !== 'visitor').map(p => String(p.account_id)), String(ownerAccount() ?? '')]);
            const gone = expireVisitorMatches(core, { days });
            if (gone.length) { log(`expired ${gone.length} idle visitor matches: ${gone.join(' ')}`); invalidateLists(); }
        } catch (error) { log(`expiry failed: ${error.message}`); }
    };
    setTimeout(expire, 2 * 60e3).unref();
    setInterval(expire, 6 * 3600e3).unref();
}

// test copies (their own LEDGER_OUT) must never write into the real backup
if (!process.env.LEDGER_OUT && !process.env.NO_BACKUP) startBackups(log);

// matches of the person who plays on this PC, straight from the game's own log: known at the first minute, not hours later.
// The first listed player is the owner of this PC. A replay takes about 5 minutes after the end to be ready, so ask then.
if (!process.env.LEDGER_OUT && !process.env.NO_GAMELOG) {
    const OWN_DELAY_MS = 4 * 60e3;
    const owner = ownerAccount;
    const track = matchTracker({
        started: ({ matchId, startedAt }) => { if (owner()) { noteOwnMatch(matchId, startedAt.getTime(), startedAt.getTime() + 90 * 60e3, owner()); log(`game log: match ${matchId} started`); } },
        ended: ({ matchId, startedAt, endedAt, real, minutes }) => {
            if (!owner()) return;
            // a lobby that opens and closes within minutes never became a game (everyone failed to load): there is no replay to wait for.
            // The 2-second blip at launch is different: that is your previous match, which is finished.
            if (minutes * 60 >= 10 && minutes < 5) {
                noteOwnMatch(matchId, startedAt.getTime(), 0, owner());
                exclude(matchId, 'never started: the lobby closed after ' + Math.max(1, Math.round(minutes)) + ' min, so there is no replay');
                log(`game log: match ${matchId} never started (lobby open ${minutes.toFixed(1)} min), skipping`);
                return;
            }
            // at launch the game reports the lobby of your previous match for two seconds: that match is already over
            const when = real ? endedAt.getTime() + OWN_DELAY_MS : Date.now();
            noteOwnMatch(matchId, real ? startedAt.getTime() : endedAt.getTime() - 40 * 60e3, when, owner());
            log(`game log: match ${matchId} ${real ? 'ended' : 'was your last match'}, asking for its replay ${real ? 'in 4 minutes' : 'now'}`);
        },
    });
    followFile(GAME_LOG, line => { const event = parseLobbyLine(line); if (event) track(event); });
}

// one bad request must never take the site down; anything else is logged
process.on('uncaughtException', error => log(`uncaught: ${error.stack}`));
process.on('unhandledRejection', error => log(`unhandled: ${error?.stack || error}`));

let leaving = false;
function shutdown(reason) {
    if (leaving) return;
    leaving = true;
    log(`shutting down (${reason})`);
    fetcher.stop();
    for (const info of children.values()) { info.stopping = true; if (info.child && info.running) { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(info.child.pid), '/T', '/F'], { windowsHide: true }); else info.child.kill(); } }
    try { db.close(); } catch { /* already closed */ }
    rmSync(PIDFILE, { force: true });
    process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => shutdown(signal));
process.on('exit', () => { for (const info of children.values()) { info.stopping = true; if (info.running) { try { info.child.kill(); } catch { /* gone already */ } } } });
