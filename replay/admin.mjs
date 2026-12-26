// /admin: password-protected control page. Add or remove friends, pause the downloader, see what is running, read the log.
// The password is chosen once from this PC (localhost only), stored as a scrypt hash, never in chat or in the repo.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { OUT, getMeta, listPlayers, addPlayer, removePlayer, setMeta, dataSummary } from './store.mjs';
import { isWebhook, post } from './discord.mjs';
import { resolvePlayer } from './steam.mjs';
import { ADMIN, SECURITY, TYPES, finish, invalidateLists, isLocal, sendText } from './web.mjs';

const scryptAsync = promisify(scrypt);
const SESSION_MS = 12 * 3600e3;
const sessions = new Map();               // token -> expiry
const attempts = new Map();               // ip -> [timestamps]

const PAGE_HEADERS = {
    ...SECURITY,
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'X-Robots-Tag': 'noindex, nofollow',
};
const json = (request, response, status, value) => finish(request, response, status, { type: TYPES.json, body: Buffer.from(JSON.stringify(value)) }, 'no-store', PAGE_HEADERS);

async function hash(password, salt = randomBytes(16)) {
    return { salt: salt.toString('hex'), hash: (await scryptAsync(password, salt, 64)).toString('hex') };
}
async function passwordMatches(password) {
    const stored = getMeta('admin');
    if (!stored) return false;
    const candidate = await scryptAsync(password, Buffer.from(stored.salt, 'hex'), 64);
    return timingSafeEqual(candidate, Buffer.from(stored.hash, 'hex'));
}
const cookieToken = request => /(?:^|;\s*)sl_admin=([a-f0-9]{64})/.exec(request.headers.cookie || '')?.[1];
const signedIn = request => { const t = cookieToken(request); return !!t && (sessions.get(t) || 0) > Date.now(); };
const clientKey = request => request.headers['cf-connecting-ip'] || request.socket.remoteAddress;

function throttled(request) {
    const key = clientKey(request), now = Date.now();
    const recent = (attempts.get(key) || []).filter(t => now - t < 10 * 60e3);
    attempts.set(key, recent);
    return recent.length >= 5;
}
const failed = request => attempts.get(clientKey(request))?.push(Date.now());

async function body(request) {
    let size = 0;
    const chunks = [];
    for await (const chunk of request) { size += chunk.length; if (size > 4096) throw new Error('Too large'); chunks.push(chunk); }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

export function createAdmin({ log, fetcher, supervisor, health, bot }) {
    const tailLog = lines => {
        const file = join(OUT, 'logs', 'ledger.log');
        return existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(-lines).join('\n') : '';
    };

    return async function admin(request, response, target) {
        try {
            const path = target.pathname;
            // the three static files of the page itself
            const file = { '/admin': ['index.html', TYPES.html], '/admin/admin.js': ['admin.js', TYPES.js], '/admin/admin.css': ['admin.css', TYPES.css], '/admin/theme.js': ['theme.js', TYPES.js] }[path];
            if (file && request.method === 'GET') {
                return finish(request, response, 200, { type: file[1], body: readFileSync(join(ADMIN, file[0])) }, 'no-store', PAGE_HEADERS);
            }
            if (!path.startsWith('/admin/api/')) return sendText(request, response, 404, 'Not found');
            // every call from here on must come from this site's own script: JSON only, with a header a form cannot send
            const wantsBody = request.method !== 'GET';
            if (wantsBody && (request.headers['x-admin'] !== '1' || !/^application\/json/.test(request.headers['content-type'] || ''))) return json(request, response, 400, { error: 'Bad request' });

            if (path === '/admin/api/state') {
                return json(request, response, 200, { configured: !!getMeta('admin'), signedIn: signedIn(request), canSetUp: isLocal(request) });
            }
            if (path === '/admin/api/setup' && request.method === 'POST') {
                if (getMeta('admin')) return json(request, response, 409, { error: 'A password is already set' });
                if (!isLocal(request)) return json(request, response, 403, { error: 'Set the password from the PC itself (http://127.0.0.1:8126/admin)' });
                const { password } = await body(request);
                if (typeof password !== 'string' || password.length < 10) return json(request, response, 400, { error: 'Use at least 10 characters' });
                setMeta('admin', await hash(password));
                log('admin password set');
                return json(request, response, 200, { ok: true });
            }
            if (path === '/admin/api/login' && request.method === 'POST') {
                if (throttled(request)) return json(request, response, 429, { error: 'Too many tries. Wait ten minutes.' });
                failed(request);      // counted before the slow check, so a burst of guesses cannot slip past the limit; cleared on success
                const { password } = await body(request);
                if (typeof password !== 'string' || !(await passwordMatches(password))) {
                    log(`admin login failed from ${clientKey(request)}`);
                    return json(request, response, 401, { error: 'Wrong password' });
                }
                attempts.delete(clientKey(request));
                const token = randomBytes(32).toString('hex');
                sessions.set(token, Date.now() + SESSION_MS);
                log(`admin login from ${clientKey(request)}`);
                response.setHeader('Set-Cookie', `sl_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/admin; Max-Age=${SESSION_MS / 1000}`);
                return json(request, response, 200, { ok: true });
            }
            if (!signedIn(request)) return json(request, response, 401, { error: 'Sign in first' });

            if (path === '/admin/api/logout' && request.method === 'POST') {
                sessions.delete(cookieToken(request));
                response.setHeader('Set-Cookie', 'sl_admin=; HttpOnly; Secure; SameSite=Strict; Path=/admin; Max-Age=0');
                return json(request, response, 200, { ok: true });
            }
            if (path === '/admin/api/status') {
                const free = statfsSync(OUT);
                return json(request, response, 200, { ...health(), fetcher: fetcher.status(), supervisor: supervisor.status(), players: listPlayers(), bot: bot?.status(), data: dataSummary(), discord: !!getMeta('discordWebhook'), backup: getMeta('lastBackup'), freeGb: Math.round(free.bavail * free.bsize / 2 ** 30), memoryMb: Math.round(process.memoryUsage().rss / 2 ** 20) });
            }
            if (path === '/admin/api/logs') return json(request, response, 200, { log: tailLog(Math.min(Number(target.searchParams.get('lines')) || 200, 1000)) });
            if (path === '/admin/api/players' && request.method === 'POST') {
                const { input } = await body(request);
                const found = await resolvePlayer(input);
                addPlayer(found.accountId, found.name, 'admin');
                invalidateLists();
                fetcher.refreshNow();
                log(`friend added: ${found.name} (${found.accountId})`);
                return json(request, response, 200, found);
            }
            const remove = /^\/admin\/api\/players\/(\d{1,10})$/.exec(path);
            if (remove && request.method === 'DELETE') {
                removePlayer(Number(remove[1]));
                invalidateLists();
                log(`friend removed: ${remove[1]}`);
                return json(request, response, 200, { ok: true });
            }
            // the webhook is write-only: it can be set, tested and removed, never read back
            if (path === '/admin/api/discord' && request.method === 'POST') {
                const { url, test } = await body(request);
                if (test) {
                    const saved = getMeta('discordWebhook');
                    if (!saved) return json(request, response, 400, { error: 'Save a webhook first' });
                    await post(saved, 'The Soul Ledger can post here. New matches will show up in this channel.');
                    return json(request, response, 200, { ok: true });
                }
                if (url && !isWebhook(url)) return json(request, response, 400, { error: 'That is not a Discord webhook address' });
                setMeta('discordWebhook', url ? String(url).trim() : '');
                log(url ? 'Discord webhook saved' : 'Discord webhook removed');
                return json(request, response, 200, { ok: true });
            }
            if (path === '/admin/api/fetch' && request.method === 'POST') {
                const { action } = await body(request);
                if (action === 'pause') fetcher.pause();
                else if (action === 'resume') fetcher.resume();
                else if (action === 'refresh') fetcher.refreshNow();
                else return json(request, response, 400, { error: 'Unknown action' });
                log(`downloader: ${action}`);
                return json(request, response, 200, { ok: true });
            }
            if (path === '/admin/api/tunnel/restart' && request.method === 'POST') {
                supervisor.restart('tunnel');
                return json(request, response, 200, { ok: true });
            }
            return json(request, response, 404, { error: 'Not found' });
        } catch (error) {
            // messages from our own validation are meant to be read; anything else stays in the log
            const mine = /^(Paste|That|No such|Steam answered|Use|Too large)/.test(error.message);
            if (!mine) log(`admin error: ${error.stack || error.message}`);
            return json(request, response, mine ? 400 : 500, { error: mine ? error.message : 'Something broke. See the log.' });
        }
    };
}
