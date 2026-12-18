// Data audit: every number that shows up in two places must agree, across all stored matches.
//   node replay/audit_numbers.mjs
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { hasBlob, hasSlices, readMatch, readMatches, readSliceCompressed } from './store.mjs';

const assets = JSON.parse(readFileSync(new URL('./app/img/assets.json', import.meta.url), 'utf8'));
const checks = new Map();
const check = (name, ok, detail) => {
    const c = checks.get(name) || { total: 0, bad: 0, examples: [] };
    c.total++;
    if (!ok) { c.bad++; if (c.examples.length < 3) c.examples.push(detail); }
    checks.set(name, c);
};
const near = (a, b, share = .02, floor = 5) => Math.abs(a - b) <= Math.max(floor, Math.abs(b) * share);
const sum = values => Object.values(values).reduce((a, v) => a + v, 0);
const missingArt = new Set(), missingIcons = new Set();

const rows = readMatches();
for (const row of rows) {
    const id = Number(row.id);
    check('match file exists', hasBlob(id), id);
    if (!hasBlob(id)) continue;
    const m = readMatch(id), full = !!m.units;
    check('twelve heroes', m.heroes.length === 12, `${id}: ${m.heroes.length}`);
    check('a winner is recorded', m.winner === 'team_1' || m.winner === 'team_2', id);
    for (const x of m.heroes) {
        const s = m.summary[x], at = `${id} ${x}`;
        if (!assets.heroes?.[x]?.face) missingArt.add(x);
        for (const item of m.builds[x]) if (item.kind === 'item' && !assets.icons?.[item.name]) missingIcons.add(item.name);
        check('no negative figure in the box score', Object.entries(s).every(([, v]) => typeof v !== 'number' || v >= 0), `${at}: ${Object.entries(s).filter(([, v]) => typeof v === 'number' && v < 0).map(([k, v]) => `${k}=${v}`)}`);
        const byMatrix = (m.damageSources[x] || []).filter(e => e.type === 'Damage' && !e.rollup).reduce((n, e) => n + sum(e.targets), 0);
        check('Box score "Hero dmg" = Ballistics by source', near(byMatrix, s.playerDamage, .03, 50), `${at}: box ${s.playerDamage} vs ${byMatrix}`);
        if (m.blocked?.[x]) check('Box score "Mitigated" = Ballistics blocked', near(sum(m.blocked[x]), s.damageMitigated), `${at}: ${s.damageMitigated} vs ${sum(m.blocked[x])}`);
        const kills = m.deaths.filter(d => d.killer === x).length, deaths = m.deaths.filter(d => d.victim === x).length, assists = m.deaths.filter(d => d.assists.includes(x)).length;
        check('Box score kills = deaths list (slider scoreboard)', kills === s.kills, `${at}: box ${s.kills} vs ${kills}`);
        check('Box score deaths = deaths list', deaths === s.deaths, `${at}: box ${s.deaths} vs ${deaths}`);
        check('Box score assists = deaths list', assists === s.assists, `${at}: box ${s.assists} vs ${assists}`);
        const gold = (m.gold[x] || []).reduce((n, g) => n + g.souls, 0);
        check('Net worth = souls earned less souls lost on death (Finance)', near(gold - (s.goldDeathLoss || 0), s.netWorth, .08, 800) || near(gold, s.netWorth, .08, 800), `${at}: net ${s.netWorth} vs earned ${gold}, lost ${s.goldDeathLoss}`);
        for (const stack of m.stacks?.[x] || []) check('stacks only go up, inside the match', stack.points.every((p, i) => p[0] <= m.duration + 60 && (!i || (p[1] > stack.points[i - 1][1] && p[0] >= stack.points[i - 1][0]))), `${at}: ${stack.name} ${JSON.stringify(stack.points).slice(0, 120)}`);
        check('accuracy and headshot are percentages', s.accuracy >= 0 && s.accuracy <= 1 && s.headshotRate >= 0 && s.headshotRate <= 1, `${at}: ${s.accuracy} ${s.headshotRate}`);
        check('3-minute chart ends at the final net worth', near(m.series[x].netWorth.at(-1), s.netWorth), `${at}: ${m.series[x].netWorth.at(-1)} vs ${s.netWorth}`);
        if (full && m.units[x]) check('damage taken from players, hit by hit = box "Taken"', near(m.units[x].taken.players || 0, s.playerDamageTaken, .15, 500), `${at}: box ${s.playerDamageTaken} vs hits ${m.units[x].taken.players}`);
    }
    if (hasSlices(id)) {
        const series = JSON.parse(brotliDecompressSync(readSliceCompressed(id, 'series')));
        check('per-second data has the same twelve heroes', m.heroes.every(x => series.stats[x]), id);
        for (const x of m.heroes) {
            const r = series.stats[x];
            if (!r) continue;
            check('per-second chart ends at the final net worth', near(r.netWorth.at(-1), m.summary[x].netWorth, .03, 300), `${id} ${x}: ${r.netWorth.at(-1)} vs ${m.summary[x].netWorth}`);
            check('per-second kills end at the box score', near(r.kills.at(-1), m.summary[x].kills, 0, 1), `${id} ${x}: ${r.kills.at(-1)} vs ${m.summary[x].kills}`);
        }
    }
}
console.log(`${rows.length} matches audited`);
for (const [name, c] of checks) console.log(`${c.bad ? 'FAIL' : 'ok  '} ${name}: ${c.total - c.bad} of ${c.total}${c.bad ? `   e.g. ${c.examples.join(' | ')}` : ''}`);
console.log('heroes without a portrait:', [...missingArt].join(', ') || 'none');
console.log('items without a picture:', [...missingIcons].join(', ') || 'none');
process.exit(0);
