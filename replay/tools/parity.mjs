// Does this machine read a replay the same way another one did? It parses one replay with the production reader and compares a fingerprint of the result
// (a hash for every part of the match and of its full extract) with one made earlier, for example on the PC.
//   node replay/tools/parity.mjs <matchId> --write <reference.json>     parse and save the fingerprint
//   node replay/tools/parity.mjs <matchId> --against <reference.json>   parse and compare; exit code 1 if anything differs
// The replay is read from out/tmp/replay<id>/<id>.dem (get it with `node replay/tools/download.mjs <id>`) or from --replay <file>.
// Nothing is written to the database or to the data folders: the reader's output goes to out/tmp/parity-<id>/ and is deleted afterwards.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { arch, platform } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

const args = process.argv.slice(2), id = args[0];
const option = name => { const at = args.indexOf(name); return at > 0 && args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : ''; };
if (!/^\d+$/.test(id || '') || !(option('--write') || option('--against')) || (args.includes('--replay') && !option('--replay'))) { console.error('usage: node replay/tools/parity.mjs <matchId> --write <file> | --against <file> [--replay <file.dem>]'); process.exit(2); }
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const replay = option('--replay') || join(ROOT, 'out', 'tmp', `replay${id}`, `${id}.dem`);
if (!existsSync(replay)) { console.error(`no replay at ${replay}: run node replay/tools/download.mjs ${id} first`); process.exit(2); }
const work = join(ROOT, 'out', 'tmp', `parity-${id}`);
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
const matchFile = join(work, 'match.json'), richFile = join(work, 'rich.br');

// the same command, heap cap and flags as the fetcher uses
const started = Date.now(), reader = fileURLToPath(new URL('../replay.mjs', import.meta.url));
let peak = 0;
await new Promise((done, fail) => {
    const child = spawn(process.execPath, ['--max-old-space-size=1500', '--disable-warning=ExperimentalWarning', reader, replay, matchFile, richFile], { stdio: ['ignore', 'ignore', 'inherit'] });
    const watch = setInterval(() => { try { const kb = Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${child.pid}/status`, 'utf8'))?.[1] || 0); peak = Math.max(peak, kb / 1024); } catch { /* not Linux */ } }, 500);
    child.on('error', fail);
    child.on('close', code => { clearInterval(watch); code === 0 ? done() : fail(new Error(`the reader exited with ${code}`)); });
});
const seconds = Math.round((Date.now() - started) / 1000);

// keys sorted, so the same content always gives the same hash whatever order the reader added things in
const stable = value => Array.isArray(value) ? `[${value.map(stable).join(',')}]` : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}` : JSON.stringify(value) ?? 'null';
const sha = value => createHash('sha256').update(typeof value === 'string' ? value : stable(value)).digest('hex').slice(0, 16);
const match = JSON.parse(readFileSync(matchFile, 'utf8')), rich = JSON.parse(brotliDecompressSync(readFileSync(richFile)).toString());
const print = { match: {}, rich: {}, richTimeline: {}, counts: {} };
for (const [key, value] of Object.entries(match)) print.match[key] = sha(value);
for (const [key, value] of Object.entries(rich)) if (key !== 'timeline') print.rich[key] = sha(value);
for (const [key, value] of Object.entries(rich.timeline || {})) print.richTimeline[key] = sha(value);
print.counts = { heroes: match.heroes?.length, events: match.events?.length, deaths: match.deaths?.length, duration: match.duration, timelineEntities: Object.keys(rich.timeline || {}).length };
const info = { id: Number(id), made: new Date().toISOString(), node: process.version, platform: `${platform()}-${arch()}`, parseSeconds: seconds, peakMB: Math.round(peak) || undefined };
rmSync(work, { recursive: true, force: true });

if (option('--write')) {
    writeFileSync(resolve(option('--write')), JSON.stringify({ info, print }, null, 1));
    console.log(`fingerprint of match ${id} written (${Object.keys(print.match).length} match parts, ${Object.keys(print.rich).length + Object.keys(print.richTimeline).length} extract parts), parsed in ${seconds} s${info.peakMB ? `, peak ${info.peakMB} MB` : ''}`);
    process.exit(0);
}
const reference = JSON.parse(readFileSync(resolve(option('--against'), ''), 'utf8').replace(/^\uFEFF/, ''));
const differs = [];
for (const group of ['match', 'rich', 'richTimeline', 'counts']) {
    const a = reference.print[group] || {}, b = print[group];
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) differs.push(`${group}.${key}: ${typeof a[key] === 'object' ? JSON.stringify(a[key]) : a[key] ?? '(missing)'} vs ${typeof b[key] === 'object' ? JSON.stringify(b[key]) : b[key] ?? '(missing)'}`);
}
console.log(`reference: ${reference.info.platform}, node ${reference.info.node}, ${reference.info.parseSeconds} s`);
console.log(`this run:  ${info.platform}, node ${info.node}, ${seconds} s${info.peakMB ? `, peak ${info.peakMB} MB` : ''}`);
if (differs.length) { console.log(`DIFFERENT in ${differs.length} parts:\n  ${differs.slice(0, 20).join('\n  ')}`); process.exit(1); }
console.log(`SAME: all ${Object.keys(print.match).length} match parts, ${Object.keys(print.rich).length} extract parts and ${Object.keys(print.richTimeline).length} timeline entities match`);
