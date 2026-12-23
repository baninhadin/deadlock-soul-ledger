import { KINDS, state, draw, showView, h, s, panel, table, bars, legend, toggle, choice, loadSlice, clocks, mitigation, lineChart, tip, num, short, signed, pct, clock, total, hero, side, color, teamName, face, icon, named, heroArt, nice } from './core.js';

const kindColor = Object.fromEntries(KINDS.map(([key, , c]) => [key, c]));

// ---- the tactical map, laid out like the in-game one ----
const MAP_HALF = 10750;                          // how far the minimap picture reaches from the centre
const ENEMY = '#d9492f', OWN_SPARE = '#f4e6cb';
// your side's three lanes keep their own colours, the other side is all red
const laneColor = x => x < -2200 ? '#f2c933' : x > 2200 ? '#6cb33f' : '#2fc0e6';
const sideColor = (m, team, x) => team === m.teams[state.focus] ? laneColor(x) : ENEMY;

export function mapBase(m, { live = false } = {}) {
    const X = x => 500 + x / MAP_HALF * 500, Y = y => 500 - y / MAP_HALF * 500;
    const map = state.assets.map || { paths: [], camps: [], shops: [], buffs: [], rift: [], urn: [], midboss: [] };
    const stamp = (name, [x, y], size, title) => {
        const icon = s('image', { href: `img/map_${name}`, x: X(x) - size / 2, y: Y(y) - size / 2, width: size, height: size });
        return title ? tip(icon, title) : icon;
    };
    const lane = p => {
        const [x0, y0, x1, y1, x2, y2, x3, y3] = p.p;
        return s('path', { d: `M${X(x0)} ${Y(y0)}C${X(x1)} ${Y(y1)} ${X(x2)} ${Y(y2)} ${X(x3)} ${Y(y3)}`,
            fill: 'none', stroke: sideColor(m, p.side, p.x), 'stroke-width': 3.2, 'stroke-linecap': 'round', opacity: .75 });
    };
    const svg = s('svg', { viewBox: '0 0 1000 1000', role: 'img', 'aria-label': 'Match map' },
        s('circle', { cx: 500, cy: 500, r: 520, fill: '#332f27' }),
        s('image', { href: 'img/minimap.webp', x: 0, y: 0, width: 1000, height: 1000 }),
        map.paths.map(lane),
        map.camps.map(c => stamp(`${c.kind}.webp`, c.pos, 17, `${c.kind === 'vault' ? 'Sinner\u2019s Sacrifice' : c.kind + ' neutral camp'}`)),
        map.shops.map(p => stamp('shop.webp', p, 24, 'Curiosity shop')),
        map.buffs.map(p => stamp('buff.svg', p, 26, 'Bridge buff')),
        !live && map.rift.map(p => stamp('rift.svg', p, 30, 'Unstable Rift spot')),
        map.urn.map(p => tip(s('circle', { cx: X(p[0]), cy: Y(p[1]), r: 12, fill: 'none', stroke: '#7fe3c4', 'stroke-width': 3, 'stroke-dasharray': '5 4' }), 'Soul Urn delivery')),
        !live && map.midboss.map(p => stamp('midboss.webp', p, 46, 'Mid Boss')));
    return { svg, X, Y };
}

/** Objectives as diamonds in lane colours, red for the other side; destroyed ones fade out. */
export function structures(m, svg, X, Y, size = 13) {
    const layer = s('g', {});
    svg.append(layer);
    const drawn = m.structures.map(o => {
        const x = X(o.pos[0]), y = Y(o.pos[1]);
        const base = o.type === 'Base Guardian' || o.type === 'Patron';
        const fill = o.team === m.teams[state.focus] ? (base ? OWN_SPARE : laneColor(o.pos[0])) : ENEMY;
        const diamond = (r, extra) => s('rect', { x: x - r, y: y - r, width: r * 2, height: r * 2, transform: `rotate(45 ${x} ${y})`, ...extra });
        let shape;
        if (o.type === 'Walker') shape = [diamond(size * 1.35, { fill }), diamond(size * .55, { fill: '#17120c' })];
        else if (o.type === 'Patron') {
            const r = size * 3.1, up = o.pos[1] > 0 ? 1 : -1;
            shape = [s('path', { d: `M${x - r} ${y}A${r} ${r} 0 0 ${up > 0 ? 1 : 0} ${x + r} ${y}`, fill: 'none', stroke: fill, 'stroke-width': size * 1.1 }), diamond(size * 1.2, { fill })];
        } else if (o.type === 'Base Guardian') shape = [diamond(size * .72, { fill }), diamond(size * .26, { fill: '#17120c' })];
        else shape = [diamond(size, { fill })];
        const g = tip(s('g', {}, shape), `${teamName(o.team)} ${o.type}${o.gone ? ', destroyed at ' + clock(o.gone) : ''}`);
        layer.append(g);
        return { o, g };
    });
    return { update: t => drawn.forEach(({ o, g }) => g.setAttribute('opacity', o.gone && t >= o.gone ? .16 : 1)) };
}

// a hero on the map is their portrait in a team-coloured ring
export function marker(m, name, x, y, focus, text, size) {
    const r = size || (name === focus ? 24 : 17);
    const picture = heroArt(name).face;
    return tip(s('g', {},
        s('circle', { cx: x, cy: y, r, fill: color(m, name) }),
        picture && s('image', { href: picture, x: x - r * .85, y: y - r * .85, width: r * 1.7, height: r * 1.7, style: 'clip-path:circle(50%)' }),
        name === focus && s('circle', { cx: x, cy: y, r: r + 4, fill: 'none', stroke: 'var(--text)', 'stroke-width': r / 6 })), text || name);
}

/** Heat over the map: how many seconds `focus` stood in each patch, from the per-second positions. */
function heat(m, focus, svg, X, Y, layer) {
    loadSlice(m, 'series').then(series => {
        const row = series?.stats[focus];
        if (!row || !svg.isConnected) return;
        const CELL = 450, counts = new Map();
        for (let t = 0; t < row.x.length; t++) {
            if (!row.alive[t]) continue;
            const key = `${Math.floor(row.x[t] / CELL)},${Math.floor(row.y[t] / CELL)}`;
            counts.set(key, (counts.get(key) || 0) + 1);
        }
        const peak = Math.max(1, ...counts.values());
        const paint = color(m, focus);
        for (const [key, n] of counts) {
            const [cx, cy] = key.split(',').map(Number);
            const size = X(CELL) - X(0);
            layer.append(tip(s('rect', { x: X(cx * CELL), y: Y((cy + 1) * CELL), width: size, height: size, fill: paint, opacity: Math.min(.85, .12 + .8 * Math.sqrt(n / peak)) }), `${n} s here`));
        }
    });
}

export function map(m, focus) {
    const mode = choice('mapMode', 'mine');
    const { svg, X, Y } = mapBase(m);
    const wantsHeat = mode === 'time' && m.rich;
    const heatLayer = s('g', {});
    svg.append(heatLayer);
    structures(m, svg, X, Y, 9);
    if (wantsHeat) heat(m, focus, svg, X, Y, heatLayer);
    const list = wantsHeat ? [] : m.deaths.filter(d => mode === 'all' || (mode === 'mine' ? d.victim === focus : d.killer === focus));
    for (const d of list) {
        const who = mode === 'kills' ? d.killer : d.victim;
        svg.append(marker(m, who, X(d.pos[0]), Y(d.pos[1]), '', `${clock(d.t)}  ${d.killer} killed ${d.victim}`, 22));
    }
    return [
        toggle('mapMode', [['mine', `Where ${focus} died`], ['kills', `Where ${focus} killed`], ['all', 'Every death'], ...(m.rich ? [['time', `Where ${focus} spent the game`]] : [])], 'mine'),
        // the same centred map, the same size, as in Follow the souls
        h('div', { class: 'story mapview' }, h('div', { class: 'stage' }, h('div', { class: 'board' }, svg)), h('div', { class: 'side' },
        wantsHeat ? panel('Time on the map', h('p', {}, `The darker a patch, the longer ${focus} stood in it while alive. Point at a patch for the seconds.`))
            : panel(`${list.length} ${list.length === 1 ? 'death' : 'deaths'} shown`, h('div', { class: 'list' }, list.map(d =>
                h('div', { class: 'row' }, h('time', {}, clock(d.t)), hero(m, d.killer), 'killed', hero(m, d.victim))))))),
    ];
}

// ---- teamfights ----

export function fights(m, focus) {
    if (!m.fights.length) return h('p', {}, 'No fights with two or more deaths in this match.');
    const index = Math.min(state.ui.fight || 0, m.fights.length - 1);
    const f = m.fights[index];
    const mine = m.teams[focus];
    const there = m.fights.filter(x => focus in x.damage);
    const name = x => x.winner ? teamName(x.winner) + ' won' : 'Even';
    const order = Object.entries(f.damage).sort((a, b) => b[1] - a[1]);
    return [
        h('div', { class: 'split' },
            h('div', { class: 'list full' }, m.fights.map((x, i) => h('button', {
                type: 'button', class: 'row', 'aria-pressed': String(i === index), onclick: () => { state.ui.fight = i; draw(); },
            }, h('time', {}, clock(x.start)), h('span', { class: x.winner ? (x.winner === 'team_1' ? 't1' : 't2') : 'dim' }, name(x)),
                h('span', { class: 'dim' }, `${x.lost.team_2} : ${x.lost.team_1}${focus in x.damage ? '' : `, without ${focus}`}`)))),
            h('div', {},
                h('p', { class: 'dim' }, `This fight started at ${clock(f.start)}. Click the time to watch it.`),
                h('div', { class: 'grid cols4' }, ['team_1', 'team_2'].map(t => h('div', { class: 'panel stat' },
                    h('b', { class: t === 'team_1' ? 't1' : 't2' }, num(f.souls[t])), h('span', {}, `souls to ${teamName(t)}, ${f.lost[t === 'team_1' ? 'team_2' : 'team_1']} ${f.lost[t === 'team_1' ? 'team_2' : 'team_1'] === 1 ? 'kill' : 'kills'}`)))),
                h('div', { class: 'grid cols2' },
                    panel('Damage in this fight', bars(order.map(([x, v]) => ({ label: hero(m, x), parts: [[v, color(m, x)]], text: short(v) })))),
                    panel('Deaths in order', h('div', { class: 'list' }, f.deaths.map(d => h('div', { class: 'row' }, h('time', {}, clock(d.t)), hero(m, d.killer), 'killed', hero(m, d.victim)))))))),
    ];
}

// ---- who hunts whom ----

export function team(m, focus) {
    const order = [...m.heroes].sort((a, b) => m.teams[a].localeCompare(m.teams[b]) || a.localeCompare(b));
    const involved = d => [d.killer, ...d.assists];
    const hunt = order.filter(x => m.teams[x] === m.teams[focus]);
    const victims = order.filter(x => m.teams[x] !== m.teams[focus]);
    const grid = (title, rows, cols, test, note) => {
        const values = rows.map(r => cols.map(c => m.deaths.filter(d => test(d, r, c)).length));
        const peak = Math.max(1, ...values.flat());
        return panel(title, h('div', { class: 'scroll' }, h('table', {},
            h('thead', {}, h('tr', {}, h('th', {}), cols.map(c => h('th', { title: c }, face(m, c))))),
            h('tbody', {}, rows.map((r, i) => h('tr', { class: r === focus ? 'focus' : undefined }, h('td', {}, hero(m, r)),
                values[i].map(v => h('td', v ? { class: 'heat', style: `--heat:${v / peak};--heat-color:${color(m, r)}` } : {}, v || '')))))))
        , h('p', { class: 'dim' }, note));
    };
    const partners = hunt.filter(x => x !== focus).map(x => ({ x, v: m.deaths.filter(d => involved(d).includes(focus) && involved(d).includes(x)).length })).sort((a, b) => b.v - a.v);
    return [
        h('div', { class: 'pair-grid' },
            grid(`Who ${teamName(m.teams[focus])} killed`, hunt, victims, (d, r, c) => d.victim === c && involved(d).includes(r), 'Row took part (kill or assist) in the column’s death.'),
            grid('Who they killed', victims, hunt, (d, r, c) => d.victim === c && involved(d).includes(r), 'Same, the other way round.')),
        h('div', { style: 'height:14px' }),
        panel(`Who ${focus} gets kills with`, bars(partners.map(p => ({ label: hero(m, p.x), parts: [[p.v, color(m, p.x)]], text: p.v })))),
    ];
}

// ---- graphs ----

/** Which heroes the Finance charts show: nobody picked means all twelve. */
const picked = () => state.ui.fshow || [];
const heroesShown = m => { const chosen = picked().filter(x => m.heroes.includes(x)); return chosen.length ? m.heroes.filter(x => chosen.includes(x)) : m.heroes; };
const shownName = (m, focus) => { const only = heroesShown(m); return only.length === 12 ? `${focus} against the lobby` : only.length === 1 ? only[0] : `${only.length} heroes`; };
function heroFilter(m, focus) {
    const chosen = picked().filter(x => m.heroes.includes(x));
    const set = list => { state.ui.fshow = list; draw(); };
    const team = t => m.heroes.filter(x => m.teams[x] === t);
    const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
    return h('div', { class: 'hero-filter', role: 'group', 'aria-label': 'Which heroes to show' },
        h('span', { class: 'hf-label' }, 'Show'),
        h('button', { type: 'button', 'aria-pressed': String(!chosen.length), onclick: () => set([]) }, 'All 12'),
        ['team_1', 'team_2'].map(t => h('button', { type: 'button', 'aria-pressed': String(same(chosen, team(t))), onclick: () => set(team(t)) }, teamName(t))),
        h('button', { type: 'button', 'aria-pressed': String(chosen.length === 1 && chosen[0] === focus), onclick: () => set([focus]) }, `Only ${focus}`),
        h('span', { class: 'hf-faces' }, m.heroes.map(x => h('button', {
            type: 'button', class: 'hf-hero', title: x, 'aria-label': x, 'aria-pressed': String(chosen.includes(x)),
            onclick: () => set(chosen.includes(x) ? chosen.filter(y => y !== x) : [...chosen, x]),
        }, face(m, x)))));
}

const METRICS = [['netWorth', 'Net worth'], ['playerDamage', 'Hero damage'], ['playerDamageTaken', 'Damage taken'], ['bossDamage', 'Objective damage'],
    ['playerHealing', 'Healing'], ['damageMitigated', 'Mitigated'], ['creepKills', 'Lane creeps'], ['neutralKills', 'Neutral camps'], ['denies', 'Denies'], ['kills', 'Kills'], ['deaths', 'Deaths'], ['assists', 'Assists']];

const PALETTE = ['#c8660e', '#2a66a8', '#14602f', '#5f3a8f', '#a8261b', '#b8a21c', '#17838a', '#c4558a', '#6b6b6b', '#6e4a22', '#4b5fd0', '#7cae32', '#17120c'];
const words = n => n.replace(/([a-z])([A-Z])/g, '$1 $2');

const ranking = (m, focus, metric, title) => {
    const value = x => m.series[x][metric].at(-1) || 0;
    const list = heroesShown(m);
    return panel(`${title}: ${list.length === 12 ? 'all 12' : list.length === 1 ? list[0] : list.length + ' heroes'}`, bars([...list].sort((a, b) => value(b) - value(a)).map(x => ({
        label: hero(m, x), parts: [[value(x), color(m, x)]], text: num(value(x)),
    }))));
};
// how often each other hero shows up in a list of names
const byHero = (m, title, names, empty) => {
    const count = names.reduce((a, n) => (a[n] = (a[n] || 0) + 1, a), {});
    const rows = Object.entries(count).sort((a, b) => b[1] - a[1]);
    return panel(title, rows.length ? bars(rows.map(([x, v]) => ({ label: hero(m, x), parts: [[v, color(m, x)]], text: v }))) : h('p', { class: 'dim' }, empty));
};
/** the detail of these figures is in Ballistics, so it is not drawn twice */
const elsewhere = (focus, type, what) => panel(null, h('p', {}, `${what} in Ballistics, next to the rest of the damage figures.`),
    h('button', { type: 'button', class: 'go', onclick: () => { state.ui.damageType = type; showView('damage'); scrollTo(0, 0); } }, `Open ${focus}\u2019s Ballistics`));

function breakdown(m, focus, metric, title) {
    switch (metric) {
    case 'netWorth': {
        const names = [...new Set(m.heroes.flatMap(x => m.gold[x].map(g => g.source)))];
        const colorOf = Object.fromEntries(names.map((n, i) => [n, PALETTE[i % PALETTE.length]]));
        const sum = x => m.gold[x].reduce((n, g) => n + g.souls, 0);
        // the game's own names, with the two that are not obvious spelled out
        const SOURCE_NAME = { Neutrals: 'Neutrals (camps, Sinner\u2019s, Mid Boss, bags)', NeutralCamps: 'Neutral camps', SinnersSacrifice: 'Sinner\u2019s Sacrifice', MidBoss: 'Mid Boss', NeutralCreatures: 'Other neutral creatures', SoulBags: 'Soul bags picked up', NeutralsOther: 'Neutrals, not itemised', Bosses: 'Buildings', Players: 'Kills (players)', Breakable: 'Boxes (breakables)', LaneCreeps: 'Lane creeps', TeamBonus: 'Team bonus', Treasure: 'Treasure', ItemTrophyCollector: 'Trophy Collector', ItemGooseEgg: 'Golden Goose Egg', ItemCultistSacrifice: 'Cultist Sacrifice' };
        const MEANS = {
            Players: 'Souls for killing enemy heroes.',
            Assists: 'Souls for helping with a kill someone else landed.',
            LaneCreeps: 'Troopers killed on the three lanes.',
            NeutralCamps: 'Souls for killing the neutral camps in the jungle, and the orbs they drop.',
            SinnersSacrifice: 'Orbs dropped when one of the 15 Sinner\u2019s Sacrifice objects on the map is destroyed. They stand at fixed spots, take five hits, and come back a few minutes later. The game counts these under Neutrals.',
            MidBoss: 'The reward every hero of the team that killed the Mid Boss gets.',
            NeutralCreatures: 'Souls for killing other creatures the game counts as neutral, such as summoned skeletons and sentries.',
            SoulBags: 'Souls picked up from the ground: the bag a hero drops when dying, and a few other pickups.',
            NeutralsOther: 'Part of the game\u2019s Neutrals figure that its soul payments do not explain.',
            Neutrals: 'The game\u2019s own bucket for everything that is not a lane creep or a hero kill: neutral camps and their orbs, the Mid Boss reward, other neutral creatures (summoned skeletons, sentries) and soul bags you pick up. A hero who picks up many bags has a big number without farming a single camp.',
            Bosses: 'The enemy\u2019s buildings: Guardians, Walkers, Base Guardians and the Patron (the game files them under "bosses"). It follows the number of buildings a team destroyed. The Mid Boss is not here, its reward is paid under Neutrals.',
            Treasure: 'Souls for taking a Rift (paid to every hero of the team that took it) and for delivering the Soul Urn (paid to the carrier). Rifts are the bigger part.',
            Denies: 'Souls for your denies, the number in the Denies column.',
            TeamBonus: 'A steady trickle every hero on a team gets together: a few souls every few seconds.',
            Breakable: 'Boxes and other breakable things around the map.',
            ItemTrophyCollector: 'Souls your Trophy Collector item gave you.',
            ItemGooseEgg: 'Souls from the Golden Goose Egg item.',
            ItemCultistSacrifice: 'Souls from the Cultist Sacrifice item.',
        };
        const mine = [...m.gold[focus]].sort((a, b) => b.souls - a.souls), mineTotal = sum(focus) || 1;
        return [
            panel(`Where ${focus}\u2019s ${num(sum(focus))} earned souls came from`,
                bars(mine.map(g => ({ label: SOURCE_NAME[g.source] || words(g.source), parts: [[g.souls, colorOf[g.source]]], text: `${num(g.souls)}  ${pct(g.souls / mineTotal)}` })), mine[0]?.souls || 1),
                h('p', {}, `Net worth at the end was ${num(m.summary[focus].netWorth)}: and dying cost ${num(m.summary[focus].goldDeathLoss || 0)} along the way. The game’s split does not add up to the last soul.`),
                h('p', {}, `Of these, ${num(m.events.filter(e => e.type === 'bag' && e.to === focus).reduce((n, e) => n + e.souls, 0))} were picked up from dropped soul bags.`),
                h('p', { class: 'dim' }, 'The game\u2019s own split of every soul earned. Its "Neutrals" figure is broken into camps, Sinner\u2019s Sacrifice, the Mid Boss and soul bags from the soul payments in the replay.')),
            panel('What each soul source is', h('dl', { class: 'means' }, names.flatMap(n => [h('dt', {}, h('i', { style: `background:${colorOf[n]}` }), SOURCE_NAME[n] || words(n)), h('dd', {}, MEANS[n] || 'Not identified yet.')])),
                h('p', { class: 'dim' }, 'Worked out from the game\u2019s own soul payments in three replays. ', h('a', { href: 'https://github.com/baninhadin/deadlock-soul-ledger/blob/main/docs/STATS.md', rel: 'noopener' }, 'How it was checked'))),
            panel(heroesShown(m).length === 12 ? 'Where souls came from, everyone' : 'Where souls came from, the heroes shown', bars([...heroesShown(m)].sort((a, b) => sum(b) - sum(a)).map(x => ({
                label: hero(m, x), parts: m.gold[x].map(g => [g.souls, colorOf[g.source]]), text: short(sum(x)),
                title: [x, ...[...m.gold[x]].sort((a, b) => b.souls - a.souls).map(g => `${SOURCE_NAME[g.source] || words(g.source)}: ${num(g.souls)}`)].join('\n'),
            }))), legend(names.map(n => [SOURCE_NAME[n] || words(n), colorOf[n]]))),
        ];
    }
    case 'playerDamage': return elsewhere(focus, 'Damage', 'Damage by source, trading with each enemy and gun, spirit and melee are');
    case 'playerDamageTaken': return elsewhere(focus, 'Taken', 'What hurt them, by enemy ability and by troopers, camps and bosses, is');
    case 'playerHealing': return elsewhere(focus, 'Healing', 'Healing by source is');
    case 'damageMitigated': return elsewhere(focus, 'Mitigated', 'How damage was blocked is');
    case 'kills': return byHero(m, `Who ${focus} killed`, m.deaths.filter(d => d.killer === focus).map(d => d.victim), 'No kills.');
    case 'deaths': return byHero(m, `Who killed ${focus}`, m.deaths.filter(d => d.victim === focus).map(d => d.killer), 'No deaths.');
    case 'assists': return byHero(m, `Whose deaths ${focus} assisted`, m.deaths.filter(d => d.assists.includes(focus)).map(d => d.victim), 'No assists.');
    default: return ranking(m, focus, metric, title);
    }
}

// the 3-minute snapshots and the per-second series name some stats differently
const SECOND_BY_SECOND = { netWorth: 'netWorth', playerDamage: 'heroDamage', bossDamage: 'objectiveDamage', playerHealing: 'healing', denies: 'denies', kills: 'kills', deaths: 'deaths', assists: 'assists' };

/** The chart again at one point per second, from the per-second series. */
function secondBySecond(m, focus, metric, title, perMinute, snapshots) {
    const box = h('div', {}, snapshots);
    const key = SECOND_BY_SECOND[metric];
    if (!m.rich) return box;
    if (!key) return h('div', {}, snapshots, h('p', { class: 'dim' }, `${title} is only recorded every 3 minutes. Net worth, hero damage, objective damage, healing, denies, kills, deaths and assists are drawn second by second.`));
    box.style.minHeight = '440px';                   // the room the chart will take, so nothing below it moves when it arrives
    loadSlice(m, 'series').then(series => {
        if (!series || !box.isConnected) return;
        const only = heroesShown(m), several = only.length < 12;
        const lines = series.heroes.filter(x => m.teams[x] && only.includes(x)).map(x => {
            const values = series.stats[x][key], step = values.length > 2400 ? 2 : 1;
            const points = [], { toGame } = clocks(m);
            let at = 0;
            // the change over the minute before: below zero when more souls were lost by dying than came in
            for (let t = 0; t < values.length; t += step) points.push([at = Math.max(at, toGame(t)), perMinute ? (values[t] - values[Math.max(0, t - 60)]) / Math.max(1, Math.min(t, 60) / 60) : values[t]]);
            return { label: x, color: color(m, x), points, opacity: several || x === focus ? 1 : .28, width: x === focus ? 3 : several ? 2.4 : 1.2 };
        }).sort((a, b) => a.opacity - b.opacity);
        const earned = key === 'netWorth';
        box.replaceChildren(panel(`${earned && perMinute ? 'Net worth change' : title}${perMinute ? ' per minute' : ''}: ${shownName(m, focus)}, second by second`, lineChart(lines, { height: 300, zero: true }),
            h('p', { class: 'dim' }, perMinute ? 'Each point is the change over the minute before it.' : 'One point for every second of the match, from the replay itself.'),
            earned ? h('p', { class: 'dim' }, `${perMinute ? 'Below zero means more souls were lost than earned in that minute' : 'A dip is a death'}: dying costs souls. ${focus} lost ${num(m.summary[focus].goldDeathLoss || 0)} that way.`) : ''));
    });
    return box;
}

export function graphs(m, focus) {
    const metric = choice('metric', 'netWorth');
    const perMinute = choice('rate', 'total') === 'minute';
    const title = METRICS.find(x => x[0] === metric)[1];
    const only = heroesShown(m), several = only.length < 12;
    const lines = only.map(x => {
        const values = [0, ...m.series[x][metric]], times = [0, ...m.times];
        const points = perMinute
            ? times.slice(1).map((t, i) => [t, (values[i + 1] - values[i]) / Math.max(1, (t - times[i]) / 60)])
            : times.map((t, i) => [t, values[i]]);
        return { label: x, color: color(m, x), points, opacity: several || x === focus ? 1 : .28, width: x === focus ? 3.5 : several ? 2.4 : 1.4 };
    }).sort((a, b) => a.opacity - b.opacity);
    return [
        toggle('metric', METRICS, 'netWorth'),
        toggle('rate', [['total', 'Running total'], ['minute', 'Per minute']], 'total'),
        heroFilter(m, focus),
        secondBySecond(m, focus, metric, title, perMinute, panel(`${title}: ${shownName(m, focus)}`, lineChart(lines, { height: 300, zero: true }))),
        h('div', { style: 'height:16px' }),
        breakdown(m, focus, metric, title),
    ];
}

// ---- lanes ----

export function lanes(m, focus) {
    const index = m.times.reduce((best, t, i) => Math.abs(t - 540) < Math.abs(m.times[best] - 540) ? i : best, 0);
    const at = (x, key) => m.series[x][key][index] || 0;
    const ids = [...new Set(m.heroes.map(x => m.summary[x].lane))].sort((a, b) => a - b);
    const cols = [['Souls', 'netWorth'], ['Kills', 'kills'], ['Deaths', 'deaths'], ['Hero dmg', 'playerDamage'], ['Taken', 'playerDamageTaken'], ['Creeps', 'creepKills'], ['Denies', 'denies'], ['Obj dmg', 'bossDamage']];
    return [
        h('p', { class: 'dim' }, `Everything below is at ${clock(m.times[index])}.`),
        h('div', { class: 'lane-grid' }, ids.map((lane, n) => {
            const here = m.heroes.filter(x => m.summary[x].lane === lane).sort((a, b) => m.teams[a].localeCompare(m.teams[b]));
            const worth = t => here.filter(x => m.teams[x] === t).reduce((a, x) => a + at(x, 'netWorth'), 0);
            const gap = worth('team_1') - worth('team_2');
            return h('div', { style: 'margin-bottom:14px' }, panel(null,
                h('h2', {}, `Lane ${n + 1}: `, h('span', { class: gap >= 0 ? 't1' : 't2' }, `${teamName(gap >= 0 ? 'team_1' : 'team_2')} ahead by ${num(Math.abs(gap))}`)),
                table('lane' + lane, [{ label: 'Hero', value: x => x, cell: x => hero(m, x) }, ...cols.map(([label, key]) => ({ label, value: x => at(x, key), format: num, best: !['deaths', 'playerDamageTaken'].includes(key) }))],
                    here, { rowClass: x => x === focus ? 'focus' : undefined })));
        })),
    ];
}

// ---- builds ----

export function builds(m, focus) {
    const shown = choice('timeline', 'all');
    const scope = choice('scope', 'all');
    const tile = i => tip(h('div', { class: i.sold ? 'tile sold' : 'tile', 'data-note': `Bought at ${clock(i.t)}${i.sold ? `, sold at ${clock(i.sold)}` : ''}` }, icon(i.name), clock(i.t)), `${i.name}${i.sold ? ', sold ' + clock(i.sold) : ''}`);
    const picker = h('div', { class: 'picker', role: 'radiogroup', 'aria-label': 'Whose timeline' }, m.heroes.map(x => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(x === focus), title: x, onclick: () => { state.focus = x; draw(); },
    }, face(m, x))));
    const buys = x => m.builds[x].filter(i => i.kind === 'item');
    const line = (i, verb, cls) => ({ t: i.t, name: i.name, text: `${verb}: ${i.name}`, cls });
    const entries = {
        items: buys(focus).map(i => line(i, 'Bought')),
        abilities: (() => {
            const points = {};
            return m.builds[focus].filter(i => i.kind !== 'item').sort((a, b) => a.t - b.t)
                .map(i => ({ ...line(i, 'Ability', 'dim'), up: Math.min(3, points[i.name] = (points[i.name] ?? -1) + 1) }));
        })(),
        fights: [
            ...m.deaths.filter(d => d.killer === focus).map(d => ({ t: d.t, who: d.victim, text: `Killed ${d.victim}`, cls: 'good' })),
            ...m.deaths.filter(d => d.victim === focus).map(d => ({ t: d.t, who: d.killer, text: `Died to ${d.killer}`, cls: 'bad' })),
        ],
    };
    const events = (shown === 'all' ? Object.values(entries).flat() : entries[shown]).sort((a, b) => a.t - b.t);
    return [picker,
        h('div', { class: 'shop' },
            panel(`${focus}\u2019s timeline`,
                toggle('timeline', [['all', 'Everything'], ['items', 'Items'], ['abilities', 'Ability upgrades'], ['fights', 'Kills and deaths']], 'all'),
                h('div', { class: 'list shop-scroll' }, events.map(e => h('div', e.up === undefined ? { class: 'row' } : { class: 'row', 'data-up': e.up }, h('time', {}, clock(e.t)), e.name ? icon(e.name) : face(m, e.who), h('span', { class: e.cls }, e.text))))),
            panel('Items, in buying order',
                toggle('scope', [['one', `Only ${focus}`], ['all', 'All 12 side by side']], 'all'),
                h('p', { class: 'dim' }, 'Faded items were sold or traded up into something bigger.'),
                h('div', { class: 'list shop-scroll' }, (scope === 'one' ? [focus] : [focus, ...m.heroes.filter(x => x !== focus)])
                    .map(x => h('div', {}, h('h3', {}, hero(m, x)), h('div', { class: 'build' }, buys(x).map(tile)))))))];
}
