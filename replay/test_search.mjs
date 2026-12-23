import assert from 'node:assert/strict';
import { accountIdFrom, buildIndex, suggest, vanityFrom } from './search.mjs';

const card = (win, p) => ({ dur: 1800, win, k: [10, 12], h: [['A', 'B'], ['C', 'D']], p });
const read = [
    { id: 150000001, started: 1000, rich: 4, card: card(1, { 111111111: ['A', 1, 5, 2, 3, 'Ann'], 222222222: ['C', 2, 4, 6, 1, 'Bo'] }) },
    { id: 150000002, started: 2000, rich: 4, card: card(2, { 111111111: ['B', 1, 1, 9, 2, 'Ann2'], 333333333: ['D', 2, 8, 1, 5, 'Cy'] }) },
    { id: 160000003, started: 3000, rich: -1, card: card(1, { 111111111: ['A', 1, 7, 3, 4, 'Ann3'] }) },
    { id: 170000004, started: 4000, rich: 4, card: null },
];
const waiting = [{ id: 150000009, started: 500, reason: 'no key yet', expired: false }, { id: 150000008, started: 400, reason: 'expired', expired: true }];
const index = buildIndex(read, waiting, new Set(['333333333']));

assert.deepEqual(suggest(index, ''), [], 'an empty box finds nothing');
assert.deepEqual(suggest(index, 'Ann'), [], 'names are not searched');
assert.deepEqual(suggest(index, '15'), [], 'too few digits');
assert.deepEqual(suggest(index, '1500').filter(r => r.type === 'match').map(r => r.id), ['150000002', '150000001', '150000009', '150000008'], 'a match id prefix finds matches newest first, then the waiting ones');
assert.equal(suggest(index, '150000002')[0].win, 2);
assert.equal(suggest(index, '150000009')[0].status, 'waiting');
assert.equal(suggest(index, '150000008')[0].status, 'expired');
assert.equal(suggest(index, '160000003')[0].status, 'old', 'a match whose replay is gone is marked old');
assert.deepEqual(suggest(index, '170000004'), [], 'a match without a card cannot be shown');

const player = suggest(index, '111111111').find(r => r.type === 'player');
assert.equal(player.games, 3);
assert.equal(player.wins, 2, 'won with side 1 in matches 1 and 3');
assert.equal(player.name, 'Ann3', 'the newest name wins');
assert.deepEqual(player.top[0], ['A', 2], 'most played hero first');
assert.deepEqual(suggest(index, 'https://steamcommunity.com/profiles/76561198071467169').find(r => r.type === 'player'), undefined, 'a profile link of someone we do not have finds nobody');
assert.equal(accountIdFrom('https://steamcommunity.com/profiles/76561198071467169'), '111201441');
assert.equal(accountIdFrom('76561198071467169'), '111201441');
assert.equal(accountIdFrom('Alpha'), '');
assert.deepEqual(suggest(index, '333333333'), [], 'a hidden player cannot be found');
assert.equal(index.players.has('333333333'), false);
assert.deepEqual(Object.keys(suggest(index, '111111111')[0]).sort(), ['games', 'id', 'last', 'name', 'top', 'type', 'wins']);
assert.equal(vanityFrom('https://steamcommunity.com/id/Some_Name-1/'), 'Some_Name-1');
assert.equal(vanityFrom('steamcommunity.com/id/ab?x=1'), 'ab');
assert.equal(vanityFrom('https://steamcommunity.com/profiles/76561198071467169'), '', 'a numbered link is not a custom name');
assert.equal(vanityFrom('Puppil'), 'Puppil', 'the name part of a link alone works too');
assert.equal(vanityFrom('  Some_Name '), 'Some_Name');
assert.equal(vanityFrom('123456789'), '', 'a number is an id, not a name');
assert.equal(vanityFrom('two words'), '', 'a space is not part of a name');
assert.equal(vanityFrom('https://steamcommunity.com/id/x'), '', 'one letter is not a name');
import { offerNewMatch } from './search.mjs';
assert.deepEqual(offerNewMatch([], '158544856').map(r => r.type), ['newmatch'], 'an unknown number of match-id length can be added as a match');
assert.deepEqual(offerNewMatch([{ type: 'unknown', id: '158544856' }], '158544856').map(r => r.type), ['newmatch', 'unknown'], 'and still as a player, after it');
assert.deepEqual(offerNewMatch([{ type: 'match', id: '158544856' }], '158544856').map(r => r.type), ['match'], 'a stored match is not offered twice');
assert.deepEqual(offerNewMatch([], '1234').map(r => r.type), [], 'too short for a match id');
assert.deepEqual(offerNewMatch([], '1144439143').map(r => r.type), [], 'ten digits is a Steam account id, not a match');
assert.deepEqual(offerNewMatch([], '231000000', 158991295).map(r => r.type), [], 'far above the newest match id: cannot be a match');
assert.deepEqual(offerNewMatch([], '158995000', 158991295).map(r => r.type), ['newmatch'], 'just above the newest match id: could be one that just ended');
assert.deepEqual(offerNewMatch([{ type: 'player', id: '158544856' }], '158544856').map(r => r.type), ['player', 'newmatch'], 'a known player stays first');
console.log('search works');
