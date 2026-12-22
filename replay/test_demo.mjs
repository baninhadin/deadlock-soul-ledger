// The bundled sample match must stay anonymous: fake names, fake account ids, nothing from a real player.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const file = name => brotliDecompressSync(readFileSync(fileURLToPath(new URL(`./demo/${name}`, import.meta.url)))).toString();
const match = JSON.parse(file('154545384.v3.json.br'));
assert.equal(match.id, 154545384);
for (const hero of match.heroes) assert.match(match.players[hero], /^Player \d+$/, `${hero} has a real name`);
for (const account of Object.values(match.accounts)) assert.ok(account >= 900000001 && account < 900000100, `account ${account} is not a fake one`);
assert.equal(JSON.parse(file('154545384.v4.json.br')).id, 154545384);
console.log('sample match is anonymous');
