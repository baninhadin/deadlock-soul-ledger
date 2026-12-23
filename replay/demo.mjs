// A private copy of the site with one anonymised sample match, so you can try it with no replays, keys or Steam account.
//   node replay/demo.mjs        then open http://127.0.0.1:8127
// It lives in out/demo, never touches a real database, and starts no downloads, bot or tunnel.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';

const HERE = fileURLToPath(new URL('./', import.meta.url));
const OUT = join(HERE, '..', 'out', 'demo');
const ID = 154545384, PORT = process.env.PORT || '8127';
process.env.LEDGER_OUT = OUT;

if (process.argv.includes('--reset')) rmSync(OUT, { recursive: true, force: true });
if (!existsSync(join(OUT, 'ledger.db'))) {
    mkdirSync(OUT, { recursive: true });
    const { saveMatch, saveSlices, readRich } = await import('./store.mjs');
    const { buildSlices } = await import('./slices.mjs');
    const unpack = name => brotliDecompressSync(readFileSync(join(HERE, 'demo', `${ID}.${name}.json.br`))).toString();
    await saveMatch(ID, unpack('v3'), 'sample match', unpack('v4'));
    saveSlices(ID, buildSlices(readRich(ID)));
    console.log(`Sample match ${ID} saved in out/demo`);
}
console.log(`Soul Ledger demo: http://127.0.0.1:${PORT}/?match=${ID}   (Ctrl+C to stop; "node replay/demo.mjs --reset" starts over)`);
const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(HERE, 'ledger.mjs')], {
    stdio: 'inherit', env: { ...process.env, LEDGER_OUT: OUT, PORT, NO_TUNNEL: '1', NO_BOT: '1', NO_FETCH: '1', NO_BACKUP: '1', NO_GAMELOG: '1' },
});
child.on('exit', code => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill());
