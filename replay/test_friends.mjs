// Offline checks for the Friends totals, on small invented matches. Never touches the real database.
import assert from 'node:assert/strict';
import { buildFriends, digestMatch } from './friends.mjs';

// a 4-hero match: A and B (listed friends) on team_1, C (a stranger) and D on team_2
const stats = (kills, deaths, assists, extra = {}) => ({ kills, deaths, assists, playerDamage: 1000 * (kills + 1), netWorth: 10000 + kills * 1000, bossDamage: 0,
    heroBulletsHit: 100, heroBulletsHitCrit: 25, shotsHit: 400, shotsMissed: 400, playerDamageTaken: 5000, denies: 0, ...extra });
const match = (id, started, winner, flows = []) => ({
    id, started, duration: 1800, winner, heroes: ['Abrams', 'Bebop', 'Calico', 'Dynamo'],
    teams: { Abrams: 'team_1', Bebop: 'team_1', Calico: 'team_2', Dynamo: 'team_2' },
    accounts: { Abrams: 1, Bebop: 2, Calico: 3, Dynamo: 4 },
    summary: { Abrams: stats(10, 2, 5), Bebop: stats(2, 6, 9), Calico: stats(4, 4, 4), Dynamo: stats(1, 7, 2) },
    events: flows, damageSources: {},
});
const people = [{ account_id: 1, name: 'Ann' }, { account_id: 2, name: 'Bob' }];
const friends = new Set(['1', '2']);

const one = digestMatch(match(11, 2000, 'team_1', [{ from: 'Bebop', to: 'Calico', souls: 300 }, { from: 'Bebop', to: 'Abrams', souls: 120 }, { from: 'Calico', to: 'Abrams', souls: 999 }]), friends);
assert.equal(one.rows.length, 2, 'the strangers are not reported');
assert.deepEqual(one.rows.map(r => r.account), ['1', '2']);
assert.equal(one.rows[0].won, true);
assert.equal(one.rows[1].won, true);
assert.equal(one.flows['2>1>ally'], 120, 'a bag a teammate picked up');
assert.equal(Object.keys(one.flows).length, 1, 'souls lost to a stranger are not between friends');

const two = digestMatch(match(12, 1000, 'team_2'), friends);
const result = buildFriends([one, two], people);
assert.equal(result.matches, 2);
const ann = result.people.find(p => p.name === 'Ann');
assert.equal(ann.games, 2);
assert.equal(ann.wins, 1);
assert.equal(ann.winRate, 0.5);
assert.equal(ann.kills, 10);
assert.equal(ann.headshot, 0.25);
assert.equal(ann.accuracy, 0.5);
assert.ok(ann.place >= 1 && ann.place <= 4);
assert.equal(ann.heroes[0].hero, 'Abrams');
assert.equal(ann.recent.length, 2);
const pair = result.pairs[0];
assert.equal(pair.together, 2, 'they were teammates both times');
assert.equal(pair.togetherWins, 1);
assert.equal(pair.against, 0);
assert.equal(pair.bLostToAAlly, 120);
assert.equal(buildFriends([], people).people.length, 0, 'nobody to show without matches');

// aim, parries, items and the usual game on a hero
const combat = { heroes: ['Abrams', 'Bebop', 'Calico', 'Dynamo'], custom: { Abrams: { 'Enemy Hero Accuracy##Shots': 200, 'Enemy Hero Accuracy##Hits': 50, 'Enemy Hero Accuracy##Headshots': 10, 'Parry Success': 4 } }, parries: [[10, 2, 0]] };
const build = [{ kind: 'item', name: 'Boots', sold: 0, t: 1 }, { kind: 'item', name: 'Sold thing', sold: 9, t: 2 }, { kind: 'ability', name: 'Leap', sold: 0, t: 3 }];
const games = [21, 22, 23].map(id => digestMatch({ ...match(id, id, id === 23 ? 'team_2' : 'team_1'), builds: { Abrams: build }, times: [300, 900], series: { Abrams: { netWorth: [3000, 9000] } } }, friends, combat));
const again = buildFriends(games, people).people.find(p => p.name === 'Ann');
assert.equal(again.aim.hitRate, .25);
assert.equal(again.aim.parries, 4);
assert.equal(again.aim.gotParried, 1);
assert.equal(again.perHero[0].hero, 'Abrams');
assert.equal(again.perHero[0].average.soulsAt10, 6000, 'between the 5 and 15 minute snapshots');
assert.deepEqual(again.perHero[0].items, [{ name: 'Boots', games: 3, wins: 2 }], 'only items still owned at the end');
console.log('friends totals: all checks passed');
