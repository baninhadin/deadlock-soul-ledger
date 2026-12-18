// Everything the site knows about matches and friends, in one SQLite file (out/ledger.db),
// plus the read matches themselves as brotli-compressed JSON (out/matches/<id>.v3.json.br).
// Only the main app writes here; WAL mode and a busy timeout keep any second reader from stalling it.
import { makeCard } from './card.mjs';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const OUT = process.env.LEDGER_OUT || join(ROOT, 'out');
export const MATCHES = join(OUT, 'matches');
export const RICH = join(OUT, 'rich');            // the full extract of each match (every event, every hero field once a second)
mkdirSync(MATCHES, { recursive: true });
mkdirSync(RICH, { recursive: true });
export const RICH_VERSION = 4;

export const db = new DatabaseSync(join(OUT, 'ledger.db'));
db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS players (
        account_id INTEGER PRIMARY KEY, name TEXT NOT NULL, added_at INTEGER NOT NULL, source TEXT NOT NULL DEFAULT 'seed'
    );
    -- status: read | queued | no_key | gone | failed
    CREATE TABLE IF NOT EXISTS matches (
        id INTEGER PRIMARY KEY, started INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL,
        who TEXT NOT NULL DEFAULT '{}',          -- read: every account in the match -> [hero, won]
        friends TEXT NOT NULL DEFAULT '[]',      -- queued and friends: which listed players had it, from their history
        rank REAL NOT NULL DEFAULT 0,            -- fetch order, lowest first
        size INTEGER NOT NULL DEFAULT 0, current INTEGER NOT NULL DEFAULT 0,   -- current: has the newest data in it (map events)
        read_at INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, retry_after INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS matches_status ON matches (status, rank);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
// columns added later: the data version of the full extract (0 = only the old summary, -1 = cannot be upgraded any more), and the replay key
for (const [name, definition] of [['card', "TEXT NOT NULL DEFAULT ''"], ['rich', 'INTEGER NOT NULL DEFAULT 0'], ['replay_url', "TEXT NOT NULL DEFAULT ''"], ['key_source', "TEXT NOT NULL DEFAULT ''"], ['key_at', 'INTEGER NOT NULL DEFAULT 0']]) {
    if (!db.prepare('PRAGMA table_info(matches)').all().some(c => c.name === name)) db.exec(`ALTER TABLE matches ADD COLUMN ${name} ${definition}`);
}

// players added by a visitor: when their history was last read, and when someone last looked at them (to know if it is worth refreshing)
for (const [name, definition] of [['checked_at', 'INTEGER NOT NULL DEFAULT 0'], ['requested_at', 'INTEGER NOT NULL DEFAULT 0']]) {
    if (!db.prepare('PRAGMA table_info(players)').all().some(c => c.name === name)) db.exec(`ALTER TABLE players ADD COLUMN ${name} ${definition}`);
}

const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);

// ---- small settings ----
export const getMeta = (key, fallback = null) => { const row = one('SELECT value FROM meta WHERE key = ?', key); return row ? JSON.parse(row.value) : fallback; };
export const setMeta = (key, value) => run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));

// ---- friends ----
export const listPlayers = () => all('SELECT account_id, name, source, checked_at, requested_at FROM players ORDER BY added_at, account_id');
export const markChecked = id => run('UPDATE players SET checked_at = ? WHERE account_id = ?', Date.now(), id);
export const touchPlayer = id => run('UPDATE players SET requested_at = ? WHERE account_id = ?', Date.now(), id);
export const addPlayer = (accountId, name, source = 'admin') =>
    run('INSERT INTO players (account_id, name, added_at, source) VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET name = excluded.name', accountId, name, Date.now(), source);
export const removePlayer = accountId => run('DELETE FROM players WHERE account_id = ?', accountId);

// the first run seeds the friend list from players.json
const seedFile = join(ROOT, 'players.json');
if (!listPlayers().length && existsSync(seedFile)) {
    for (const p of JSON.parse(readFileSync(seedFile, 'utf8'))) addPlayer(p.account_id, p.name, 'seed');
}

// ---- match files ----
const blobPath = id => join(MATCHES, `${id}.v3.json.br`);
const richPath = id => join(RICH, `${id}.v4.json.br`);
export const hasRich = id => existsSync(richPath(id));
/** the stored bytes of the full extract, still compressed */
export const readRichCompressed = id => readFileSync(richPath(id));
export const readRich = id => JSON.parse(brotliDecompressSync(readRichCompressed(id)));

// small per-tab views built from the full extract (see slices.mjs): series, damage, combat
export const SLICES = ['series', 'damage', 'combat', 'lite', 'bins'];
/** cut later than the others: a match without one still works, so it is not needed for the rest to be served */
export const OPTIONAL_SLICES = ['status'];
const slicePath = (id, name) => join(RICH, `${id}.${name}.json.br`);
export const hasSlices = id => SLICES.every(name => existsSync(slicePath(id, name)));
export const hasSlice = (id, name) => existsSync(slicePath(id, name));
export const readSliceCompressed = (id, name) => readFileSync(slicePath(id, name));
export function saveSlices(id, slices) {
    for (const name of [...SLICES, ...OPTIONAL_SLICES]) {
        if (slices[name] === undefined) continue;
        const text = JSON.stringify(slices[name]);
        const target = slicePath(id, name);
        writeFileSync(`${target}.tmp`, brotliCompressSync(Buffer.from(text), { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: text.length } }));
        renameSync(`${target}.tmp`, target);
    }
}
/** a match that has its full extract but not yet its slices, newest first */
export const nextWithoutSlices = () => all(`SELECT id FROM matches WHERE rich > 0 ORDER BY started DESC`).map(r => r.id).find(id => !hasSlices(id));

/** For the control room: how far the full data has got, what it takes on disk, and where the saved replay keys came from. */
export function dataSummary() {
    const count = where => one(`SELECT COUNT(*) AS n FROM matches WHERE ${where}`).n;
    return {
        full: count('rich > 0'), waiting: count(`status = 'read' AND rich = 0`), deprecated: count('rich < 0'),
        gb: readdirSync(RICH).reduce((n, name) => n + statSync(join(RICH, name)).size, 0) / 2 ** 30,
        keys: all(`SELECT key_source AS source, COUNT(*) AS n FROM matches WHERE key_source != '' GROUP BY key_source ORDER BY n DESC`),
    };
}

/** Remembers how a match's replay was found, so it can be downloaded again without asking anyone. */
export const saveKey = (id, url, source) => run(`UPDATE matches SET replay_url = ?, key_source = ?, key_at = ? WHERE id = ?`, url || '', source, Date.now(), id);
export const hasBlob = id => existsSync(blobPath(id));
/** the stored bytes, still compressed */
export const readBlobCompressed = id => readFileSync(blobPath(id));
export const readMatch = id => JSON.parse(brotliDecompressSync(readBlobCompressed(id)));

const EXCLUDED_DIR = join(OUT, 'excluded');
const OK_MATCH_MODES = new Set(['k_ECitadelMatchMode_Unranked', 'k_ECitadelMatchMode_Ranked', 'k_ECitadelMatchMode_PrivateLobby', 'k_ECitadelMatchMode_NewPlayerPlacement']);

/** Why a match doesn't belong in the ledger (bots, test lobbies, side modes), or '' for a normal one. */
export function whyExcluded(d) {
    const names = Object.values(d.players || {});
    if (names.some(name => /^Bot\d+$/.test(name))) return 'has bots';
    if (d.botDifficulty && d.botDifficulty !== 'k_ECitadelBotDifficulty_None') return 'has bots';
    if (d.matchMode && !OK_MATCH_MODES.has(d.matchMode)) return `match mode ${d.matchMode.replace('k_ECitadelMatchMode_', '')}`;
    if (d.gameMode && d.gameMode !== 'k_ECitadelGameMode_Normal') return `game mode ${d.gameMode.replace('k_ECitadelGameMode_', '')}`;
    // older files carry no mode: a normal match has six a side, anything else is a side mode (the 4v4 one)
    if (!d.matchMode && !d.gameMode && names.length !== 12) return `${names.length} players, not a normal 6v6`;
    return '';
}

/** Takes a match out of the lists and parks its file aside (nothing is deleted). */
export function exclude(id, why) {
    if (hasBlob(id)) { mkdirSync(EXCLUDED_DIR, { recursive: true }); renameSync(blobPath(id), join(EXCLUDED_DIR, `${id}.v3.json.br`)); }
    run(`UPDATE matches SET status = 'excluded', note = ?, who = '{}', current = 1 WHERE id = ?`, why.startsWith('never') ? why : `not a normal match: ${why}`, id);
}

/** One pass over everything already read, for matches stored before the filter existed. Returns how many it set aside. */
export function sweepExcluded() {
    let n = 0;
    for (const { id } of all(`SELECT id FROM matches WHERE status = 'read'`)) {
        const why = whyExcluded(readMatch(id));
        if (why) { exclude(id, why); n++; }
    }
    return n;
}

/** Stores a read match and records what the lists need from it. `text` is the JSON the reader wrote. */
export function saveMatch(id, text, note = '', richText = '') {
    const d = JSON.parse(text);
    const card = JSON.stringify(makeCard(d));
    const why = whyExcluded(d);
    if (why) { run(`INSERT INTO matches (id, started, status) VALUES (?, ?, 'excluded') ON CONFLICT(id) DO NOTHING`, id, d.started * 1000); exclude(id, why); return why; }
    const who = {};
    for (const [hero, account] of Object.entries(d.accounts || {})) if (account) who[account] = [hero, d.teams[hero] === d.winner ? 1 : 0];
    const packed = brotliCompressSync(Buffer.from(text), { params: { [constants.BROTLI_PARAM_QUALITY]: 10, [constants.BROTLI_PARAM_SIZE_HINT]: text.length } });
    const target = blobPath(id), temporary = `${target}.tmp`;
    writeFileSync(temporary, packed);
    renameSync(temporary, target);
    let rich = 0;
    if (richText) {
        const packedRich = brotliCompressSync(Buffer.from(richText), { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: richText.length } });
        const richTarget = richPath(id);
        writeFileSync(`${richTarget}.tmp`, packedRich);
        renameSync(`${richTarget}.tmp`, richTarget);
        for (const name of [...SLICES, ...OPTIONAL_SLICES]) rmSync(slicePath(id, name), { force: true });      // cut from the old extract: rebuilt from this one
        rich = RICH_VERSION;
    }
    run(`INSERT INTO matches (id, started, status, who, size, current, read_at, note, rich, card) VALUES (?, ?, 'read', ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET started = excluded.started, status = 'read', who = excluded.who, size = excluded.size, card = excluded.card,
         current = excluded.current, read_at = excluded.read_at, attempts = 0, retry_after = 0, note = excluded.note,
         rich = CASE WHEN excluded.rich > 0 THEN excluded.rich ELSE matches.rich END`,
    id, d.started * 1000, JSON.stringify(who), packed.length, text.includes('"mapEvents"') ? 1 : 0, Date.now(), note, rich, card);
}

// ---- the fetch queue ----
/** Records what the players' histories say; keeps the state of matches already known. */
export function noteWanted(entries) {
    const insert = db.prepare(`INSERT INTO matches (id, started, status, friends, rank) VALUES (?, ?, 'queued', ?, ?)
        ON CONFLICT(id) DO UPDATE SET friends = excluded.friends, rank = excluded.rank, started = CASE WHEN matches.started = 0 THEN excluded.started ELSE matches.started END`);
    db.exec('BEGIN');
    try {
        // a match someone else asked for earlier keeps them: a round only knows the players it looked at
        const known = db.prepare('SELECT friends FROM matches WHERE id = ?');
        for (const e of entries) {
            const friends = [...new Set([...JSON.parse(known.get(e.id)?.friends || '[]').map(Number), ...e.friends.map(Number)])];
            insert.run(e.id, e.started * 1000, JSON.stringify(friends), e.rank);
        }
        db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
}
/** The next match to fetch: not read with newest data, not gone, not failed three times, not waiting on a retry. */
export const nextToFetch = now => {
    // matches already read are only upgraded to the full extract once that has been switched on (meta richUpgrade)
    const upgrade = getMeta('richUpgrade', false) ? 1 : 0;
    const day = now - 24 * 3600e3;
    // order: matches from the last 24 hours, then new ones waiting, then upgrades oldest first (Valve deletes the oldest replays first)
    return one(`SELECT id, started, attempts, status FROM matches
        WHERE rank > 0 AND rich = 0 AND status IN ('queued', 'no_key', 'failed', 'read') AND retry_after <= ? AND (status != 'read' OR ? = 1)
        ORDER BY (rank < 5e12) DESC, (started > ?) DESC, (status = 'read') ASC, CASE WHEN started > ? THEN -started WHEN status = 'read' THEN started ELSE rank END LIMIT 1`, now, upgrade, day, day);
};
/** The matches waiting for a key that may use the scarce Steam lookups: the owner's from the last two days first, then the newest. */
export const newestWaiting = (since, owner, limit = 3) => all(`SELECT id FROM matches WHERE status IN ('no_key', 'queued', 'failed') AND started > ?
    ORDER BY (started > ? AND EXISTS (SELECT 1 FROM json_each(friends) WHERE value = ?)) DESC, started DESC LIMIT ?`, since, Date.now() - 48 * 3600e3, owner ?? 0, limit).map(r => r.id);
/** A match of the person who plays on this PC, learned from the game's own log. Keeps what is already known. */
export const noteOwnMatch = (id, started, retryAfter, ownAccount) =>
    run(`INSERT INTO matches (id, started, status, friends, rank, retry_after) VALUES (?, ?, 'queued', ?, 1, ?)
         ON CONFLICT(id) DO UPDATE SET
            retry_after = CASE WHEN matches.status = 'read' THEN matches.retry_after ELSE excluded.retry_after END,
            started = CASE WHEN matches.started = 0 THEN excluded.started ELSE matches.started END,
            friends = CASE WHEN matches.friends = '[]' THEN excluded.friends ELSE matches.friends END,
            rank = CASE WHEN matches.rank = 0 THEN 1 ELSE matches.rank END`, id, started, JSON.stringify([ownAccount]), retryAfter);
/** A match already on the site that cannot be upgraded right now: it stays read, only its retry time moves. rich = -1 stops trying for good. */
export const holdUpgrade = (id, { note = '', retryAfter = 0, giveUp = false, attempt = false } = {}) =>
    run(`UPDATE matches SET note = CASE WHEN ? != '' THEN ? ELSE note END, retry_after = ?, attempts = attempts + ?, rich = CASE WHEN ? THEN -1 ELSE rich END WHERE id = ?`, note, note, retryAfter, attempt ? 1 : 0, giveUp ? 1 : 0, id);
export const setState = (id, status, { note = '', retryAfter = 0, attempt = false } = {}) =>
    run(`UPDATE matches SET status = ?, note = ?, retry_after = ?, attempts = attempts + ? WHERE id = ?`, status, note, retryAfter, attempt ? 1 : 0, id);
export const queueCounts = () => Object.fromEntries(all(`SELECT CASE WHEN status = 'read' AND rich = 0 THEN 'upgrade' WHEN status = 'read' AND rich < 0 THEN 'deprecated' ELSE status END AS s, COUNT(*) AS n FROM matches GROUP BY s`).map(r => [r.s, r.n]));

// ---- what the site lists ----
export const readMatches = () => all(`SELECT id, started, who, size, read_at, current, rich, card FROM matches WHERE status = 'read' ORDER BY id DESC`)
    .map(r => ({ ...r, id: String(r.id), who: JSON.parse(r.who), card: r.card ? JSON.parse(r.card) : null }));
export const setCard = (id, card) => run('UPDATE matches SET card = ? WHERE id = ?', JSON.stringify(card), id);
export const pendingMatches = () => all(`SELECT id, started, friends, status, note FROM matches WHERE status NOT IN ('read', 'excluded') ORDER BY id DESC`)
    .map(r => ({ ...r, id: String(r.id), friends: JSON.parse(r.friends) }));
