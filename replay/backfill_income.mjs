// Cut the "income" slice (what the game's Neutrals figure is made of: camps, Sinner's Sacrifice, Mid Boss, other creatures, soul bags) for matches stored before it existed.
//   node replay/backfill_income.mjs
import { db, hasSlice, readRich, saveSlices } from './store.mjs';
import { buildSlices } from './slices.mjs';
import { brotliCompressSync, constants } from 'node:zlib';
import { writeFileSync, renameSync } from 'node:fs';
import { RICH } from './store.mjs';
import { join } from 'node:path';

let done = 0, skipped = 0;
for (const { id } of db.prepare("SELECT id FROM matches WHERE rich > 0 ORDER BY started DESC").all()) {
    if (hasSlice(id, 'income') && !process.argv.includes('--again')) continue;
    try {
        const { income } = buildSlices(readRich(id));
        const text = JSON.stringify(income), target = join(RICH, `${id}.income.json.br`);
        writeFileSync(`${target}.tmp`, brotliCompressSync(Buffer.from(text), { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }));
        renameSync(`${target}.tmp`, target);
        done++;
    } catch (error) { skipped++; console.log(id, 'skipped:', error.message.slice(0, 80)); }
}
console.log(`income made ${done} | skipped ${skipped}`);
process.exit(0);
