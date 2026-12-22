// Maintainers only: turns one stored match into the anonymised sample in this folder.
//   node replay/demo/make_sample.mjs <matchId>
// Player names become "Player 1..12" and account ids become fake ones; nothing else is changed.
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const id = process.argv[2];
const OUT = fileURLToPath(new URL('../../out/', import.meta.url)), HERE = fileURLToPath(new URL('./', import.meta.url));
const read = file => brotliDecompressSync(readFileSync(join(OUT, file)));
const pack = (text, quality) => brotliCompressSync(Buffer.from(text), { params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: text.length } });

const match = JSON.parse(read(`matches/${id}.v3.json.br`));
const rich = read(`rich/${id}.v4.json.br`).toString();
const before = JSON.stringify(match);
const names = Object.values(match.players).filter(Boolean), accounts = Object.values(match.accounts).filter(Boolean).map(String);
match.heroes.forEach((hero, i) => { match.players[hero] = `Player ${i + 1}`; if (match.accounts[hero]) match.accounts[hero] = 900000001 + i; });
const text = JSON.stringify(match);
for (const secret of [...names, ...accounts]) for (const [label, body] of [['match', text], ['extract', rich]]) if (body.includes(secret)) throw new Error(`"${secret}" is still in the ${label}`);
writeFileSync(join(HERE, `${id}.v3.json.br`), pack(text, 11));
writeFileSync(join(HERE, `${id}.v4.json.br`), rich.length ? pack(rich, 11) : '');
console.log(`sample ${id}: ${before.length} -> ${text.length} bytes, ${names.length} names and ${accounts.length} account ids replaced`);
