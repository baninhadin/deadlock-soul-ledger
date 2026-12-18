// Cut the "status" slice (stuns, slows and the like, for the rings on the map) for matches stored before it existed.
//   node replay/backfill_status.mjs
import { db, hasSlice, readRich, saveSlices } from './store.mjs';
import { buildSlices } from './slices.mjs';
import { brotliCompressSync, constants } from 'node:zlib';
import { writeFileSync, renameSync } from 'node:fs';
import { RICH } from './store.mjs';
import { join } from 'node:path';

let done = 0, skipped = 0;
for (const { id } of db.prepare("SELECT id FROM matches WHERE rich > 0 ORDER BY started DESC").all()) {
    if (hasSlice(id, 'status')) continue;
    try {
        const { status } = buildSlices(readRich(id));
        const text = JSON.stringify(status), target = join(RICH, `${id}.status.json.br`);
        writeFileSync(`${target}.tmp`, brotliCompressSync(Buffer.from(text), { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }));
        renameSync(`${target}.tmp`, target);
        done++;
    } catch (error) { skipped++; console.log(id, 'skipped:', error.message.slice(0, 80)); }
}
console.log(`status made ${done} | skipped ${skipped}`);
process.exit(0);
