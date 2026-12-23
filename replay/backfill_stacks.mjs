// Add stacks to matches already stored. A match whose replay is still on disk is read again for the stacks kept on abilities;
// the others get the ones shown as effects, from their full extract. The extract itself is left alone.
//   node replay/backfill_stacks.mjs
import { existsSync } from 'node:fs';
import { db, readMatch, readRich, saveMatch } from './store.mjs';
import { pretty, readReplay } from './replay.mjs';
import { stacksOf } from './sources.mjs';

const REPLAYS = 'C:/Program Files (x86)/Steam/steamapps/common/Deadlock/game/citadel/replays';
let fromReplay = 0, fromExtract = 0, skipped = 0;
for (const { id, note } of db.prepare("SELECT id, note FROM matches WHERE status = 'read' AND rich > 0 ORDER BY id DESC").all()) {
    try {
        const m = readMatch(id);
        if (m.stackCounters) continue;                                   // done already
        const file = `${REPLAYS}/${id}.dem`;
        if (existsSync(file)) {
            const read = await readReplay(file);
            Object.assign(m, { stacks: read.stacks, stackCounters: true });
            fromReplay++;
        } else {
            const rich = readRich(id), heroOfPawn = {};
            for (const [key, e] of Object.entries(rich.entities)) if (e.hero && key.startsWith('CCitadelPlayerPawn')) heroOfPawn[Number(key.split(':')[1])] = e.hero;
            // ticks include pauses; the deaths carry both clocks
            const anchors = m.deaths.filter(d => d.tick).map(d => [d.tick, d.tick / rich.tickRate - d.t]).sort((a, b) => a[0] - b[0]);
            const toGame = tick => { let offset = anchors[0]?.[1] ?? 0; for (const [at, value] of anchors) { if (at > tick) break; offset = value; } return Math.max(0, Math.round(tick / rich.tickRate - offset)); };
            m.stacks = stacksOf({ modifiers: rich.modifiers, heroOfPawn, toGame, nameOf: pretty });
            fromExtract++;
        }
        await saveMatch(id, JSON.stringify(m), note);
    } catch (error) { skipped++; console.log(id, 'skipped:', error.message.slice(0, 90)); }
}
console.log(`from replays ${fromReplay} | from extracts ${fromExtract} | skipped ${skipped}`);
process.exit(0);
