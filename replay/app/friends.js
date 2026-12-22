// The Friends edition: everyone's record over all the matches on file, a page per person, and how each pair does together.
// The numbers come from /api/friends (see friends.mjs); nothing here reads a single match.
import { $, h, panel, table, bars, toggle, num, short, pct, face, heroArt, icon, state, draw } from './core.js';

const NOBODY = { teams: {} };               // face() wants a match to colour by team; a person's page has none
let cache = null;
const one = n => n.toFixed(1);
const when = ms => new Date(ms * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function friendsPage() {
    const box = h('div', { class: 'friends' });
    if (cache) { box.append(...content(cache)); return box; }
    box.append(h('p', { class: 'dim', role: 'status' }, 'Counting every match on file...'));
    fetch('/api/friends')
        .then(response => { if (!response.ok) throw new Error(response.status); return response.json(); })
        .then(data => { cache = data; setTimeout(() => { cache = null; }, 60e3); if (state.view === 'friends') draw(); })
        .catch(() => box.replaceChildren(h('p', { class: 'dim', role: 'alert' }, 'The friends edition could not be printed. Reload in a moment.')));
    return box;
}

function content(data) {
    if (!data.people.length) return [panel(null, h('p', { class: 'dim' }, 'No matches with friends on file yet.'))];
    const picked = data.people.find(p => p.account === state.ui.friend) || data.people.find(p => p.account === state.who) || data.people[0];
    return [
        lead(data),
        panel('The roster', roster(data, picked)),
        panel('Pick a friend', toggle('friend', data.people.map(p => [p.account, p.name]), picked.account), dossier(picked)),
        panel('With each other', together(data, picked)),
        h('p', { class: 'dim' }, 'Placement is our own mark among the 12 players of a lobby, 1 is the best. Accuracy counts every shot that hit anything, not only heroes; headshot % counts hero hits only. Matches with bots and side modes are left out.'),
    ];
}

function lead(data) {
    const seasoned = data.people.filter(p => p.games >= 20);
    const leader = [...(seasoned.length ? seasoned : data.people)].sort((a, b) => b.winRate - a.winRate)[0];
    return h('div', { class: 'lead-story' },
        h('h2', { class: 'splash' }, `${leader.name} keeps the best record in town`),
        h('p', { class: 'deck' }, `${pct(leader.winRate)} wins over ${num(leader.games)} games. ${num(data.matches)} matches on file, ${when(data.first)} to ${when(data.last)}`),
        h('p', { class: 'hint' }, 'Only matches whose replay has been read are counted here, not every match they played. A match with no replay is in their player file but not in these totals.'));
}

const choose = account => { state.ui.friend = account; draw(); };

function roster(data, picked) {
    const topHero = p => p.heroes[0]?.hero;
    const columns = [
        { label: 'Friend', value: p => p.name, cell: p => h('button', { type: 'button', class: 'name-link', onclick: () => choose(p.account) },
            topHero(p) && face(NOBODY, topHero(p)), p.name) },
        { label: 'Games', value: p => p.games, format: num },
        { label: 'Win %', value: p => p.winRate, format: pct, best: true },
        { label: 'K / D / A', value: p => p.kills, cell: p => `${one(p.kills)} / ${one(p.deaths)} / ${one(p.assists)}` },
        { label: 'KDA', value: p => p.kda, format: one, best: true },
        { label: 'Damage/min', value: p => p.damagePerMin, format: num, best: true },
        { label: 'Souls/min', value: p => p.soulsPerMin, format: num, best: true },
        { label: 'Headshot', value: p => p.headshot, format: pct, best: true },
        { label: 'Accuracy', value: p => p.accuracy, format: pct, best: true },
        // a lower placement is better, so it sorts and is marked best the other way round
        { label: 'Placement', value: p => 13 - p.place, cell: p => one(p.place), best: true },
        { label: 'MVPs', value: p => p.mvps, format: num, best: true },
    ];
    return table('friends-roster', columns, data.people, { rowClass: p => p.account === picked.account ? 'focus' : undefined });
}

const stat = (label, value, note) => h('div', { class: 'stat' }, h('b', {}, value), h('span', {}, label), note && h('i', { class: 'dim' }, note));

function dossier(p) {
    const top = p.heroes[0]?.hero;
    const art = top && heroArt(top);
    const mostGames = Math.max(1, ...p.heroes.map(e => e.games));
    return h('div', { class: 'dossier' },
        h('div', { class: 'dossier-head' },
            art?.card && h('img', { class: 'dossier-art', src: art.card, alt: top }),
            h('div', {}, h('h3', {}, p.name), h('p', { class: 'dim' }, `${num(p.games)} games, ${num(p.wins)} won, ${num(p.games - p.wins)} lost. Plays ${top} the most`))),
        h('div', { class: 'stat-grid' },
            stat('Win rate', pct(p.winRate), `last 10: ${pct(p.recentWinRate)}`),
            stat('Streak', `${p.streak.length} ${p.streak.won ? 'won' : 'lost'}`, `best run: ${p.bestStreak} wins`),
            stat('Kills per game', one(p.kills)), stat('Deaths per game', one(p.deaths)), stat('Assists per game', one(p.assists)), stat('KDA', one(p.kda)),
            stat('Damage per minute', num(p.damagePerMin)), stat('Souls per minute', num(p.soulsPerMin)),
            stat('Headshot', pct(p.headshot), 'hero hits only'), stat('Accuracy', pct(p.accuracy), 'every target'),
            stat('Average placement', one(p.place), 'of 12, by our mark'), stat('Finished first', num(p.firsts), `top 3: ${num(p.topThree)} ${p.topThree === 1 ? 'time' : 'times'}`),
            stat('MVP picks', num(p.mvps), `key player: ${num(p.keyPlayer)}`), stat('Gave to the enemy', short(p.gaveAway), 'souls per game'),
            stat('Match length', `${Math.round(p.minutesPerGame)} min`, 'on average'),
            p.aim && stat('Hit on heroes', pct(p.aim.hitRate), `shots at enemy heroes, ${num(p.aim.games)} games`),
            p.aim && stat('Headshots on heroes', pct(p.aim.headRate), 'of hits on heroes'),
            p.aim && stat('Parries per game', one(p.aim.parries)),
            p.aim && stat('Got parried', one(p.aim.gotParried), 'per game, at least')),
        winsWith(p),
        h('h4', {}, 'Favourite heroes'),
        bars(p.heroes.map(e => ({
            label: h('span', { class: 'who' }, face(NOBODY, e.hero), e.hero),
            parts: [[e.games, 'var(--gun)']], text: `${e.games} ${e.games === 1 ? 'game' : 'games'}, ${pct(e.wins / e.games)} won`,
            title: `${e.hero}: ${e.games} games, ${e.wins} won, KDA ${one(e.kda)}`,
        })), mostGames),
        h('h4', {}, 'Last games'),
        h('div', { class: 'recent' }, p.recent.map(g => h('a', {
            class: `chip result ${g.won ? 'good' : 'bad'}`, href: `?match=${g.id}`, title: `${when(g.started)}: open this match`,
        }, face(NOBODY, g.hero), `${g.won ? 'W' : 'L'} ${g.kills}/${g.deaths}/${g.assists}`, h('span', { class: 'dim' }, `#${g.place}`)))));
}

/** For one hero at a time: the items this person finished with most, and how often those games were won. */
function winsWith(p) {
    if (!p.perHero.length) return null;
    const hero = p.perHero.find(u => u.hero === state.ui.winsHero) || p.perHero[0];
    return h('div', { class: 'wins-with' },
        h('h4', {}, `What ${p.name} wins with`),
        h('div', { class: 'toolbar', role: 'group' }, p.perHero.slice(0, 8).map(u => h('button', { type: 'button', 'aria-pressed': String(u.hero === hero.hero), onclick: () => { state.ui.winsHero = u.hero; draw(); } }, `${u.hero} (${u.games})`))),
        hero.items.length ? bars(hero.items.map(i => ({
            label: h('span', { class: 'who' }, icon(i.name), i.name), parts: [[i.wins / i.games, 'var(--good)']], text: `${pct(i.wins / i.games)} of ${i.games}`,
        })), 1) : h('p', { class: 'dim' }, 'No item was bought often enough on this hero to say anything.'),
        h('p', { class: 'dim' }, `${hero.hero}: ${hero.games} games, ${pct(hero.wins / hero.games)} won overall. Items bought late show up in long games, so read this as a hint, not a rule.`));
}

/** One pair seen from `me`: who the other is and what happened between them. */
function between(pair, me) {
    const first = pair.a === me;
    return {
        other: first ? pair.bName : pair.aName, together: pair.together, togetherWins: pair.togetherWins, against: pair.against,
        meWins: first ? pair.aWins : pair.against - pair.aWins,
        took: first ? pair.bLostToAAlly : pair.aLostToBAlly,           // their bags that I picked up
        gave: first ? pair.aLostToBAlly : pair.bLostToAAlly,           // my bags that they picked up
    };
}

function together(data, picked) {
    const mine = data.pairs.filter(p => p.a === picked.account || p.b === picked.account).map(p => between(p, picked.account));
    const faced = data.pairs.some(p => p.against);
    const columns = [
        { label: `With ${picked.name}`, value: r => r.other },
        { label: 'Games together', value: r => r.together, format: num },
        { label: 'Win % together', value: r => r.together ? r.togetherWins / r.together : 0, format: pct, best: true },
        { label: 'Took from them', value: r => r.took, format: num },
        { label: 'They took from you', value: r => r.gave, format: num },
        ...(faced ? [{ label: 'Games against', value: r => r.against, format: num }, { label: 'Win % against', value: r => r.against ? r.meWins / r.against : 0, format: pct }] : []),
    ];
    const everyone = data.pairs.map(p => ({ ...p, rate: p.together ? p.togetherWins / p.together : 0 }));
    return [
        h('p', { class: 'dim' }, `${picked.name} with each other friend. "Took" is souls from a bag a teammate dropped and the other one picked up.${faced ? '' : ' Your friends have never been on opposite teams.'}`),
        table('friends-with', columns, mine),
        h('h4', {}, 'Every pair'),
        table('friends-pairs', [
            { label: 'Pair', value: p => `${p.aName} + ${p.bName}` },
            { label: 'Games together', value: p => p.together, format: num },
            { label: 'Won', value: p => p.togetherWins, format: num },
            { label: 'Win %', value: p => p.rate, format: pct, best: true },
        ], everyone),
    ];
}
