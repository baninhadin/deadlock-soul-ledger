// The two queues and the order matches are downloaded in, on a throwaway database.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.LEDGER_OUT = mkdtempSync(join(tmpdir(), 'ledger-queue-'));
const store = await import('./store.mjs');
const { db, nextToFetch, keylessWaiting, saveKey, noteWanted, saveHistory, unlockMatches, unlockedCount, twoQueues, setState, VISITOR_RANK, UNLOCK_PER_PLAYER } = store;

const now = Date.now(), hour = 3600e3, sec = ms => Math.floor(ms / 1000);
const mine = 1, visitor = 2;
// the PC's own: one from 2 hours ago, one from 3 days ago. A visitor's: one from 5 hours ago. Nobody has a key yet.
noteWanted([
    { id: 100, started: sec(now - 2 * hour), friends: [mine], rank: 1e9 },
    { id: 101, started: sec(now - 72 * hour), friends: [mine], rank: 2e9 },
    { id: 200, started: sec(now - 5 * hour), friends: [visitor], rank: VISITOR_RANK + 5 },
]);
assert.equal(nextToFetch(now), undefined, 'nothing is downloaded until a key has been found');
assert.deepEqual(keylessWaiting(now).map(r => r.id), [100, 200, 101], 'the key queue goes: own fresh, then the visitor, then own older');
assert.deepEqual(twoQueues(), { keys: 3, downloads: 0 });

saveKey(101, 'http://x/101', 'test'); saveKey(200, 'http://x/200', 'test'); saveKey(100, 'http://x/100', 'test');
assert.equal(nextToFetch(now).id, 100, 'own match from the last day first');
setState(100, 'read');
assert.equal(nextToFetch(now).id, 200, 'then what a visitor asked for, before the PC\'s older match');
setState(200, 'read');
assert.equal(nextToFetch(now).id, 101, 'then the PC\'s older ones');
assert.deepEqual(twoQueues(), { keys: 0, downloads: 1 });
setState(101, 'no_key', { retryAfter: now + hour });
assert.equal(nextToFetch(now), undefined, 'a match told to wait is left alone');

// history: stored as locked, unlocking queues the newest ones
const rows = Array.from({ length: 20 }, (_, i) => ({ match_id: 1000 + i, start_time: sec(now - (i + 1) * hour), hero_id: 7, player_team: 0, match_result: i % 2, player_kills: i, player_deaths: 1, player_assists: 2, net_worth: 20000, match_duration_s: 1800 }));
rows.push({ match_id: 999, start_time: sec(now - 40 * 86400e3), hero_id: 7 });   // too old: no replay exists
saveHistory(visitor, rows);
assert.equal(db.prepare('SELECT COUNT(*) n FROM history WHERE account_id = ?').get(visitor).n, 20, 'a match older than 30 days is not kept');
assert.equal(db.prepare("SELECT COUNT(*) n FROM matches WHERE id >= 1000").get().n, 0, 'locked matches are not queued');
assert.equal(unlockMatches(visitor, { count: 12 }).unlocked, 12);
assert.equal(db.prepare("SELECT COUNT(*) n FROM matches WHERE id >= 1000").get().n, 12, 'twelve are queued');
assert.equal(db.prepare("SELECT MIN(id) m FROM matches WHERE id >= 1000").get().m, 1000, 'the newest twelve (smallest offsets) were the ones unlocked');
assert.equal(unlockMatches(visitor, { ids: ['1015'] }).unlocked, 1, 'one match by id');
assert.equal(unlockMatches(visitor, { ids: ['1015'] }).unlocked, 0, 'unlocking twice does nothing');
saveHistory(visitor, rows);
assert.equal(unlockedCount(visitor), 13, 'saving the history again keeps what was unlocked');
// the per-player cap
saveHistory(visitor, Array.from({ length: 80 }, (_, i) => ({ match_id: 5000 + i, start_time: sec(now - (i + 30) * hour), hero_id: 1 })));
const more = unlockMatches(visitor, { count: 100 });
assert.equal(unlockedCount(visitor), UNLOCK_PER_PLAYER, 'never more than the cap per player');
assert.equal(more.capped, true);
// a match someone else already has needs no queueing
noteWanted([{ id: 7000, started: sec(now - hour), friends: [mine], rank: 1 }]); setState(7000, 'read');
saveHistory(3, [{ match_id: 7000, start_time: sec(now - hour), hero_id: 2 }]);
assert.equal(unlockMatches(3, { count: 5 }).unlocked, 1);
assert.equal(db.prepare("SELECT friends FROM matches WHERE id = 7000").get().friends, JSON.stringify([mine]), 'an existing read match is left as it was');
console.log('queues work');
process.exit(0);
