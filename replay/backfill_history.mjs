// For players visitors added before matches could be locked: read their history, list it, and mark the matches already queued as unlocked.
//   node replay/backfill_history.mjs
import { db, listPlayers, saveHistory } from './store.mjs';

for (const p of listPlayers().filter(p => p.source === 'visitor')) {
    try {
        const reply = await fetch(`https://api.deadlock-api.com/v1/players/${p.account_id}/match-history`, { headers: { 'User-Agent': 'soul-ledger/1.0' }, signal: AbortSignal.timeout(20000) });
        if (!reply.ok) { console.log(p.account_id, 'history', reply.status); continue; }
        saveHistory(p.account_id, (await reply.json()).filter(m => m.game_mode === undefined || m.game_mode === 1));
        const marked = db.prepare(`UPDATE history SET unlocked = 1 WHERE account_id = ? AND match_id IN (SELECT id FROM matches WHERE friends LIKE ?)`).run(p.account_id, `%${p.account_id}%`).changes;
        console.log(p.account_id, 'history saved,', marked, 'already unlocked');
    } catch (error) { console.log(p.account_id, 'failed:', error.message); }
}
process.exit(0);
