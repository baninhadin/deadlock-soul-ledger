// Downloads and unpacks the replay of a match whose key the site already saved (matches.replay_url), for looking at what a stat means.
//   node replay/tools/download.mjs <matchId>      writes out/tmp/replay<id>/<id>.dem  (300 to 700 MB, delete it when done)
// Valve deletes replays after about 30 days, so this only works for recent matches.
import { DatabaseSync } from 'node:sqlite';
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createZstdDecompress } from 'node:zlib';

const id = process.argv[2];
if (!/^\d+$/.test(id || '')) { console.error('usage: node replay/tools/download.mjs <matchId>'); process.exit(1); }
const dir = new URL(`../../out/tmp/replay${id}/`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(dir, { recursive: true });
const row = new DatabaseSync(new URL('../../out/ledger.db', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), { readOnly: true }).prepare('SELECT replay_url AS url FROM matches WHERE id = ?').get(Number(id));
if (!row?.url) { console.error(`no saved replay key for match ${id}: ask for it on the site first`); process.exit(1); }
const target = `${dir}${id}.dem`, part = `${target}.part`;
if (existsSync(target)) { console.log(`already there: ${target}`); process.exit(0); }
const response = await fetch(row.url, { headers: { 'User-Agent': 'soul-ledger/1.0' } });
if (!response.ok) { console.error(`the replay server answered ${response.status} (the replay may be gone)`); process.exit(1); }
await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
await pipeline(createReadStream(part), createZstdDecompress(), createWriteStream(target));   // the files are named .bz2 but are zstd inside
rmSync(part, { force: true });
console.log(`${target}  ${(statSync(target).size / 2 ** 20).toFixed(0)} MB`);
