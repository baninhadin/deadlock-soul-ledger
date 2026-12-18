// Offline checks for the match filter. Uses a scratch output folder, never the real database.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
process.env.LEDGER_OUT = dir;
const { whyExcluded, saveMatch, hasRich, readRich, saveKey, holdUpgrade, db, RICH_VERSION } = await import('./store.mjs');
const twelve = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`h${i}`, `player${i}`]));
const eight = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`h${i}`, `player${i}`]));
assert.equal(whyExcluded({ players: twelve }), '');
assert.equal(whyExcluded({ players: twelve, matchMode: 'k_ECitadelMatchMode_Ranked', gameMode: 'k_ECitadelGameMode_Normal', botDifficulty: 'k_ECitadelBotDifficulty_None' }), '');
assert.match(whyExcluded({ players: eight }), /8 players/);
assert.equal(whyExcluded({ players: { a: 'Player1', b: 'Bot0' } }), 'has bots');
assert.match(whyExcluded({ players: twelve, matchMode: 'k_ECitadelMatchMode_CoopBot' }), /CoopBot/);
assert.match(whyExcluded({ players: twelve, gameMode: 'k_ECitadelGameMode_StreetBrawl' }), /StreetBrawl/);
assert.equal(whyExcluded({ players: twelve, botDifficulty: 'k_ECitadelBotDifficulty_Hard' }), 'has bots');
// the full extract is stored next to the summary and flagged by its version; a key is saved with its source
const summary = { id: 99, started: 1000, accounts: { Abrams: 5 }, teams: { Abrams: 'team_1' }, winner: 'team_1', players: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`h${i}`, `p${i}`])), matchMode: 'k_ECitadelMatchMode_Unranked', gameMode: 'k_ECitadelGameMode_Normal' };
saveMatch(99, JSON.stringify(summary), 'test');
assert.equal(db.prepare('SELECT rich FROM matches WHERE id = 99').get().rich, 0, 'a summary alone is not the full extract');
saveMatch(99, JSON.stringify(summary), 'test', JSON.stringify({ version: RICH_VERSION, timeline: { a: 1 } }));
assert.equal(db.prepare('SELECT rich FROM matches WHERE id = 99').get().rich, RICH_VERSION);
assert.ok(hasRich(99));
assert.equal(readRich(99).timeline.a, 1);
saveMatch(99, JSON.stringify(summary), 'again');
assert.equal(db.prepare('SELECT rich FROM matches WHERE id = 99').get().rich, RICH_VERSION, 're-saving a summary never drops the full extract');
saveKey(99, 'http://replay1.valve.net/1/99_5.dem.bz2', 'deadlock-api database');
assert.deepEqual({ ...db.prepare('SELECT replay_url, key_source FROM matches WHERE id = 99').get() }, { replay_url: 'http://replay1.valve.net/1/99_5.dem.bz2', key_source: 'deadlock-api database' });
holdUpgrade(99, { note: 'deprecated: test', giveUp: true });
assert.equal(db.prepare('SELECT status FROM matches WHERE id = 99').get().status, 'read', 'a match on the site stays on the site');
assert.equal(db.prepare('SELECT rich FROM matches WHERE id = 99').get().rich, -1, 'giving up marks it deprecated');

console.log('match filter and full-extract storage: all checks passed');
process.exit(0);
