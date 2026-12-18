import assert from 'node:assert/strict';
import { makeCard } from './card.mjs';

const d = {
    duration: 2400, winner: 'team_2', heroes: ['A', 'B', 'C', 'D'],
    teams: { A: 'team_1', B: 'team_1', C: 'team_2', D: 'team_2' },
    accounts: { A: 111, B: 222, C: 333, D: 0 }, players: { A: 'Ann', B: 'Bo', C: 'Cy', D: 'Bot' },
    summary: { A: { kills: 3, deaths: 5, assists: 1 }, B: { kills: 2, deaths: 4, assists: 6 }, C: { kills: 9, deaths: 1, assists: 2 }, D: { kills: 1, deaths: 2, assists: 3 } },
};
const card = makeCard(d);
assert.deepEqual(card.k, [5, 10]);
assert.equal(card.win, 2);
assert.equal(card.dur, 2400);
assert.deepEqual(card.h, [['A', 'B'], ['C', 'D']]);
assert.deepEqual(card.p['111'], ['A', 1, 3, 5, 1, 'Ann']);
assert.deepEqual(card.p['333'], ['C', 2, 9, 1, 2, 'Cy']);
assert.equal(card.p['0'], undefined, 'a hero with no account is left out of the players');
assert.equal(makeCard({ heroes: [], teams: {} }).win, 0, 'no winner is 0');
console.log('match card works');
