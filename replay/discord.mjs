// Posts one line-up to a Discord channel when a fresh match has been read. The webhook address is a secret: it is kept in the
// database (set on the local admin page), never logged and never sent back to any page.
import { getMeta, setMeta, listPlayers, readMatch } from './store.mjs';

const SITE = process.env.SITE_URL || 'https://deadlock.tole.lol';
const WEBHOOK = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
export const isWebhook = url => WEBHOOK.test(String(url || '').trim());

/** The message for one match: who of the friends played what and how it went, then the link. null when no friend was in it. */
export function matchMessage(d, players, site = SITE) {
    const lines = Object.entries(d.accounts || {}).flatMap(([hero, account]) => {
        const friend = players.find(p => p.account_id === account);
        if (!friend) return [];
        const s = d.summary[hero];
        return [`${friend.name}: ${hero}, ${d.teams[hero] === d.winner ? 'won' : 'lost'}, ${s.kills}/${s.deaths}/${s.assists}`];
    });
    if (!lines.length) return null;
    return `**Match ${d.id} is in the ledger** (${Math.round(d.duration / 60)} min)\n${lines.join('\n')}\n${site}/?match=${d.id}`;
}

export async function post(url, content) {
    const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),            // a player's name can never ping anyone
    });
    if (!response.ok) throw new Error(`Discord answered ${response.status}`);
}

/** Once per match, and only for one played in the last day: re-reads and old backlog stay quiet. */
export async function announce(id, log) {
    try {
        const url = getMeta('discordWebhook');
        if (!url) return;
        const sent = getMeta('discordSent', []);
        if (sent.includes(id)) return;
        const d = readMatch(id);
        if (Date.now() / 1000 - d.started > 86400) return;
        const content = matchMessage(d, listPlayers());
        if (!content) return;
        await post(url, content);
        setMeta('discordSent', [...sent, id].slice(-200));
        log(`${id}  posted to Discord`);
    } catch (error) { log(`${id}  Discord post failed: ${error.message}`); }
}
