// The newsroom: turns match data into headlines, section decks and the front page.
import { h, panel, face, hero, heroArt, icon, tip, tint, num, short, signed, pct, clock, span, total, teamName, donut, KINDS } from './core.js';
import { leadPanel, sources } from './views-a.js';
// every hero named in running text is marked as one, so a nickname like a hero name cannot be mistaken for it
const H = (m, x) => hero(m, x);

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
const best = (list, score) => list.reduce((a, b) => score(b) > score(a) ? b : a, list[0]);
const tally = list => Object.entries(list.reduce((a, k) => (a[k] = (a[k] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1])[0];

/** Everything the writers need to know about one hero in one match. */
export function facts(m, focus) {
    const me = m.summary[focus];
    const team = m.teams[focus];
    const mates = m.heroes.filter(x => m.teams[x] === team);
    const myDeaths = m.deaths.filter(d => d.victim === focus);
    let got = 0, gave = 0;
    const net = Object.fromEntries(m.heroes.map(x => [x, 0]));
    for (const e of m.events) {
        if (e.from === e.to) continue;
        if (e.to === focus) got += e.souls;
        if (e.from === focus) gave += e.souls;
        if (e.to in net) net[e.to] += e.souls;
        if (e.from in net) net[e.from] -= e.souls;
    }
    const dealt = to => sources(m, focus).reduce((n, x) => n + (x.targets[to] || 0), 0);
    const enemies = m.heroes.filter(x => m.teams[x] !== team);
    const target = best(enemies, dealt);
    const joined = m.fights.filter(f => focus in f.damage);
    const kills = t => m.heroes.filter(x => m.teams[x] === t).reduce((n, x) => n + m.summary[x].kills, 0);
    return {
        me, team, mates, myDeaths, got, gave, swing: got - gave, net, joined,
        won: team === m.winner,
        fightsWon: joined.filter(f => f.winner === team).length,
        alone: myDeaths.filter(d => !d.near.some(n => n.ally)).length,
        nemesis: tally(myDeaths.map(d => d.killer)),
        prey: tally(m.deaths.filter(d => d.killer === focus).map(d => d.victim)),
        target, targetShare: dealt(target) / (me.playerDamage || 1),
        dead: myDeaths.reduce((n, d) => n + d.respawn, 0),
        topKills: me.kills > 0 && m.heroes.every(x => m.summary[x].kills <= me.kills),
        score: [kills('team_1'), kills('team_2')],
        winner: teamName(m.winner), minutes: Math.round(m.duration / 60),
    };
}

export function headline(m, focus, f = facts(m, focus)) {
    const side = teamName(f.team);
    if (f.won && f.swing > 3000) return `${focus} cleans out the till as ${side} takes the town`;
    if (f.won && f.topKills) return `${focus} leaves ${f.me.kills} bodies on the road to victory`;
    if (f.won && f.swing < -3000) return `${side} triumphs though ${focus} pays dearly`;
    if (f.won) return `${side} carries the day with ${focus} in the thick of it`;
    if (f.me.deaths >= 10) return `${focus} found at the scene ${f.me.deaths} times`;
    if (f.swing > 0) return `${focus} turns a profit as the house burns down`;
    if (f.alone * 2 > f.myDeaths.length) return `Lone wolf ${focus} walks into the dark`;
    if (f.swing < -5000) return `${focus} bankrupt: ${short(-f.swing)} souls gone in one night`;
    return `${side} falls as ${focus} fails to hold the line`;
}

const biggest = (m, test = () => true) => best(m.events.filter(e => e.from !== e.to && test(e)), e => e.souls);

/** [kicker, headline, deck] for each section of the paper. */
export function section(view, m, focus) {
    const f = facts(m, focus);
    switch (view) {
    case 'story': {
        const e = biggest(m);
        return ['Live from the streets', 'Follow the souls', e ? ['The night\u2019s biggest heist: ', H(m, e.to), ` took ${num(e.souls)} from `, H(m, e.from), ` at ${clock(e.t)}`] : 'Not a soul changed hands'];
    }
    case 'scoreboard': {
        const rich = best(m.heroes, x => m.summary[x].netWorth);
        return ['Final figures', 'The box score', [H(m, rich), ` tops the money table with ${num(m.summary[rich].netWorth)} souls`]];
    }
    case 'souls': {
        const took = biggest(m, e => e.to === focus), lost = biggest(m, e => e.from === focus);
        return ['The money trail', `Who feeds whom`, [took && ['Best score came off ', H(m, took.from)], took && lost && '; ', lost && ['the costliest loss went to ', H(m, lost.to)]]];
    }
    case 'damage': {
        const top = best(sources(m, focus), x => total(x.targets));
        return ['Ballistics report', `${focus}’s weapon of choice`, top ? `${top.source} did ${pct(total(top.targets) / (f.me.playerDamage || 1))} of ${focus}’s damage to heroes` : 'No shots on record'];
    }
    case 'deaths':
        return ['Obituaries', f.myDeaths.length ? `${focus}, buried ${plural(f.myDeaths.length, 'time')}` : `${focus} survives the night`,
            f.myDeaths.length ? `${plural(f.alone, 'passing')} with no friend at the bedside. Services lasted ${span(f.dead)} in all` : 'The undertaker went home early'];
    case 'fights':
        return ['War correspondent', `${f.fightsWon} won of ${f.joined.length} fought`, [H(m, focus), ` was absent from ${plural(m.fights.length - f.joined.length, 'battle')}`]];
    case 'team': {
        const partner = best(f.mates.filter(x => x !== focus), x => m.deaths.filter(d => [d.killer, ...d.assists].includes(x) && [d.killer, ...d.assists].includes(focus)).length);
        return ['Underworld connections', 'Partners in crime', partner ? ['Police link ', H(m, focus), ' most often with ', H(m, partner)] : ''];
    }
    case 'graphs': return ['Financial pages', 'Markets over the night', 'Fortunes made and lost, minute by minute'];
    case 'lanes': return ['Neighbourhood beat', 'Trouble on three streets', 'Where each block stood nine minutes in'];
    case 'builds': return ['Shopping column', `What ${focus} bought`, `${plural(m.builds[focus].filter(i => i.kind === 'item').length, 'purchase')} logged at the counter`];
    case 'map': return ['Crime map', 'Where the bodies fell', 'Every mark is a death'];
    default: return ['', '', ''];
    }
}

/** The soul market tape across the top of the page. */
export function ticker(m) {
    const f = facts(m, m.heroes[0]);
    const movers = [...m.heroes].sort((a, b) => f.net[b] - f.net[a])
        .map(x => h('b', { class: f.net[x] >= 0 ? 'up' : 'down' }, `${x} ${signed(f.net[x])} ${f.net[x] >= 0 ? '▲' : '▼'}`));
    const line = () => h('span', {}, h('b', {}, 'SOUL MARKET'), ...movers.map(n => n.cloneNode(true)), h('b', {}, `${f.winner} wins ${Math.max(...f.score)} to ${Math.min(...f.score)}`));
    return [line(), line()];    // two copies make the loop seamless
}

export function yourStory(m, focus) {
    const f = facts(m, focus);
    const art = heroArt(focus);
    const who = m.players[focus] || focus;
    const nemesis = f.nemesis?.[0];
    const stat = (value, label) => h('div', {}, h('b', { class: 'count' }, value), label);
    const money = (label, value, cls) => h('tr', {}, h('td', {}, label), h('td', { class: cls }, h('span', { class: 'count' }, value)));

    const blotter = m.events.filter(e => (e.to === focus || e.from === focus) && e.from !== e.to)
        .sort((a, b) => b.souls - a.souls).slice(0, 6).sort((a, b) => a.t - b.t)
        .map(e => {
            const mine = e.to === focus;
            const what = e.type === 'kill'
                ? [H(m, mine ? focus : e.to), ' puts down ', H(m, mine ? e.from : focus)]
                : mine ? [H(m, focus), ' lifts the bag of ', H(m, e.from)] : [H(m, e.to), ' makes off with the bag of ', H(m, focus)];
            return h('tr', {}, h('td', {}, h('b', {}, clock(e.t)), ' ', what), h('td', { class: mine ? 'up' : 'down' }, (mine ? '+' : '−') + num(e.souls)));
        });

    const story = [
        ['Witnesses report ', H(m, focus), ` joined ${f.joined.length} of ${m.fights.length} teamfights and walked away a winner from ${f.fightsWon}. `],
        f.alone ? [`Neighbours say ${f.alone} of ${f.myDeaths.length} deaths came with no friend within thirty metres. `] : ['No death came without a friend close by. '],
        f.target && f.targetShare > 0 ? [H(m, f.target), `, the favourite target, absorbed ${pct(f.targetShare)} of all damage dealt. `] : [],
        f.prey ? [H(m, f.prey[0]), ` suffered worst, falling ${times(f.prey[1])} to the same hand.`] : [],
    ];
    const robbed = m.events.filter(e => e.from === focus && e.to === nemesis).reduce((n, e) => n + e.souls, 0);

    const owned = m.builds[focus].filter(i => i.kind === 'item' && !i.sold);

    return [
        h('div', { class: 'lead-story' },
            h('h2', { class: 'splash' }, headline(m, focus, f)),
            h('p', { class: 'deck' }, `${who} ${f.swing >= 0 ? 'nets' : 'drops'} ${num(Math.abs(f.swing))} souls as ${f.winner} takes it ${Math.max(...f.score)} to ${Math.min(...f.score)} in ${f.minutes} brutal minutes`)),
        h('div', { class: 'columns' },
            h('div', { class: 'column' },
                nemesis && heroArt(nemesis).card
                    ? h('div', { class: 'wanted' }, h('div', { class: 'w' }, 'WANTED'),
                        h('img', { src: heroArt(nemesis).gloat || heroArt(nemesis).card, alt: nemesis }),
                        h('div', { class: 'who-wanted' }, H(m, nemesis)), h('div', {}, 'For ending ', H(m, focus), ` ${times(f.nemesis[1])}`),
                        h('div', { class: 'down' }, `Took ${num(robbed)} souls off ${focus}`))
                    : h('div', { class: 'wanted' }, h('div', { class: 'w' }, 'NO ONE'), h('div', {}, `Nobody laid a finger on ${focus}`)),
                h('h3', {}, 'Police blotter'),
                h('table', { class: 'ledger' }, h('tbody', {}, blotter))),
            h('div', { class: 'column centre' },
                h('figure', { style: tint(m, focus) },
                    h('span', { class: f.won ? 'stamp won' : 'stamp' }, f.won ? 'VICTORY' : 'DEFEAT'),
                    art.card && h('img', { src: (f.won ? art.gloat : art.card) || art.card, alt: focus }),
                    h('figcaption', {}, `${focus} (${who}), photographed after the final bell`)),
                h('div', { class: 'byline' }, stat(f.me.kills, 'kills'), stat(f.me.deaths, 'deaths'), stat(f.me.assists, 'assists')),
                h('div', { class: 'pockets' }, h('span', {}, 'Found in their pockets:'), owned.map(i => tip(icon(i.name), i.name)))),
            h('div', { class: 'column' },
                h('h3', {}, f.alone * 2 >= f.myDeaths.length && f.myDeaths.length ? 'Lone wolf warning' : 'Eyewitness account'),
                h('p', { class: 'copy' }, story),
                h('h3', {}, 'Market report'),
                h('table', { class: 'ledger' }, h('tbody', {},
                    money('Souls taken', num(f.got), 'up'), money('Souls surrendered', num(f.gave), 'down'),
                    money('Net worth', num(f.me.netWorth)), money('Hero damage', num(f.me.playerDamage)),
                    money('Damage taken', num(f.me.playerDamageTaken)), money('Time spent dead', span(f.dead)))),
                h('h3', {}, 'Ammunition'),
                donut(KINDS.map(([key, label, c]) => [label, m.split[focus][key], c]), short(total(m.split[focus]))))),
        leadPanel(m),
    ];
}
