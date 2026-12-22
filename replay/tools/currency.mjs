// What does a soul number mean? This reads one replay and lists every soul payment the game sent (the "currency" message), grouped by its source code:
// how many, how much, and what the souls came from (a camp, a soul bag, a building, a hero ...). Then it lines the codes up with the match's post-match
// soul sources (the numbers the Finance tab shows), hero by hero, so you can see exactly which codes make up "Neutrals", "Treasure" and so on.
//   node replay/tools/currency.mjs <replay.dem> <matchId>        (the match must already be stored: out/matches/<id>.v3.json.br)
// What was found with it is written down in docs/STATS.md. Read that first, and add to it when you check something new.
import { createReadStream, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';
import { InterceptorStage, Parser } from '@deademx/deadlock';

const [file, id] = process.argv.slice(2);
if (!file || !id) { console.error('usage: node replay/tools/currency.mjs <replay.dem> <matchId>'); process.exit(1); }
const stored = new URL(`../../out/matches/${id}.v3.json.br`, import.meta.url);
const match = JSON.parse(brotliDecompressSync(readFileSync(fileURLToPath(stored))));

// 1. every soul payment, with what it came from
const events = [], parser = new Parser(), MASK = 0x3fff;
parser.registerPostInterceptor(InterceptorStage.MESSAGE_PACKET, (demoPacket, packet) => {
    if (packet.type?._id !== 345) return;                                   // CUserMessage currency change
    const d = packet.data;
    if (d.currencyType) return;                                             // type 0 is souls; the others repeat or count something else
    const from = d.victim ? parser.getDemo().getEntity(d.victim & MASK) : null;
    events.push({ second: Math.round(demoPacket.tick / 64), user: d.userid, code: d.currencySource ?? 'none', delta: d.delta || 0, ability: d.abilityId || 0, from: from?.class?.name || (d.victim ? '(gone)' : '') });
});
await parser.parse(createReadStream(file));
await parser.dispose();

// 2. one line per source code
const codes = {};
for (const e of events) {
    const c = codes[e.code] ||= { n: 0, sum: 0, min: Infinity, max: -Infinity, from: {}, abilities: new Set(), users: new Set() };
    c.n++; c.sum += e.delta; c.min = Math.min(c.min, e.delta); c.max = Math.max(c.max, e.delta); c.from[e.from || '-'] = (c.from[e.from || '-'] || 0) + 1; c.users.add(e.user); if (e.ability) c.abilities.add(e.ability);
}
console.log(`match ${id}: ${events.length} soul payments\n`);
console.log('code   payments      souls   range        from');
for (const [code, c] of Object.entries(codes).sort((a, b) => Math.abs(b[1].sum) - Math.abs(a[1].sum)))
    console.log(`${String(code).padEnd(6)} ${String(c.n).padStart(8)} ${String(c.sum).padStart(10)}   ${`${c.min}..${c.max}`.padEnd(11)}  ${Object.entries(c.from).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, n]) => `${k} x${n}`).join(', ')}${c.abilities.size ? `  (ability ${[...c.abilities].slice(0, 2).join(', ')})` : ''}`);

// 3. which codes make up each post-match source, hero by hero. Assists is code 12 in every match checked, which also tells us who is who.
const sum = (code, user) => events.filter(e => e.code === code && e.user === user).reduce((n, e) => n + e.delta, 0);
const post = (hero, source) => (match.gold[hero] || []).find(g => g.source === source)?.souls || 0;
const users = [...new Set(events.map(e => e.user))].filter(u => u != null && u >= 0);
const userOf = Object.fromEntries(match.heroes.map(hero => [hero, users.find(u => sum(12, u) === post(hero, 'Assists'))]));
const known = [['Neutrals', [15, 16, 31, 36]], ['Treasure', [3, 33]], ['Players', [11, 38]], ['LaneCreeps', [14, 24]], ['Bosses', [13]], ['Denies', [23]], ['Breakable', [37]], ['TeamBonus', [39]], ['Assists', [12]]];
console.log('\nhero by hero, game figure vs the codes we believe make it up (docs/STATS.md):');
for (const [source, list] of known) {
    const diffs = match.heroes.map(h => post(h, source) - list.reduce((n, c) => n + sum(c, userOf[h]), 0));
    const exact = diffs.every(d => d === 0), off = diffs.reduce((n, d) => n + Math.abs(d), 0);
    const whole = match.heroes.reduce((n, h) => n + post(h, source), 0), made = list.reduce((n, c) => n + (codes[c]?.sum || 0), 0);
    console.log(`${source.padEnd(11)} = codes ${list.join('+').padEnd(9)} ${exact ? 'exact for every hero' : `off by ${off} souls in all, largest ${Math.max(...diffs.map(Math.abs))}`}; whole lobby ${whole} vs ${made}`);
}
