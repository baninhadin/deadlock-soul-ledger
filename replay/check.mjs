// The repo's fast check. Exits non-zero on the first thing that is broken:
//   1. every JavaScript file parses            2. every Python file compiles
//   3. the production bundle builds            4. every hero ability has a complete hover card (skipped without the game files)
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPLAY = fileURLToPath(new URL('./', import.meta.url));
const ROOT = join(REPLAY, '..');
let failed = false;

function run(label, command, args, cwd = ROOT, env = process.env) {
    const started = Date.now();
    const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', windowsHide: true });
    const ok = result.status === 0;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
    if (!ok) {
        failed = true;
        console.log(String(result.stdout || '').trim().split('\n').slice(-25).join('\n'));
        console.log(String(result.stderr || '').trim().split('\n').slice(-25).join('\n'));
    }
    return ok;
}

const files = dir => existsSync(dir) ? readdirSync(dir).filter(n => /\.(mjs|js)$/.test(n)).map(n => join(dir, n)) : [];
const scripts = [...files(REPLAY), ...files(join(REPLAY, 'app')), ...files(join(REPLAY, 'admin'))];
const broken = scripts.filter(file => spawnSync(process.execPath, ['--check', file], { encoding: 'utf8', windowsHide: true }).status !== 0);
console.log(`${broken.length ? 'FAIL' : 'ok  '} ${scripts.length} JavaScript files parse`);
if (broken.length) { failed = true; for (const file of broken) run(file, process.execPath, ['--check', file]); }

const python = process.platform === 'win32' ? 'python' : 'python3';
const pyFiles = readdirSync(REPLAY).filter(n => n.endsWith('.py')).map(n => join(REPLAY, n));
run(`${pyFiles.length} Python files compile`, python, ['-I', '-c', 'import ast, sys\nfor f in sys.argv[1:]:\n    ast.parse(open(f, encoding="utf-8-sig").read(), f)', ...pyFiles]);

// the same command as `npm run build`, without npm: Node cannot launch npm.cmd directly on Windows
run('Steam bot pieces work (offline)', process.execPath, [join(REPLAY, 'test_gc.mjs')]);
run('match filter works (offline)', process.execPath, ['--disable-warning=ExperimentalWarning', join(REPLAY, 'test_exclude.mjs')]);
run('friends totals work (offline)', process.execPath, [join(REPLAY, 'test_friends.mjs')]);
run('match slices work (offline)', process.execPath, [join(REPLAY, 'test_slices.mjs')]);
run('discord message works (offline)', process.execPath, ['--disable-warning=ExperimentalWarning', join(REPLAY, 'test_discord.mjs')]);
run('search and match cards work (offline)', process.execPath, ['--disable-warning=ExperimentalWarning', join(REPLAY, 'test_search.mjs')]);
run('match card works (offline)', process.execPath, [join(REPLAY, 'test_card.mjs')]);
run('adding players is limited (offline)', process.execPath, [join(REPLAY, 'test_track.mjs')]);
run('the ingest tool\u2019s replay keys are read (offline)', process.execPath, [join(REPLAY, 'test_ingest.mjs')]);
run('saving a match and the backup switch work (offline)', process.execPath, ['--disable-warning=ExperimentalWarning', join(REPLAY, 'test_save.mjs')]);
run('the owner hostname is guarded (offline)', process.execPath, ['--disable-warning=ExperimentalWarning', join(REPLAY, 'test_access.mjs')]);
run('the sample match is anonymous (offline)', process.execPath, [join(REPLAY, 'test_demo.mjs')]);
run('the two queues and unlocking work (offline)', process.execPath, ['--disable-warning=ExperimentalWarning', join(REPLAY, 'test_queue.mjs')]);
run('production bundle builds', process.execPath, ['build.mjs'], REPLAY, { ...process.env, DIST_DIR: join(tmpdir(), 'soul-ledger-verify-dist') + sep });

if (existsSync(join(ROOT, 'out', 'game', 'abilities.vdata')) && existsSync(join(REPLAY, 'app', 'img', 'gamedata.json'))) {
    run('hero ability cards are complete', python, ['-I', '-X', 'utf8', join('replay', 'audit_abilities.py')]);
} else {
    console.log('skip hero ability audit (game files not on this machine)');
}

console.log(failed ? '\nCHECK FAILED' : '\nall checks passed');
process.exit(failed ? 1 : 0);
