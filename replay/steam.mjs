// Turns whatever you paste into the admin page (profile link, vanity name, Steam64 id, account id) into a Deadlock account id.
const STEAM64_BASE = 76561197960265728n;
const AGENT = { 'User-Agent': 'soul-ledger/1.0' };

/** Reads the public profile card. Only steamcommunity.com paths built from validated pieces are ever requested. */
async function profileCard(path) {
    const response = await fetch(`https://steamcommunity.com/${path}/?xml=1`, { headers: AGENT, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Steam answered ${response.status}`);
    const xml = await response.text();
    const id64 = /<steamID64>(\d{17})<\/steamID64>/.exec(xml)?.[1];
    if (!id64) throw new Error('No such Steam profile');
    const name = /<steamID><!\[CDATA\[(.*?)\]\]><\/steamID>/s.exec(xml)?.[1];
    return { id64, name };
}

export async function resolvePlayer(input) {
    const text = String(input || '').trim();
    if (!text || text.length > 200) throw new Error('Paste a Steam profile link, name or id');
    const link = /steamcommunity\.com\/(profiles|id)\/([^/?#\s]+)/i.exec(text);
    const kind = link ? link[1].toLowerCase() : /^\d{17}$/.test(text) ? 'profiles' : /^\d{1,10}$/.test(text) ? 'account' : 'id';
    const value = link ? link[2] : text;
    let id64, name;
    if (kind === 'account') {
        id64 = String(BigInt(value) + STEAM64_BASE);
    } else if (kind === 'profiles') {
        if (!/^\d{17}$/.test(value)) throw new Error('That is not a Steam64 id');
        id64 = value;
    } else {
        if (!/^[A-Za-z0-9_-]{2,32}$/.test(value)) throw new Error('That is not a valid Steam profile name');
        ({ id64, name } = await profileCard(`id/${value}`));
    }
    if (!name) name = await profileCard(`profiles/${id64}`).then(card => card.name).catch(() => undefined);
    const accountId = Number(BigInt(id64) - STEAM64_BASE);
    if (!(accountId > 0)) throw new Error('That id does not look like a Steam account');
    return { accountId, name: (name || `Player ${accountId}`).slice(0, 40) };
}
