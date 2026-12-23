// Correct "Mitigated" and add the players / others split to matches already stored, from each match's own full extract.
//   node replay/backfill.mjs            all of them        node replay/backfill.mjs dry <id>    only print one
import { readFileSync } from 'node:fs';
import { db, readRich, readMatch, saveMatch } from './store.mjs';
import { pretty } from './replay.mjs';
import { blockedByHero, takenByUnit } from './sources.mjs';
const HEROES = JSON.parse(readFileSync(new URL('./heroes.json', import.meta.url), 'utf8'));
const dry = process.argv[2] === 'dry' ? Number(process.argv[3]) : 0;
const rows = db.prepare(`SELECT id, note, rich FROM matches WHERE status = 'read' ${dry ? 'AND id = ' + dry : ''}`).all();
let done = 0, skipped = 0;
for (const { id, note, rich: full } of rows) {
    try {
        const m = readMatch(id);
        // "Misc" repeats damage already listed under its real source, in every match
        for (const list of Object.values(m.damageSources)) for (const e of list) if (e.type === 'Damage' && e.source === 'Misc') e.rollup = true;
        if (!(full > 0)) { if (!dry) await saveMatch(id, JSON.stringify(m), note); done++; continue; }
        const rich = readRich(id);
        const slotHero = Object.fromEntries(rich.postMatch.players.map(p => [p.playerSlot, HEROES[p.heroId] || `hero ${p.heroId}`]));
        const heroOfPawn = {};
        for (const [key, e] of Object.entries(rich.entities)) if (e.hero && key.startsWith('CCitadelPlayerPawn')) heroOfPawn[Number(key.split(':')[1])] = e.hero;
        m.blocked = blockedByHero(rich.postMatch.damageMatrix, slotHero, pretty);
        for (const h of m.heroes) if (m.blocked[h]) m.summary[h].damageMitigated = Object.values(m.blocked[h]).reduce((a, v) => a + v, 0);
        m.units = takenByUnit(rich.events[300]?.rows, heroOfPawn);
        if (dry) console.log(JSON.stringify({ rat: m.summary['Rat King']?.damageMitigated, unitsRat: m.units['Rat King'] }));
        else await saveMatch(id, JSON.stringify(m), note);
        done++;
    } catch (error) { skipped++; console.log(id, 'skipped:', error.message.slice(0, 90)); }
}
console.log(dry ? 'dry run' : 'updated', done, '| skipped', skipped);
process.exit(0);
