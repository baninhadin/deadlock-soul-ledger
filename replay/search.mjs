// The player box on the site: what a visitor typed, matched against the players we follow.
// A name needs two letters and only matches from its start, an id or a Steam profile link finds exactly one person.
// Nothing here ever returns the whole list.
const STEAM_ID64_BASE = 76561197960265728n;

/** The account id a Steam profile link, a 17-digit Steam id or a plain account id points at, or '' if it is none of those. */
export function accountIdFrom(text) {
    const link = /steamcommunity\.com\/profiles\/(\d{17})/i.exec(text)?.[1] || (/^\d{17}$/.test(text) ? text : '');
    if (link) return String(BigInt(link) - STEAM_ID64_BASE);
    return /^\d{5,10}$/.test(text) ? text : '';
}

export function searchPlayers(people, query, limit = 6) {
    const q = String(query || '').trim().slice(0, 120);
    if (!q) return [];
    const id = accountIdFrom(q);
    if (id) return people.filter(p => String(p.account_id) === id).slice(0, 1).map(({ account_id, name }) => ({ account_id, name }));
    if (q.length < 2) return [];
    const low = q.toLowerCase();
    return people.filter(p => String(p.name).toLowerCase().startsWith(low)).slice(0, limit).map(({ account_id, name }) => ({ account_id, name }));
}
