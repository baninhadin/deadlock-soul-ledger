// Make the list card for every match stored before cards existed.   node replay/backfill_cards.mjs
import { db, readMatch, setCard } from './store.mjs';
import { makeCard } from './card.mjs';

let done = 0, skipped = 0;
for (const { id } of db.prepare("SELECT id FROM matches WHERE status = 'read' AND card = ''").all()) {
    try { setCard(id, makeCard(readMatch(id))); done++; } catch (error) { skipped++; console.log(id, 'skipped:', error.message.slice(0, 80)); }
}
console.log(`cards made ${done} | skipped ${skipped}`);
process.exit(0);
