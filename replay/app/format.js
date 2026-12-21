// Small text helpers shared by the front desk, the player page and the search results.
import { teamName } from './core.js';

export const dateOf = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export const minutes = seconds => `${Math.round(seconds / 60)} min`;

/** "3 days ago", the way a newspaper dates a small item */
export function ago(ms) {
    const days = Math.floor((Date.now() - ms) / 86400e3);
    if (days < 1) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 31) return `${days} days ago`;
    if (days < 365) return `${Math.round(days / 30)} months ago`;
    return `${Math.round(days / 365)} years ago`;
}

/** "Archmother won 35 to 32", or what is known when the match is not readable yet */
export function result(card) {
    if (!card.win) return 'Result unknown';
    const win = card.win - 1, lose = 1 - win;
    return `${teamName(card.win === 1 ? 'team_1' : 'team_2')} won ${card.k[win]} to ${card.k[lose]}`;
}

/** the colour of a hero's side, for a card that has no full match to ask */
export const sidesOf = card => ({ teams: Object.fromEntries([...card.h[0].map(x => [x, 'team_1']), ...card.h[1].map(x => [x, 'team_2'])]) });

/** a match that is only queued has not asked for a key yet, so it is not "waiting for a key" */
export const statusOf = item => item.status;

export const STATUS = {
    ready: null,
    working: ['Working on it now', 'The replay is being downloaded or read right now'],
    queued: ['In the download queue', 'The key was found. Replays are downloaded one at a time, the site\u2019s own players first'],
    keying: ['Looking for a key', 'Asking for the replay key. It comes from deadlock-api\u2019s database and can take a few minutes to appear'],
    fresh: ['Just ended', 'The match just finished. Valve publishes its replay a few minutes later'],
    waiting: ['In the queue', 'On its way: it is looking for a key or waiting to be downloaded'],
    locked: ['Locked', 'Not collected yet. Unlock it to put it in the queue'],
    old: ['Archive copy', 'Valve has deleted this replay, so only the older, smaller data is left'],
    expired: ['Expired', 'Valve deletes replays after about 30 days, so this one can no longer be read'],
};
