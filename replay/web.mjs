// The site: pages, match data and pictures. Friends' matches only for visitors from the internet;
// a visitor on this PC (no Cloudflare header) sees every match that has been read.
import { existsSync, readFileSync, statSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, brotliDecompress, constants, gzip, brotliDecompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { accountIdFrom, buildIndex, matchOut, offerNewMatch, playerOut, suggest, vanityFrom } from './search.mjs';
import { mayTrack, mayUnlock } from './track.mjs';
import { createAccess } from './access.mjs';
import { HISTORY_DAYS, OUT, addPlayer, requestMatch, touchSeen, getMeta, historyOf, markChecked, saveHistory, setMeta, twoQueues, unlockMatches, hasSlice, hasSlices, listPlayers, touchPlayer, pendingMatches, readBlobCompressed, readMatch, readMatches, readSliceCompressed } from './store.mjs';
import { buildFriends, digestMatch } from './friends.mjs';

export const SITE = 'https://deadlock.tole.lol';
const DIST = process.env.DIST_DIR || fileURLToPath(new URL('./dist/', import.meta.url));
const APP = fileURLToPath(new URL('./app/', import.meta.url));
const ADMIN = fileURLToPath(new URL('./admin/', import.meta.url));
const IMG = join(APP, 'img');
const PER_MINUTE = 120;
const BUILT = existsSync(join(DIST, 'index.html'));
const ASSETS = BUILT ? join(DIST, 'app') : APP;

const brotli = promisify(brotliCompress), unbrotli = promisify(brotliDecompress), deflate = promisify(gzip);
export const TYPES = {
    html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
    svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8', xml: 'application/xml; charset=utf-8',
};
const COMPRESSIBLE = /^(text\/|application\/(json|xml|manifest)|image\/svg)/;
const escapeHtml = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const CACHE_CONTROL = {
    page: 'public, max-age=0, must-revalidate', hashed: 'public, max-age=31536000, immutable', static: 'public, max-age=86400',
    picture: 'public, max-age=2592000, stale-while-revalidate=86400', versioned: 'public, max-age=31536000, immutable', matches: 'public, max-age=60, stale-while-revalidate=300',
    players: 'public, max-age=300', match: 'public, max-age=3600, stale-while-revalidate=86400', text: 'public, max-age=3600', none: 'no-store',
};
export const SECURITY = {
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
};

// A script written into the page itself is allowed by its hash, never by a blanket 'unsafe-inline'. The hash is taken again whenever the
// page file changes: a rebuild without a restart once left the old hash in place, and the browser then refused to run the site at all.
const BASE_CSP = SECURITY['Content-Security-Policy'];
let hashedAt = 0;
function securityHeaders() {
    if (!BUILT) return SECURITY;
    try {
        const file = join(DIST, 'index.html'), changed = statSync(file).mtimeMs;
        if (changed !== hashedAt) {
            const inline = /<script type="module">([\s\S]*?)<\/script>/.exec(readFileSync(file, 'utf8'));
            if (inline) SECURITY['Content-Security-Policy'] = BASE_CSP.replace("script-src 'self'", `script-src 'self' 'sha256-${createHash('sha256').update(inline[1]).digest('base64')}'`);
            hashedAt = changed;
        }
    } catch { /* a build is being written this instant: keep the last hash and look again next time */ }
    return SECURITY;
}

/** True for a visitor on this PC itself. Cloudflare always adds its own header, so the internet never looks local. */
export const isLocal = request => !request.headers['cf-connecting-ip'] && !request.headers['x-forwarded-for']
    && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress);

// ---- files and generated bodies in memory, with ETag and compressed copies made once ----
const memory = new Map();
const pageCache = new Map();
const searchCache = new Map();   // typed text -> { at, found }
async function entry(key, make, type) {
    const { body, stamp, compressed } = make();
    const cached = memory.get(key);
    if (cached && cached.stamp === stamp) return cached;
    const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
    const fresh = { stamp, type, body: buffer, etag: `W/"${stamp}-${buffer.length}"` };
    if (compressed) fresh.br = compressed;                                           // already stored compressed
    else if (COMPRESSIBLE.test(type) && buffer.length > 1024) {
        const level = buffer.length > 200_000 ? 6 : 11;
        [fresh.br, fresh.gz] = await Promise.all([brotli(buffer, { params: { [constants.BROTLI_PARAM_QUALITY]: level } }), deflate(buffer, { level: 9 })]);
    }
    if (memory.size > 400) memory.delete(memory.keys().next().value);
    memory.set(key, fresh);
    return fresh;
}
const fromDisk = file => () => ({ body: readFileSync(file), stamp: statSync(file).mtimeMs });

// ---- lists, rebuilt at most every 15 seconds however many visitors ask ----
// Steam stops handing out keys for matches older than about 21 days (the game fails the same way), so past that a replay
// can only come from a key somebody already uploaded to deadlock-api; Valve's own copy is gone after roughly a month.
const KEY_WINDOW_MS = 21 * 86400e3;
const HEROES = JSON.parse(readFileSync(fileURLToPath(new URL('./heroes.json', import.meta.url)), 'utf8'));

/** Where a pending match is: expired, being downloaded or read right now, in the download queue (has a key), or in the key queue
 *  (just ended, so Valve may not have published it yet, or still looking). */
function stageOf(m, job) {
    if (m.status === 'gone' || (!m.keyed && m.started && Date.now() - m.started > KEY_WINDOW_MS)) return 'expired';
    if (job && String(job.id) === String(m.id)) return 'working';
    if (m.keyed) return 'queued';
    return m.started && Date.now() - m.started < 15 * 60e3 ? 'fresh' : 'keying';
}
const STAGE_NOTE = {
    working: 'being downloaded or read right now',
    queued: 'the replay key was found; waiting for its turn to download',
    fresh: 'the match just ended. Valve publishes the replay a few minutes later',
    keying: 'looking for the replay key',
    expired: 'Valve no longer has this replay',
};
const REASON = { queued: 'waiting to be downloaded', no_key: 'waiting for a key', failed: 'download failed, will retry' };
const reasonFor = m => m.status === 'gone' ? 'replay deleted by Valve'
    : m.started && Date.now() - m.started > KEY_WINDOW_MS ? 'expired: past 21 days, no key saved'
    : REASON[m.status] || m.status;
/** A Steam profile link with a custom name -> the account id, read from the public profile page (no key needed, private profiles included). */
const vanities = new Map(), vanityMinute = { at: 0, n: 0 };
async function resolveVanity(name) {
    const key = name.toLowerCase(), hit = vanities.get(key);
    if (hit && Date.now() - hit.at < (hit.id ? 7 * 86400e3 : 10 * 60e3)) return hit.id ? { id: hit.id } : { missing: true };
    // Steam is asked at most 40 times a minute for everyone together
    if (Date.now() - vanityMinute.at > 60e3) Object.assign(vanityMinute, { at: Date.now(), n: 0 });
    if (++vanityMinute.n > 40) return { error: true };
    try {
        const reply = await fetch(`https://steamcommunity.com/id/${encodeURIComponent(name)}/?xml=1`, { headers: { 'User-Agent': 'soul-ledger/1.0' }, signal: AbortSignal.timeout(8000) });
        if (!reply.ok) return { error: true };
        const xml = await reply.text(), id64 = /<steamID64>(\d{17})<\/steamID64>/.exec(xml)?.[1];
        if (!id64) { if (/<error>/.test(xml)) { vanities.set(key, { id: '', at: Date.now() }); return { missing: true }; } return { error: true }; }
        const id = accountIdFrom(id64);
        vanities.set(key, { id, at: Date.now() });
        return { id };
    } catch { return { error: true }; }
}
const vanityHint = (name, result) => result.missing
    ? { type: 'hint', tone: 'warn', title: `No Steam profile called "${name}"`, text: 'Check the spelling of the link. You can also open the profile on Steam and paste the link that has the long number in it.' }
    : { type: 'hint', tone: 'warn', title: 'Could not read that link right now', text: 'Steam did not answer. Try again in a moment, or paste the profile link that has the long number in it.' };
const trackTimes = new Map(), unlockTimes = new Map();       // address -> when it added players
const readBody = request => new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    request.on('data', chunk => { size += chunk.length; if (size > 2048) { reject(new Error('too big')); request.destroy(); } else parts.push(chunk); });
    request.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    request.on('error', reject);
});
const cachedLists = { at: 0, friends: null, everything: null, index: null, counts: null };
/** Accounts that asked to be left out: no search hit, no match listed for them on the public site, and their name is masked inside matches. */
const hiddenAccounts = () => new Set((getMeta('hiddenAccounts', []) || []).map(String));
const visiblePlayers = () => { const hidden = hiddenAccounts(); return listPlayers().filter(p => !hidden.has(String(p.account_id))); };

function lists() {
    if (cachedLists.friends && Date.now() - cachedLists.at < 15000) return cachedLists;
    const people = visiblePlayers();
    const accounts = new Set(people.map(p => String(p.account_id)));
    const read = readMatches();
    const friendMatches = [];
    for (const m of read) {
        // only friends are named; strangers in the same match stay anonymous in the list
        const named = Object.fromEntries(Object.entries(m.who).filter(([account]) => accounts.has(account)));
        if (Object.keys(named).length) friendMatches.push({ id: m.id, started: m.started, who: named, size: m.size, read_at: m.read_at, deprecated: m.rich < 0 ? 1 : 0, upgrading: m.rich === 0 ? 1 : 0 });
    }
    const pendingAll = pendingMatches();
    const waiting = pendingAll.map(m => { const reason = reasonFor(m); return { id: m.id, started: m.started, reason, expired: /^(expired|replay deleted)/.test(reason) }; });
    const pending = pendingAll.filter(m => m.friends.length).map(m => ({
        id: m.id, started: m.started, pending: reasonFor(m), who: Object.fromEntries(m.friends.map(a => [String(a), []])),
    }));
    const index = buildIndex(read, waiting, hiddenAccounts());
    const byId = new Map(friendMatches.map(m => [m.id, m]));
    Object.assign(cachedLists, {
        at: Date.now(), index, counts: { read: index.matches.length, ...twoQueues(), expired: waiting.filter(w => w.expired).length },
        friends: friendMatches, byId, pending, names: new Map(people.map(p => [String(p.account_id), p.name])),
        everything: read.map(m => ({ id: m.id, started: m.started, who: m.who, size: m.size, read_at: m.read_at, deprecated: m.rich < 0 ? 1 : 0, upgrading: m.rich === 0 ? 1 : 0 })),
        everyId: new Map(read.map(m => [m.id, m])),
    });
    return cachedLists;
}
export const invalidateLists = () => { cachedLists.at = 0; };

// ---- the Friends tab: totals over every match, each match digested once and kept ----
const digests = new Map();                   // match id -> { read_at, digest }
let friendsWork = null;
const nextTurn = () => new Promise(done => setImmediate(done));
async function friendsData() {
    // the friends page is about the people this PC follows, not the players visitors added
    const people = listPlayers().filter(p => p.source !== 'visitor');
    const accounts = new Set(people.map(p => String(p.account_id)));
    const items = lists().friends.filter(m => Object.keys(m.who).some(a => accounts.has(a)));
    const stamp = items.reduce((n, m) => Math.max(n, m.read_at), 0) + ':' + items.length + ':' + accounts.size;
    if (digests.get('stamp') === stamp) return digests.get('result');
    friendsWork ||= (async () => {
        let done = 0;
        for (const m of items) {
            const kept = digests.get(m.id);
            const full = hasSlices(Number(m.id));                                      // aim and parries need the slices
            if (kept?.read_at === m.read_at && kept.full === full) continue;
            try {
                const combat = full ? JSON.parse(brotliDecompressSync(readSliceCompressed(Number(m.id), 'combat'))) : null;
                digests.set(m.id, { read_at: m.read_at, full, digest: digestMatch(readMatch(m.id), accounts, combat) });
            } catch { digests.set(m.id, { read_at: m.read_at, full, digest: null }); }       // one unreadable file must not take the page down
            if (++done % 4 === 0) await nextTurn();                                  // let requests through between matches
        }
        const ordered = items.map(m => digests.get(m.id)?.digest).filter(Boolean).sort((a, b) => b.started - a.started);
        const result = Buffer.from(JSON.stringify(buildFriends(ordered, people)));
        digests.set('stamp', stamp);
        digests.set('result', result);
        return result;
    })().finally(() => { friendsWork = null; });
    return friendsWork;
}
export const warmFriends = () => friendsData().catch(() => {});

// ---- the page, with a real summary in it for search engines and slow connections ----
const when = ms => new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const line = (m) => Object.values(m.who).map(([hero, won]) => `${hero} ${won ? 'won' : 'lost'}`).join('; ');

// the picture a shared match link shows: the card art of the first friend's hero
let heroCards = null;
function heroCard(name) {
    try { heroCards ||= JSON.parse(readFileSync(join(IMG, 'assets.json'), 'utf8')).heroes; } catch { return ''; }
    return heroCards[name]?.card || '';
}

function renderPage(template, matchId, kind = 'home') {
    const { friends: items, byId, names } = lists();
    const m = matchId && (byId.get(matchId) || lists().everyId.get(matchId) && { id: matchId, started: lists().everyId.get(matchId).started, who: Object.fromEntries(Object.entries(lists().everyId.get(matchId).card?.p || {}).slice(0, 4).map(([x, v]) => [x, [v[0], v[1] === lists().everyId.get(matchId).card.win ? 1 : 0]])) });
    const url = m ? `${SITE}/?match=${m.id}` : `${SITE}/`;
    const title = m ? `Match ${m.id}, ${when(m.started)}: ${line(m)} | The Soul Ledger` : 'The Soul Ledger: who gave souls to whom in Deadlock';
    const blurb = m ? `Deadlock match ${m.id} from ${when(m.started)}: ${line(m)}. Souls given and taken, fights, deaths, builds and the map.`
        : 'Past-match reports for Deadlock told like a 1920s newspaper: who donated souls to whom through kills and soul bags, fights, deaths, builds, objectives and the map.';
    const recent = lists().index.matches.slice(0, 12).map(x => `<li><a href="/?match=${x.id}">Match No. ${x.id}, ${escapeHtml(when(x.started))}: ${x.card.win ? `${x.card.win === 1 ? 'Hidden King' : 'Archmother'} won ${x.card.k[x.card.win - 1]} to ${x.card.k[2 - x.card.win]}` : 'result unknown'}</a></li>`).join('');
    const first = matchId;
    return template
        .replace(/<title>.*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
        .replace(/(<meta name="description" content=")[^"]*"/, `$1${escapeHtml(blurb)}"`)
        .replace(/(<meta property="og:title" content=")[^"]*"/, `$1${escapeHtml(title)}"`)
        .replace(/(<meta property="og:description" content=")[^"]*"/, `$1${escapeHtml(blurb)}"`)
        .replace(/(<meta property="og:url" content=")[^"]*"/, `$1${url}"`)
        .replace(/(<meta property="og:image" content=")[^"]*"/, (all, start) => { const art = m && heroCard(Object.values(m.who)[0]?.[0]); return art ? `${start}${SITE}/${art}"` : all; })
        .replace(/(<link rel="canonical" href=")[^"]*"/, `$1${url}"`)
        .replace('<body>', `<body data-page="${matchId ? 'match' : kind}">`)   // so the first paint already has the right layout: no jump when the script starts
        .replace('<!--ssr-->', `<section class="ssr"><h2>${m ? `Match No. ${m.id}` : 'Latest editions'}</h2><p>${escapeHtml(blurb)}</p><ul>${recent}</ul></section>`)
        // the match the page opens first is requested while the script is still downloading
        .replace('</head>', `<link rel="preload" as="fetch" href="${first ? `/api/match/${first}` : '/api/recent'}" crossorigin>\n</head>`);
}

/** Everything a player's page shows: the matches read, the ones in the two queues, and the ones still locked (known from the player's own history). */
function playerFile(l, playerId, tracked, now) {
    const found = l.index.players.get(playerId), job = now?.job;
    const read = l.index.matches.filter(m => m.card.p[playerId]).map(m => { const [hero, side, kills, deaths, assists] = m.card.p[playerId]; return { ...matchOut(m), me: { hero, side, kills, deaths, assists }, won: m.card.win === side }; });
    const readIds = new Set(read.map(m => m.id));
    const since = Date.now() - HISTORY_DAYS * 86400e3, history = historyOf(Number(playerId)).filter(r => r.started * 1000 > since);
    const meOf = r => ({ hero: HEROES[r.hero_id] || `Hero ${r.hero_id}`, kills: r.kills, deaths: r.deaths, assists: r.assists, net: r.net_worth });
    const byId = new Map(history.map(r => [String(r.match_id), r]));
    const pending = pendingMatches().filter(m => m.friends.map(String).includes(playerId) && !readIds.has(m.id)).map(m => {
        const stage = stageOf(m, job), r = byId.get(m.id);
        return { type: 'match', id: m.id, started: m.started, status: stage, ...(r ? { me: meOf(r), won: r.result === r.team, dur: r.duration } : {}), reason: STAGE_NOTE[stage], retry: stage === 'keying' && m.retry_after > Date.now() ? m.retry_after : 0 };
    });
    const pendingIds = new Set(pending.map(m => m.id));
    const locked = history.filter(r => !r.unlocked && !readIds.has(String(r.match_id)) && !pendingIds.has(String(r.match_id))).map(r => ({
        type: 'match', id: String(r.match_id), started: r.started * 1000, status: 'locked', dur: r.duration, won: r.result === r.team,
        me: meOf(r),
    }));
    // the record over the last 30 days, from the player's own history, so a file is worth opening before a single replay is read
    const heroes = new Map();
    for (const r of history) heroes.set(HEROES[r.hero_id] || `Hero ${r.hero_id}`, (heroes.get(HEROES[r.hero_id] || `Hero ${r.hero_id}`) || 0) + 1);
    const recent = history.length ? { games: history.length, wins: history.filter(r => r.result === r.team).length, last: Math.max(...history.map(r => r.started)) * 1000, top: [...heroes].sort((a, b) => b[1] - a[1]).slice(0, 3) } : null;
    const active = pending.filter(m => m.status !== 'expired');
    const mine = job && active.find(m => String(m.id) === String(job.id));
    return {
        ...(found ? playerOut(found) : { type: 'player', id: playerId, name: '', games: 0, wins: 0, last: 0, top: [] }),
        visitor: tracked?.source === 'visitor', recent,
        tracking: tracked?.source === 'visitor' ? (!tracked.checked_at ? 'history' : active.length ? 'matches' : '') : '',
        working: mine ? { id: String(mine.id), phase: now.phase } : null,
        queues: { keys: active.filter(m => m.status === 'keying' || m.status === 'fresh').length, downloads: active.filter(m => m.status === 'queued' || m.status === 'working').length },
        locked: locked.length, canUnlock: locked.length,
        matches: [...pending, ...read, ...locked].sort((a, b) => b.started - a.started).slice(0, 400),
    };
}

function sitemap() {
    const items = lists().index.matches.slice(0, 2000);
    const row = (loc, last) => `<url><loc>${loc}</loc>${last ? `<lastmod>${new Date(last).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${row(SITE + '/', items[0]?.started)}${items.map(m => row(`${SITE}/?match=${m.id}`, m.started)).join('')}</urlset>`;
}
const ROBOTS = `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\n\nSitemap: ${SITE}/sitemap.xml\n`;
// a lost page gets a real front page of its own; a lost API call gets JSON, since a script is asking
const notFoundPage = latest => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>Not in the archive | The Soul Ledger</title><link rel="icon" href="/app/favicon.svg">
<style>:root{--paper:#efe3c4;--ink:#17120c;--dim:#5d4f38}@media (prefers-color-scheme:dark){:root{--paper:#1b1712;--ink:#f0e4c4;--dim:#b3a47f}}
body{margin:0;min-height:100vh;display:grid;place-items:center;box-sizing:border-box;padding:24px;background:var(--paper);color:var(--ink);font:18px/1.5 Georgia,"Times New Roman",serif;text-align:center}
main{max-width:620px}.mast{margin:0 0 30px;padding:10px 0;border-top:4px double var(--ink);border-bottom:4px double var(--ink);font:900 clamp(28px,6vw,48px)/1 "Bodoni MT",Didot,Georgia,serif}
.kicker{font:700 13px/1 "Bahnschrift","Arial Narrow",sans-serif;letter-spacing:.32em;text-transform:uppercase;color:var(--dim)}
h1{margin:12px 0 8px;font:900 clamp(34px,9vw,70px)/1 "Bodoni MT",Didot,Georgia,serif;text-transform:uppercase}
p{margin:.35em 0}nav{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:28px}
a{padding:8px 18px;border:1.5px solid var(--ink);color:var(--ink);text-decoration:none;font:700 15px/1 "Bahnschrift","Arial Narrow",sans-serif;letter-spacing:.08em;text-transform:uppercase}
a:hover,a:focus-visible{background:var(--ink);color:var(--paper)}small{display:block;margin-top:32px;color:var(--dim)}</style>
<body><main><div class="mast">The Soul Ledger</div><div class="kicker">Extra, extra</div><h1>Stop the presses</h1>
<p>The page you asked for is not in the archive.</p><p>The link may be old or mistyped, or that match was never printed.</p>
<nav><a href="/">Front page</a>${latest ? `<a href="/?match=${latest}">Latest match</a>` : ''}<a href="/#friends">The friends</a></nav><small>Error 404</small></main></body></html>`;
const notFound = url => url.startsWith('/api/')
    ? { type: TYPES.json, body: Buffer.from('{"error":"not found"}') }
    : { type: TYPES.html, body: Buffer.from(notFoundPage(/^\d{1,12}$/.test(String(lists().friends[0]?.id)) ? lists().friends[0].id : '')) };

const hits = new Map();
setInterval(() => hits.clear(), 60000).unref();
const tooMany = ip => { const n = (hits.get(ip) || 0) + 1; hits.set(ip, n); return n > PER_MINUTE; };

/** Sends a stored or generated body: negotiates compression, honours If-None-Match, never hands out more than asked for. */
export async function finish(request, response, status, content, control = 'none', extraHeaders = securityHeaders()) {
    const accepts = String(request.headers['accept-encoding'] || '');
    let body = content.body, encoding;
    if (content.br && /\bbr\b/.test(accepts)) [body, encoding] = [content.br, 'br'];
    else if (content.gz && /\bgzip\b/.test(accepts)) [body, encoding] = [content.gz, 'gzip'];
    else if (content.br && !content.body) { body = await unbrotli(content.br); }
    // what the owner sees from elsewhere (friends, unmasked names) must never be kept by a shared cache
    const headers = { ...extraHeaders, 'Content-Type': content.type, 'Cache-Control': request.ownerAway ? 'private, no-store' : control, Vary: 'Accept-Encoding' };
    if (content.etag) headers.ETag = content.etag;
    if (status === 200 && content.etag && request.headers['if-none-match'] === content.etag) return response.writeHead(304, headers).end();
    if (encoding) headers['Content-Encoding'] = encoding;
    headers['Content-Length'] = body.length;
    response.writeHead(status, headers).end(request.method === 'HEAD' ? undefined : body);
}
export const sendText = (request, response, status, message) => finish(request, response, status, { type: TYPES.txt, body: Buffer.from(message) });

/** Returns a request handler. `admin` gets first look at /admin paths. */
export function createWebHandler({ admin, health, fetcher, access = createAccess() }) {
    return async function handle(request, response) {
        const target = new URL(request.url, SITE);
        const url = target.pathname;
        // the owner: sitting at the machine itself, or signed in through Cloudflare Access on the admin hostname
        request.ownerAway = !isLocal(request) && await access.allows(request);
        const local = isLocal(request) || request.ownerAway;
        if (url === '/admin' || url.startsWith('/admin/')) {
            // a visitor through the tunnel always carries Cloudflare's header; the public site has no control room unless ADMIN_REMOTE=1
            if (!local && !process.env.ADMIN_REMOTE) return finish(request, response, 404, notFound(url));
            return admin(request, response, target);
        }
        if (request.method !== 'GET' && request.method !== 'HEAD' && !(request.method === 'POST' && (url === '/api/track' || url === '/api/unlock' || url === '/api/match-add'))) return sendText(request, response, 405, 'Read only');
        const done = (status, content, control) => finish(request, response, status, content, control);

        // a visitor adds a player: checked, limited, then queued behind everything the PC itself follows
        if (request.method === 'POST') {
            const reply = (status, body) => done(status, { type: TYPES.json, body: Buffer.from(JSON.stringify(body)) }, CACHE_CONTROL.none);
            if (!local && tooMany(request.headers['cf-connecting-ip'] || request.socket.remoteAddress)) return sendText(request, response, 429, 'Slow down');
            if (!/^application\/json/i.test(String(request.headers['content-type'] || ''))) return reply(415, { error: 'Send JSON.' });
            if (request.headers.origin && request.headers.origin !== SITE && !(access.host && request.headers.origin === `https://${access.host}`) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(request.headers.origin)) return reply(403, { error: 'Not from this site.' });
            let body = {};
            try { body = JSON.parse(await readBody(request)) || {}; } catch { /* answered below */ }
            const address = request.headers['cf-connecting-ip'] || request.socket.remoteAddress;
            const day = new Date().toISOString().slice(0, 10);
            const free = statfsSync(OUT), freeGb = free.bavail * free.bsize / 2 ** 30;

            // unlock matches of an added player: they join the key queue, behind everything the PC itself follows
            if (url === '/api/unlock') {
                const player = accountIdFrom(String(body.player || '').trim());
                const mine = listPlayers().find(p => String(p.account_id) === player && p.source === 'visitor');
                if (!player || !mine || hiddenAccounts().has(player)) return reply(422, { error: 'That player was not added through the site, so there is nothing to unlock.' });
                const ids = body.match ? [String(body.match).replace(/\D/g, '')].filter(Boolean) : [], count = ids.length ? 0 : Math.min(500, Math.max(1, Math.floor(Number(body.count)) || 10));
                const counted = getMeta('unlockDay', { day, n: 0 });
                const verdict = local ? { ok: true, allow: ids.length || count } : mayUnlock({ byIp: unlockTimes.get(address) || [], today: counted.day === day ? counted.n : 0, count: ids.length || count, freeGb });
                if (!verdict.ok) return reply(verdict.status, { error: verdict.reason });
                const result = unlockMatches(Number(player), { count: Math.min(count, verdict.allow), ids: ids.slice(0, verdict.allow) });
                if (!result.unlocked) return reply(200, { ok: true, unlocked: 0, note: 'Nothing left to unlock.' });
                const limited = result.unlocked >= verdict.allow && verdict.allow < (ids.length || count);      // cut short by a daily limit, not just out of matches
                if (!local) { unlockTimes.set(address, [...(unlockTimes.get(address) || []).filter(t => Date.now() - t < 86400e3), ...Array(result.unlocked).fill(Date.now())]); setMeta('unlockDay', { day, n: (counted.day === day ? counted.n : 0) + result.unlocked }); }
                result.limited = limited;
                cachedLists.at = 0;
                fetcher?.refreshNow();
                return reply(200, { ok: true, ...result });
            }
            // a visitor asks for one match by its number, whoever played in it: checked at deadlock-api, then queued ahead of the newest matches for the Steam lookups
            if (url === '/api/match-add') {
                const id = String(body.id || '').replace(/\D/g, '');
                if (!/^\d{6,10}$/.test(id)) return reply(422, { error: 'That is not a match id. Match ids are the number in Deadlock\u2019s match history.' });
                if (lists().index.byId.has(id)) return reply(200, { ok: true, id, already: 'read' });
                if (pendingMatches().some(m => String(m.id) === id)) return reply(200, { ok: true, id, already: 'queued' });
                const counted = getMeta('unlockDay', { day, n: 0 });
                const verdict = local ? { ok: true, allow: 1 } : mayUnlock({ byIp: unlockTimes.get(address) || [], today: counted.day === day ? counted.n : 0, count: 1, freeGb });
                if (!verdict.ok) return reply(verdict.status, { error: verdict.reason });
                let info;
                try {
                    const answer = await fetch(`https://api.deadlock-api.com/v1/matches/${id}/metadata`, { headers: { 'User-Agent': 'soul-ledger/1.0' }, signal: AbortSignal.timeout(15000) });
                    if (answer.status === 404) return reply(404, { error: 'No Deadlock match with that id was found. If it ended in the last few minutes, try again soon.' });
                    if (answer.status === 429) return reply(503, { error: 'The match service is busy right now. Try again in a minute.' });
                    if (!answer.ok) return reply(502, { error: 'The match service did not answer. Try again in a minute.' });
                    info = (await answer.json())?.match_info;
                } catch { return reply(502, { error: 'The match service did not answer. Try again in a minute.' }); }
                if (!info?.start_time) return reply(502, { error: 'The match service sent something unexpected. Try again in a minute.' });
                if (info.game_mode !== 1 || info.bot_difficulty) return reply(422, { error: 'Only normal matches are kept. That one is a bot or side-mode match.' });
                if (info.start_time < Date.now() / 1000 - HISTORY_DAYS * 86400) return reply(422, { error: 'That match is older than 30 days. Valve has deleted its replay.' });
                requestMatch(Number(id), info.start_time);
                if (!local) { unlockTimes.set(address, [...(unlockTimes.get(address) || []).filter(t => Date.now() - t < 86400e3), Date.now()]); setMeta('unlockDay', { day, n: (counted.day === day ? counted.n : 0) + 1 }); }
                cachedLists.at = 0;
                fetcher?.refreshNow();
                return reply(200, { ok: true, id });
            }
            if (url !== '/api/track') return reply(404, { error: 'Not found.' });

            let id = '';
            try {
                const given = String(body.id || '').trim(), custom = vanityFrom(given);
                if (custom) { const resolved = await resolveVanity(custom); if (!resolved.id) return reply(422, { error: vanityHint(custom, resolved).title + '. ' + vanityHint(custom, resolved).text }); id = resolved.id; }
                else id = accountIdFrom(given);
            } catch { /* answered below */ }
            if (!id) return reply(422, { error: 'That is not a Steam id. Paste a Steam profile link, or the number from it.' });
            if (hiddenAccounts().has(id)) return reply(422, { error: 'Nothing can be added for that id.' });
            if (listPlayers().some(p => String(p.account_id) === id)) return reply(200, { ok: true, id, already: true });
            const counted = getMeta('trackDay', { day, n: 0 });
            const verdict = local ? { ok: true } : mayTrack({ byIp: trackTimes.get(address) || [], today: counted.day === day ? counted.n : 0, visitors: listPlayers().filter(p => p.source === 'visitor').length, freeGb });
            if (!verdict.ok) return reply(verdict.status, { error: verdict.reason });
            // is there anyone by that id, with a match in the last 30 days (Valve deletes older replays)?
            let history;
            try { history = await fetch(`https://api.deadlock-api.com/v1/players/${id}/match-history`, { headers: { 'User-Agent': 'soul-ledger/1.0' }, signal: AbortSignal.timeout(15000) }); }
            catch { return reply(502, { error: 'The match history service did not answer. Try again in a minute.' }); }
            if (history.status === 404) return reply(422, { error: 'No Deadlock matches were found for that id.' });
            if (!history.ok) return reply(502, { error: 'The match history service did not answer. Try again in a minute.' });
            const matches = await history.json().catch(() => []);
            if (!Array.isArray(matches) || !matches.length) return reply(422, { error: 'No Deadlock matches were found for that id.' });
            if (!matches.some(m => m.start_time > Date.now() / 1000 - HISTORY_DAYS * 86400)) return reply(422, { error: 'That player has no matches from the last 30 days. Valve deletes replays after about a month, so there is nothing left to read.' });
            addPlayer(Number(id), `Player ${id}`, 'visitor');
            touchPlayer(Number(id));
            // their last 30 days are listed at once (locked), and the newest ten are unlocked so the file starts filling
            saveHistory(Number(id), matches.filter(m => m.game_mode === undefined || m.game_mode === 1));
            markChecked(Number(id));
            unlockMatches(Number(id), { count: 10 });
            if (!local) { trackTimes.set(address, [...(trackTimes.get(address) || []).filter(t => Date.now() - t < 86400e3), Date.now()]); setMeta('trackDay', { day, n: (counted.day === day ? counted.n : 0) + 1 }); }
            cachedLists.at = 0;
            fetcher?.refreshNow();
            return reply(200, { ok: true, id });
        }

        if (url === '/healthz') return done(200, { type: TYPES.json, body: Buffer.from(JSON.stringify(health())) });
        if (url.startsWith('/api/') && !local && tooMany(request.headers['cf-connecting-ip'] || request.socket.remoteAddress)) return sendText(request, response, 429, 'Slow down');

        if (url === '/') {
            const file = BUILT ? join(DIST, 'index.html') : join(APP, 'index.html');
            const wanted = /^\d{1,12}$/.test(target.searchParams.get('match') || '') ? target.searchParams.get('match') : '';
            const l = lists();
            // rendered once per list refresh; the ETag comes from the content, so an unchanged page is a 304 for returning visitors
            const kind = /^\d{3,12}$/.test(target.searchParams.get('player') || '') ? 'player' : 'home';
            const key = `page:${wanted}:${kind}`;
            let cached = pageCache.get(key);
            if (!cached || cached.at !== l.at || cached.file !== statSync(file).mtimeMs) {
                const body = renderPage(readFileSync(file, 'utf8'), wanted, kind);
                const stamp = createHash('md5').update(body).digest('hex').slice(0, 16);
                cached = { at: l.at, file: statSync(file).mtimeMs, content: await entry(`${key}:${stamp}`, () => ({ body, stamp }), TYPES.html) };
                pageCache.set(key, cached);
            }
            return done(200, cached.content, CACHE_CONTROL.page);
        }
        if (url === '/robots.txt') return done(200, await entry('robots', () => ({ body: ROBOTS, stamp: 2 }), TYPES.txt), CACHE_CONTROL.text);
        if (url === '/sitemap.xml') return done(200, await entry('sitemap', () => ({ body: sitemap(), stamp: lists().at }), TYPES.xml), CACHE_CONTROL.text);
        if (url === '/favicon.ico') return done(200, await entry('favicon', fromDisk(join(ASSETS, 'icon-48.png')), TYPES.png), CACHE_CONTROL.static);

        const asset = /^\/app\/([A-Za-z0-9-]+\.(js|css|svg|png|webmanifest))$/.exec(url);
        if (asset && existsSync(join(ASSETS, asset[1]))) {
            const hashed = /-[A-Z0-9]{8}\.(js|css)$/.test(asset[1]);
            return done(200, await entry(`app:${asset[1]}`, fromDisk(join(ASSETS, asset[1])), TYPES[asset[2]]), hashed ? CACHE_CONTROL.hashed : CACHE_CONTROL.static);
        }
        const picture = /^\/img\/([a-z0-9_]+\.(webp|svg|json))$/.exec(url);
        if (picture && existsSync(join(IMG, picture[1]))) {
            if (picture[1] === 'assets.json') {
                // every picture named in the lookup gets ?v=<when the art was last built>, which lets browsers keep it for a year
                const file = join(IMG, 'assets.json'), stamp = statSync(file).mtimeMs;
                return done(200, await entry('assets.json', () => ({ body: readFileSync(file, 'utf8').replace(/"(img\/[a-z0-9_]+\.(?:webp|svg))"/g, `"$1?v=${Math.round(stamp / 1000).toString(36)}"`), stamp }), TYPES.json), CACHE_CONTROL.players);
            }
            return done(200, await entry(`img:${picture[1]}`, fromDisk(join(IMG, picture[1])), TYPES[picture[2]]), picture[2] === 'json' ? CACHE_CONTROL.players : target.searchParams.has('v') ? CACHE_CONTROL.versioned : CACHE_CONTROL.picture);
        }
        // visitors never get the list of players: they search for one. Only the PC running the site sees its own account.
        if (url === '/api/session') {
            const owner = local ? (getMeta('ownerAccount', null) ?? listPlayers()[0]?.account_id ?? null) : null;
            return done(200, { type: TYPES.json, body: Buffer.from(JSON.stringify({ local, owner })) }, CACHE_CONTROL.none);
        }
        const json = (body, control = CACHE_CONTROL.none) => done(200, { type: TYPES.json, body: Buffer.from(JSON.stringify(body)) }, control);
        // what was typed in the search box: a match id, or a Steam id. Names are not searched.
        if (url === '/api/search') {
            const typed = String(target.searchParams.get('q') || '').trim().slice(0, 140);
            // the same question within 15 seconds gets the same answer (people retype, and the lists behind it only change every 15 seconds)
            const key = typed.toLowerCase(), hit = searchCache.get(key);
            if (hit && Date.now() - hit.at < 15000 && hit.stamp === cachedLists.at) return json(hit.found);   // a changed list (a player added) is a miss
            const found = await (async () => {
                let typed = String(target.searchParams.get('q') || '').trim();
                const custom = vanityFrom(typed);
                if (custom) { const resolved = await resolveVanity(custom); if (!resolved.id) return [vanityHint(custom, resolved)]; typed = resolved.id; }
                const found = suggest(lists().index, typed), account = accountIdFrom(typed);
                if (account && !found.some(r => r.type === 'player') && !hiddenAccounts().has(account)) {
                    const tracked = listPlayers().some(p => String(p.account_id) === account);
                    found.push(tracked ? { type: 'player', id: account, name: '', games: 0, wins: 0, last: 0, top: [], tracking: true } : { type: 'unknown', id: account });
                }
                // a number of match-id length that is not a stored match could still be one: offer to add it, before the guess that it is a player
                if (!custom) offerNewMatch(found, typed, lists().index.matches.reduce((n, x) => Math.max(n, Number(x.id)), 0));
                // say which Steam profile name the result came from, so a stranger with the same name is not taken for someone else
                if (custom) for (const r of found) if (r.type === 'player' || r.type === 'unknown') r.via = custom;
                return found;
            })();
            searchCache.set(key, { at: Date.now(), stamp: cachedLists.at, found });
            if (searchCache.size > 300) searchCache.delete(searchCache.keys().next().value);
            return json(found);
        }
        // the front desk: the newest editions and how many matches are in each state
        if (url === '/api/recent') { const l = lists(); return json({ matches: l.index.matches.slice(0, 12).map(matchOut), counts: l.counts }, CACHE_CONTROL.matches); }
        const playerId = /^\/api\/player\/(\d{3,12})$/.exec(url)?.[1];
        if (playerId) {
            const tracked = visiblePlayers().find(p => String(p.account_id) === playerId);
            if (!lists().index.players.has(playerId) && !tracked) return done(404, notFound(url));
            // looking at an added player keeps their history fresh
            if (tracked?.source === 'visitor' && Date.now() - tracked.requested_at > 3600e3) touchPlayer(tracked.account_id);
            return json(playerFile(lists(), playerId, tracked, fetcher?.status?.()));
        }
        if (url === '/api/friends') {
            if (!local) return done(404, notFound(url));       // the friends page names every player we follow
            const body = await friendsData();
            return done(200, await entry('friends', () => ({ body, stamp: digests.get('stamp') }), TYPES.json), CACHE_CONTROL.matches);
        }
        if (url === '/api/matches') {
            const l = lists();
            const body = [...(local ? l.everything : l.friends), ...l.pending].sort((a, b) => Number(b.id) - Number(a.id));
            return done(200, await entry(local ? 'matches-local' : 'matches', () => ({ body: JSON.stringify(body), stamp: l.at }), TYPES.json), CACHE_CONTROL.matches);
        }
        const slice = /^\/api\/match\/(\d{1,12})\/(series|damage|combat|lite|bins|status|income)$/.exec(url);
        if (slice) {
            const [, sliceId, name] = slice;
            const owned = (local ? lists().everyId : lists().byId).get(sliceId);
            if (!owned || !hasSlices(Number(sliceId)) || (name === 'status' && !hasSlice(Number(sliceId), 'status'))) return done(404, notFound(url));
            const compressed = readSliceCompressed(Number(sliceId), name);
            const hit = await entry(`slice:${sliceId}:${name}:${compressed.length}`, () => ({ body: Buffer.alloc(0), compressed, stamp: `${owned.read_at}:${compressed.length}` }), TYPES.json);
            return done(200, { ...hit, body: undefined, type: TYPES.json, etag: `W/"${sliceId}-${name}-${owned.read_at}-${compressed.length}"` }, CACHE_CONTROL.match);
        }
        const id = /^\/api\/match\/(\d{1,12})$/.exec(url)?.[1];
        const known = id && (local ? lists().everyId : lists().byId).get(id);
        if (known && !local) touchSeen(Number(id));    // opened by a visitor: this match is not idle (the owner's own looking does not count)
        if (known && !local && hiddenAccounts().size) {
            // someone in this match asked to be left out: their name is replaced before it leaves
            const hidden = hiddenAccounts(), row = lists().everyId.get(id);
            if (row && Object.keys(row.who).some(account => hidden.has(account))) {
                const key = `match:${id}:${known.read_at}:masked:${[...hidden].sort().join(',')}`;
                const hit = await entry(key, () => {
                    const match = JSON.parse(brotliDecompressSync(readBlobCompressed(id)).toString('utf8'));
                    for (const hero of Object.keys(match.accounts || {})) if (hidden.has(String(match.accounts[hero]))) { match.players[hero] = 'Hidden player'; match.accounts[hero] = 0; }
                    return { body: JSON.stringify(match), stamp: `${known.read_at}:${key.length}` };
                }, TYPES.json);
                return done(200, hit, CACHE_CONTROL.match);
            }
        }
        if (known) {
            // the stored brotli bytes go out untouched when the browser accepts them
            const hit = await entry(`match:${id}:${known.read_at}`, () => ({ body: Buffer.alloc(0), compressed: readBlobCompressed(id), stamp: known.read_at }), TYPES.json);
            return done(200, { ...hit, body: undefined, type: TYPES.json, etag: `W/"${id}-${known.read_at}-${known.size}"` }, CACHE_CONTROL.match);
        }
        return done(404, notFound(url));
    };
}

export { ADMIN };
