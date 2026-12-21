// Letting a visitor add a player: how many, how often, and when the PC is too full to take more.
export const LIMITS = { perIpDay: 3, perDay: 40, visitors: 300, minFreeGb: 30, unlockIpDay: 10, unlockDay: 400 };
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

/** `byIp`: when this address unlocked matches before (ms). `today`: matches unlocked in the last day by everyone. `count`: how many this click asks for. */
export function mayUnlock({ byIp, today, count, freeGb, now = Date.now() }, limits = LIMITS) {
    if (freeGb < limits.minFreeGb) return { ok: false, status: 503, reason: 'The site is full right now and not unlocking more matches. Try again in a day or two' };
    if (today + count > limits.unlockDay) return { ok: false, status: 429, reason: 'Too many matches were unlocked today. Try again tomorrow' };
    if (byIp.filter(t => now - t < DAY).length >= limits.unlockIpDay) return { ok: false, status: 429, reason: `You can unlock matches ${limits.unlockIpDay} times a day. Try again tomorrow` };
    return { ok: true };
}
