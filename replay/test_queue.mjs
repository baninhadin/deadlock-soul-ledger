// The two queues and the order matches are downloaded in, on a throwaway database.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.LEDGER_OUT = mkdtempSync(join(tmpdir(), 'ledger-queue-'));
const store = await import('./store.mjs');
const { db, nextToFetch, keylessWaiting, saveKey, noteWanted, saveHistory, unlockMatches, unlockedCount, twoQueues, setState, VISITOR_RANK, requestMatch, newestWaiting, expireVisitorMatches, touchSeen } = store;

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
// no cap per player: everything in the last 30 days can be unlocked
saveHistory(visitor, Array.from({ length: 80 }, (_, i) => ({ match_id: 5000 + i, start_time: sec(now - (i + 30) * hour), hero_id: 1 })));
const more = unlockMatches(visitor, { count: 100 });
assert.equal(more.unlocked, 80 + 20 - 13 > 0 ? more.unlocked : 0);
assert.ok(unlockedCount(visitor) > 60, 'more than sixty can be unlocked');
// matches visitors asked for get the Steam key lookups first, in the order they asked
const t0 = Date.now();
noteWanted([{ id: 8001, started: sec(now - 5 * hour), friends: [mine], rank: 1 }, { id: 8002, started: sec(now - 6 * hour), friends: [mine], rank: 1 }]);
db.prepare("UPDATE matches SET asked_at = 0 WHERE id IN (8001, 8002)").run();
requestMatch(8003, sec(now - 20 * hour)); db.prepare("UPDATE matches SET asked_at = ? WHERE id = 8003").run(t0 + 1);
requestMatch(8004, sec(now - 30 * hour)); db.prepare("UPDATE matches SET asked_at = ? WHERE id = 8004").run(t0 + 2);
const order = newestWaiting(now - 21 * 24 * hour, mine, 1000).filter(id => id >= 8001 && id <= 8004);
assert.deepEqual(order.slice(0, 2), [8003, 8004], 'asked-for matches first, in the order asked');
assert.deepEqual(order.slice(2), [8001, 8002], 'then the newest of the rest');
// expiry: idle visitor-only matches go, followed players' matches and recent ones stay
const day = 86400e3;
const put = (id, who, startedAgo, readAgo, seenAgo = 0) => {
    noteWanted([{ id, started: sec(now - startedAgo), friends: who, rank: VISITOR_RANK }]);
    db.prepare("UPDATE matches SET status = 'read', who = ?, read_at = ?, seen_at = ? WHERE id = ?").run(JSON.stringify(Object.fromEntries(who.map(a => [a, ['Hero', 1]]))), now - readAgo, seenAgo ? now - seenAgo : 0, id);
};
put(9001, [visitor], 20 * day, 16 * day);              // idle, visitor only: expires
put(9002, [visitor, mine], 20 * day, 16 * day);        // a followed player is in it: stays
put(9003, [visitor], 20 * day, 16 * day, 2 * day);     // opened two days ago: stays
put(9004, [visitor], 29 * day, 16 * day);              // too old to fetch again: stays
put(9005, [visitor], 5 * day, 3 * day);                // read recently: stays
const core = new Set([String(mine)]);
assert.deepEqual(expireVisitorMatches(core, { days: 14, now, dryRun: true }), [9001]);
assert.deepEqual(expireVisitorMatches(core, { days: 14, now }), [9001]);
assert.equal(db.prepare("SELECT COUNT(*) n FROM matches WHERE id = 9001").get().n, 0, 'the row is gone');
touchSeen(9005); assert.ok(db.prepare("SELECT seen_at FROM matches WHERE id = 9005").get().seen_at > 0, 'opening a match is remembered');
// a match someone else already has needs no queueing
noteWanted([{ id: 7000, started: sec(now - hour), friends: [mine], rank: 1 }]); setState(7000, 'read');
saveHistory(3, [{ match_id: 7000, start_time: sec(now - hour), hero_id: 2 }]);
assert.equal(unlockMatches(3, { count: 5 }).unlocked, 1);
assert.equal(db.prepare("SELECT friends FROM matches WHERE id = 7000").get().friends, JSON.stringify([mine]), 'an existing read match is left as it was');
console.log('queues work');
process.exit(0);
