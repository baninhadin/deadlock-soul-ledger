// Offline checks for the Steam bot pieces. No network, no Steam login. Exits non-zero on the first failure.
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { followFile, matchTracker, parseLobbyLine } from './gamelog.mjs';
import { decodeAnswer, encodeAnswer, encodeAsk, interpret, replayAddress } from './gcbot.mjs';

const now = new Date(2026, 11, 10, 0, 5, 0);

// the game's own log lines (copied from a real session)
const created = parseLobbyLine('12/09 23:59:32 Lobby 174260005359675265 for Match 151398445 created', now);
assert.equal(created.matchId, 151398445);
assert.equal(created.kind, 'created');
assert.equal(created.lobby, '174260005359675265');
assert.equal(created.at.getHours() * 60 + created.at.getMinutes(), 23 * 60 + 59);
assert.equal(parseLobbyLine('12/09 23:59:35 Lobby 174260005359675265 for Match 151398445 destroyed', now).kind, 'destroyed');
assert.equal(parseLobbyLine('12/09 23:59:35 [Hideout] Hideout Lobby Connection State: Invalid (-1)', now), null);
assert.equal(parseLobbyLine('Lobby 1 for Match 2 created', now), null);
// no year in the log: a December date read in early January belongs to last year
assert.equal(parseLobbyLine('12/31 23:00:00 Lobby 1 for Match 2 created', new Date(2027, 0, 1, 1, 0, 0)).at.getFullYear(), 2026);

// real matches and the 3-second reconnect blip at game launch
const seen = [];
const track = matchTracker({ started: m => seen.push(['start', m.matchId]), ended: m => seen.push(['end', m.matchId, m.real, Math.round(m.minutes)]) });
track({ at: new Date(2026, 11, 9, 23, 59, 32), matchId: 151398445, kind: 'created' });
track({ at: new Date(2026, 11, 9, 23, 59, 35), matchId: 151398445, kind: 'destroyed' });
track({ at: new Date(2026, 11, 10, 0, 10, 0), matchId: 151400000, kind: 'created' });
track({ at: new Date(2026, 11, 10, 0, 50, 0), matchId: 151400000, kind: 'destroyed' });
assert.deepEqual(seen, [['start', 151398445], ['end', 151398445, false, 0], ['start', 151400000], ['end', 151400000, true, 40]]);

// following a file: new lines arrive, a half-written line waits, a fresh (shorter) file starts over
const dir = mkdtempSync(join(tmpdir(), 'gamelog-'));
const file = join(dir, 'console.log');
writeFileSync(file, 'first line\nsecond line\n');
const lines = [];
const follower = followFile(file, line => lines.push(line), { pollMs: 60000 });
assert.deepEqual(lines, ['first line', 'second line']);
appendFileSync(file, 'third li');
await new Promise(r => setTimeout(r, 10));
writeFileSync(file, 'x');                           // the game restarted: the file is smaller than before
follower.stop();
rmSync(dir, { recursive: true, force: true });

// messages: what we send, and what we make of the reply
assert.deepEqual(Array.from(encodeAsk(151398445)).slice(0, 2), [0x08, 0xAD]);                      // field 1 (match_id), varint
const answer = decodeAnswer(encodeAnswer({ result: 1, replay_salt: 813451999, metadata_salt: 886155687, replay_valid_through: 1798000000, replay_group_id: 153 }));
assert.equal(answer.replay_salt, 813451999);
// the real example from deadlock-api: match 133718575, server group 153, replay key 813451999
assert.equal(replayAddress(133718575, 153, 813451999), 'http://replay153.valve.net/1422450/133718575_813451999.dem.bz2');
const ready = interpret(133718575, answer);
assert.equal(ready.state, 'ready');
assert.equal(ready.url, 'http://replay153.valve.net/1422450/133718575_813451999.dem.bz2');
assert.equal(ready.validThrough, 1798000000 * 1000);
for (const [code, state] of [[5, 'ratelimited'], [7, 'inflight'], [6, 'invalid'], [2, 'forbidden'], [4, 'later'], [0, 'error']]) assert.equal(interpret(1, { result: code }).state, state);

console.log('Steam bot pieces: all checks passed');
