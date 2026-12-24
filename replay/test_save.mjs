// Saving a read match: the full extract may arrive as text or already compressed by the reader; and an empty backupDir means no file backup.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib';

process.env.LEDGER_OUT = mkdtempSync(join(tmpdir(), 'save-'));
const store = await import('./store.mjs');
const { backupDir } = await import('./backup.mjs');
const demo = name => brotliDecompressSync(readFileSync(fileURLToPath(new URL(`./demo/154545384.${name}.json.br`, import.meta.url))));
const text = demo('v3').toString(), rich = demo('v4');

store.saveMatch(154545384, text, 'as text', rich.toString());
const fromText = store.readRichCompressed(154545384);
store.saveMatch(154545385, text.replace('"id":154545384', '"id":154545385'), 'as buffer', brotliCompressSync(rich));
const fromBuffer = store.readRichCompressed(154545385);
assert.deepEqual(brotliDecompressSync(fromText), brotliDecompressSync(fromBuffer), 'text and pre-compressed extracts end up the same');
assert.equal(store.db.prepare('SELECT rich FROM matches WHERE id = 154545385').get().rich, 4, 'the match is marked as having its full extract');
store.saveMatch(154545386, text.replace('"id":154545384', '"id":154545386'), 'no extract', '');
assert.equal(store.db.prepare('SELECT rich FROM matches WHERE id = 154545386').get().rich, 0, 'no extract, no flag');

delete process.env.BACKUP_DIR;
assert.equal(backupDir(), join(process.env.LEDGER_OUT, 'backups'), 'unset: the old default');
store.setMeta('backupDir', '');
assert.equal(backupDir(), '', 'empty: no file backup');
store.setMeta('backupDir', '/somewhere');
assert.equal(backupDir(), '/somewhere');
console.log('saving works');
process.exit(0);
