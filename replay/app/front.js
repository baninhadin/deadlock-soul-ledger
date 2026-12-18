// The real front page: the whole match, no hero picking.
import { h, panel, table, hero, heroArt, tip, num, short, signed, clock, total, teamName, side } from './core.js';
// the game's ranks: 1 is the MVP, 2 and 3 are the key players, one from each side
const honour = rank => rank === 1 ? 'MVP' : 'Key player';
import { leadPanel, sources } from './views-a.js';
import { GROUPS, PENALTY_POINTS, breakdown } from './mark.js';

const best = (list, score) => list.reduce((a, b) => score(b) > score(a) ? b : a, list[0]);

function swings(m) {
    const net = Object.fromEntries(m.heroes.map(x => [x, 0]));
    for (const e of m.events) {
        if (e.from === e.to) continue;
        if (e.to in net) net[e.to] += e.souls;
        if (e.from in net) net[e.from] -= e.souls;
    }
    return net;
}

function headline(m, mvp, loser) {
    const winner = teamName(m.winner);
    const kills = team => m.heroes.filter(x => m.teams[x] === team).reduce((n, x) => n + m.summary[x].kills, 0);
    const margin = Math.abs(kills('team_1') - kills('team_2'));
    const comeback = m.lead.some(([, v]) => (m.winner === 'team_1' ? -v : v) > 10000);
    if (comeback) return `${winner} rises from the grave behind ${mvp}`;
    if (margin >= 20) return `Massacre downtown: ${mvp} leads ${winner} rampage`;
    if (margin <= 5) return `Photo finish as ${mvp} edges it for ${winner}`;
    return `${mvp} delivers the night to ${winner}`;
}

export function matchPage(m) {
    const net = swings(m);
    const ranked = breakdown(m);
    const podium = m.heroes.filter(x => m.summary[x].mvpRank).sort((a, b) => m.summary[a].mvpRank - m.summary[b].mvpRank);
    const mvp = podium[0] || ranked[0].x;
    const beaten = m.heroes.filter(x => m.teams[x] !== m.winner);          // "broke" belongs to the side that lost
    const loser = best(beaten.length ? beaten : m.heroes, x => -net[x]);
    const kills = team => m.heroes.filter(x => m.teams[x] === team).reduce((n, x) => n + m.summary[x].kills, 0);
    const losing = m.winner === 'team_1' ? 'team_2' : 'team_1';
    const nick = x => h('i', { class: 'nick' }, m.players[x] || '');
    const line = x => {
        const s = m.summary[x];
        return h('div', { class: 'figures' }, h('b', {}, `${s.kills} / ${s.deaths} / ${s.assists}`), h('span', {}, `${short(s.playerDamage)} damage, ${short(s.netWorth)} souls`));
    };
    const portrait = (x, cls, stamp) => h('figure', { class: cls },
        stamp && h('span', { class: `stamp ${stamp[1]}` }, stamp[0]),
        heroArt(x).card && h('img', { src: (cls === 'gloating' && heroArt(x).gloat) || heroArt(x).card, alt: x }),
        h('figcaption', {}, hero(m, x), ' ', nick(x)));

    const heist = best(m.events.filter(e => e.from !== e.to), e => e.souls);
    const fight = m.fights.length ? best(m.fights, f => f.deaths.length * 100000 + f.souls.team_1 + f.souls.team_2) : null;
    const turn = m.swings.length ? best(m.swings, w => Math.abs(w.change)) : null;
    const richest = best(m.heroes, x => net[x]);
    const bruiser = best(m.heroes, x => m.summary[x].playerDamage);
    const item = (title, ...body) => h('article', { class: 'item' }, h('h4', {}, title), h('p', {}, body));

    return [
        h('div', { class: 'lead-story' },
            h('h2', { class: 'splash' }, headline(m, mvp, loser)),
            h('p', { class: 'deck' }, `${teamName(m.winner)} beats ${teamName(losing)} ${kills(m.winner)} to ${kills(losing)} after ${Math.round(m.duration / 60)} minutes`)),
        h('div', { class: 'columns' },
            h('div', { class: 'column' },
                h('h3', {}, 'Toast of the town'),
                portrait(mvp, 'gloating', ['MVP', 'won']), line(mvp),
                podium.length > 1 && h('div', { class: 'runners' }, [...podium.slice(1)].sort((a, b) => Number(m.teams[b] === m.winner) - Number(m.teams[a] === m.winner))
                    .map(x => h('div', { class: 'row' }, h('b', {}, `Key player, ${m.teams[x] === m.winner ? 'winners' : 'losers'}`), hero(m, x), nick(x))))),
            h('div', { class: 'column centre' },
                h('h3', {}, 'Tonight’s highlights'),
                heist && item('The biggest heist', hero(m, heist.to), heist.type === 'kill' ? ' took ' : ' made off with a bag of ', h('b', {}, num(heist.souls)), ' souls from ', hero(m, heist.from), ` at ${clock(heist.t)}.`),
                fight && item('The bloodiest brawl', `At ${clock(fight.start)}, ${fight.deaths.length} fell. `, fight.winner ? `${teamName(fight.winner)} came out ahead.` : 'Neither side could claim it.'),
                turn && item('The turning point', `Between ${clock(turn.start)} and ${clock(turn.end)} the lead swung ${num(Math.abs(turn.change))} souls towards ${teamName(turn.change > 0 ? 'team_1' : 'team_2')}.`),
                item('Top earner on the street', hero(m, richest), ` came out ${signed(net[richest])} souls ahead of everyone they traded with.`),
                item('Heaviest hitter', hero(m, bruiser), ` dealt ${num(m.summary[bruiser].playerDamage)} damage to heroes.`)),
            h('div', { class: 'column' },
                h('h3', {}, 'Down on their luck'),
                portrait(loser, 'sunk', ['BROKE', '']), line(loser),
                h('p', { class: 'copy plain' }, 'Surrendered ', h('b', {}, num(-net[loser])), ' more souls than they took, the worst ledger on the losing side.'))),
        panel('The MVP count',
            h('div', { class: 'mvp' }, table('mvp', [
                { label: 'Hero', value: r => r.x, cell: r => [hero(m, r.x), m.summary[r.x].mvpRank ? h('span', { class: 'medal' }, honour(m.summary[r.x].mvpRank)) : null] },
                ...GROUPS.map(([label, c], g) => ({
                    label, value: r => r.groups[g].score,
                    cell: r => tip(h('span', { class: 'track meter' }, h('i', { style: `width:${r.groups[g].score * 100}%;background:${c}` })),
                        r.groups[g].parts.map(p => `${p.label}: ${p.show(p.value)}${p.share === null ? ' (nobody scored)' : ''}`).join('\n')),
                })),
                { label: 'Gave away', value: r => r.given, cell: r => tip(h('span', { class: 'bad' }, r.given ? `\u2212${short(r.given)}` : '0'), `Souls handed to the other side by kills and stolen bags. Costs up to ${PENALTY_POINTS} points: ${r.penalty.toFixed(1)} here.`) },
                { label: 'Our mark', value: r => r.score, cell: r => h('b', {}, Math.round(r.score)) },
            ], ranked)),
            !m.mapEvents && h('p', { class: 'dim' }, h('span', { class: 'tag-old' }, 'older data'), ' This match was read before urn, Rift and mid boss were recorded, so Objectives is scored on objective damage alone.'),
            h('p', { class: 'dim' }, 'Click a column to sort, hover a bar for its parts. MVP and Key player are the game’s own picks. The bars and mark are ours: every part is measured against the best in the lobby, and what a hero gave away to the other side is taken off, so the mark can disagree with the game.')),
        h('div', { style: 'height:22px' }),
        leadPanel(m),
    ];
}
