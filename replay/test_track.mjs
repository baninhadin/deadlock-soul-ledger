import assert from 'node:assert/strict';
import { LIMITS, mayTrack, mayUnlock } from './track.mjs';

const now = 1e12, base = { byIp: [], today: 0, visitors: 0, freeGb: 200, now };
assert.equal(mayTrack(base).ok, true);
assert.equal(mayTrack({ ...base, freeGb: LIMITS.minFreeGb - 1 }).status, 503, 'a full drive takes nobody');
assert.equal(mayTrack({ ...base, visitors: LIMITS.visitors }).status, 503, 'the cap on added players');
assert.equal(mayTrack({ ...base, today: LIMITS.perDay }).status, 429, 'the cap for one day');
assert.equal(mayTrack({ ...base, byIp: [now - 1000, now - 2000, now - 3000] }).status, 429, 'three from one address in a day');
assert.equal(mayTrack({ ...base, byIp: [now - 1000, now - 2000, now - 86400e3 - 1] }).ok, true, 'a day old one no longer counts');
assert.match(mayTrack({ ...base, byIp: [now, now, now] }).reason, /3 players a day/);
const u = { byIp: [], today: 0, count: 12, freeGb: 200, now };
assert.equal(mayUnlock(u).ok, true);
assert.equal(mayUnlock({ ...u, freeGb: 5 }).status, 503, 'no unlocking on a full drive');
assert.equal(mayUnlock({ ...u, today: LIMITS.unlockDay - 5 }).status, 429, 'the daily total counts what this click asks for');
assert.equal(mayUnlock({ ...u, byIp: Array(LIMITS.unlockIpDay).fill(now - 1000) }).status, 429, 'ten unlocks from one address in a day');
assert.equal(mayUnlock({ ...u, byIp: Array(LIMITS.unlockIpDay).fill(now - 86400e3 - 5) }).ok, true);
console.log('adding players is limited');
