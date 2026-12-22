// Letting a visitor add a player: how many, how often, and when the PC is too full to take more.
export const LIMITS = { perIpDay: 3, perDay: 40, visitors: 300, minFreeGb: 30, unlockIpMatches: 150, unlockDay: 400 };
const DAY = 86400e3;

/** `byIp`: when this address added players before (ms). `today`: how many were added in the last day by everyone.
 *  `visitors`: how many added players there are in all. `freeGb`: free space on the data drive. */
export function mayTrack({ byIp, today, visitors, freeGb, now = Date.now() }, limits = LIMITS) {
    if (freeGb < limits.minFreeGb) return { ok: false, status: 503, reason: 'The site is full right now and not taking new players. Try again in a day or two' };
    if (visitors >= limits.visitors) return { ok: false, status: 503, reason: 'The site has all the players it can hold for now' };
    if (today >= limits.perDay) return { ok: false, status: 429, reason: 'Too many players were added today. Try again tomorrow' };
    if (byIp.filter(t => now - t < DAY).length >= limits.perIpDay) return { ok: false, status: 429, reason: `You can add ${limits.perIpDay} players a day. Try again tomorrow` };
    return { ok: true };
}

/** `byIp`: when this address unlocked matches before (ms, one entry per match). `today`: matches unlocked in the last day by everyone. `count`: how many this click asks for.
 *  Says how many of them may go ahead (`allow`), so a big request is cut down instead of refused. */
export function mayUnlock({ byIp, today, count, freeGb, now = Date.now() }, limits = LIMITS) {
    if (freeGb < limits.minFreeGb) return { ok: false, status: 503, reason: 'The site is full right now and not unlocking more matches. Try again in a day or two' };
    const site = limits.unlockDay - today, address = limits.unlockIpMatches - byIp.filter(t => now - t < DAY).length;
    if (site <= 0) return { ok: false, status: 429, reason: 'Too many matches were unlocked today. Try again tomorrow' };
    if (address <= 0) return { ok: false, status: 429, reason: `You can unlock ${limits.unlockIpMatches} matches a day. Try again tomorrow` };
    return { ok: true, allow: Math.min(count, site, address) };
}
