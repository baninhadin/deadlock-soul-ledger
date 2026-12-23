// The search box on the site: a match id (or its first digits), or a player's Steam id, Steam profile link or account id.
// Names are not searched, so nobody can be looked up by guessing. Nothing here ever returns a whole list.
const STEAM_ID64_BASE = 76561197960265728n;

/** The account id a Steam profile link, a 17-digit Steam id or a plain account id points at, or '' if it is none of those. */
export function accountIdFrom(text) {
    const link = /steamcommunity\.com\/profiles\/(\d{17})/i.exec(text)?.[1] || (/^\d{17}$/.test(text) ? text : '');
    if (link) return String(BigInt(link) - STEAM_ID64_BASE);
    return /^\d{5,10}$/.test(text) ? text : '';
}

/** The custom name in a Steam profile link (steamcommunity.com/id/NAME). It has to be looked up at Steam to get the number. */
export const vanityFrom = text => {
    const typed = String(text || '').trim();
    // a link, or just the name part of one: letters, digits, _ and - (numbers alone are ids, not names)
    return /steamcommunity\.com\/id\/([A-Za-z0-9_-]{2,64})/i.exec(typed)?.[1] || (/^[A-Za-z0-9_-]{2,64}$/.test(typed) && !/^\d+$/.test(typed) ? typed : '');
};

/** What the searches run over, built from the stored matches (each with its card) and the ones still waiting.
 *  Hidden accounts are left out of the players altogether. */
export function buildIndex(read, waiting = [], hidden = new Set()) {
    const matches = [], players = new Map();
    for (const m of read) {
        if (!m.card) continue;
        matches.push({ id: String(m.id), started: m.started, card: m.card, status: m.rich < 0 ? 'old' : 'ready' });
        for (const [account, [hero, side, , , , name]] of Object.entries(m.card.p)) {
            if (hidden.has(account)) continue;
            const p = players.get(account) || players.set(account, { id: account, name: '', games: 0, wins: 0, last: 0, heroes: new Map() }).get(account);
            p.games++;
            if (m.card.win === side) p.wins++;
            if (m.started >= p.last) { p.last = m.started; if (name) p.name = name; }
            p.heroes.set(hero, (p.heroes.get(hero) || 0) + 1);
        }
    }
    matches.sort((a, b) => b.started - a.started || Number(b.id) - Number(a.id));
    return { matches, byId: new Map(matches.map(m => [m.id, m])), players, waiting: new Map(waiting.map(w => [String(w.id), w])) };
}

export const playerOut = p => ({ type: 'player', id: p.id, name: p.name, games: p.games, wins: p.wins, last: p.last, top: [...p.heroes].sort((a, b) => b[1] - a[1]).slice(0, 3) });
export const matchOut = m => ({ type: 'match', id: m.id, started: m.started, dur: m.card.dur, win: m.card.win, k: m.card.k, h: m.card.h, status: m.status });
const waitingOut = w => ({ type: 'match', id: String(w.id), started: w.started, status: w.expired ? 'expired' : 'waiting', reason: w.reason });

/** Up to a handful of results for what was typed: matches first, then the player. */
export function suggest(index, query, limit = 4) {
    const q = String(query || '').trim().slice(0, 140);
    const out = [];
    if (/^\d{4,12}$/.test(q)) {
        for (const m of index.matches) if (m.id.startsWith(q) && out.length < limit) out.push(matchOut(m));
        for (const w of index.waiting.values()) if (String(w.id).startsWith(q) && out.length < limit && !index.byId.has(String(w.id))) out.push(waitingOut(w));
    }
    const account = accountIdFrom(q);
    const player = account && index.players.get(account);
    if (player) out.push(playerOut(player));
    return out;
}

/** A number of match-id length that is not a stored match could still be one: offer to add it, ahead of the guess that it is a player.
 *  `newest` is the highest match id the site knows: a number far above it cannot be a match yet (ids grow by roughly half a million a day). */
export function offerNewMatch(found, typed, newest = Infinity) {
    // match ids have nine digits today; a player the site already knows comes first, an unknown number offers the match first
    if (/^\d{8,9}$/.test(typed) && Number(typed) <= newest + 3e6 && !found.some(r => r.type === 'match' && String(r.id) === typed)) found[found.some(r => r.type === 'player') ? 'push' : 'unshift']({ type: 'newmatch', id: typed });
    return found;
}
