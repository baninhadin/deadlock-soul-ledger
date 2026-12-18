import assert from 'node:assert/strict';
import { accountIdFrom, searchPlayers } from './search.mjs';

const people = [{ account_id: 111111111, name: 'Alpha' }, { account_id: 222222222, name: 'alpine' }, { account_id: 333333333, name: 'Beta' }, { account_id: 444444444, name: '狮子座' }];
const names = list => list.map(p => p.name);

assert.deepEqual(searchPlayers(people, ''), [], 'an empty box lists nobody');
assert.deepEqual(searchPlayers(people, '   '), []);
assert.deepEqual(searchPlayers(people, 'a'), [], 'one letter is too little');
assert.deepEqual(names(searchPlayers(people, 'al')), ['Alpha', 'alpine'], 'names match from the start, any case');
assert.deepEqual(searchPlayers(people, 'pha'), [], 'not from the middle');
assert.deepEqual(names(searchPlayers(people, '狮子')), ['狮子座']);
assert.deepEqual(searchPlayers(people, 'al', 1).length, 1, 'the limit holds');
assert.deepEqual(searchPlayers(people, '333333333'), [{ account_id: 333333333, name: 'Beta' }], 'an account id finds one person');
assert.deepEqual(searchPlayers(people, '999999999'), [], 'an unknown id finds nobody');
assert.equal(accountIdFrom('https://steamcommunity.com/profiles/76561198071467169'), '111201441');
assert.equal(accountIdFrom('76561198071467169'), '111201441');
assert.equal(accountIdFrom('Alpha'), '');
assert.deepEqual(Object.keys(searchPlayers(people, 'be')[0]).sort(), ['account_id', 'name'], 'only the id and the name leave');
console.log('player search works');
