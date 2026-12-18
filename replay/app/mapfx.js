// What comes and goes on the story map: Soul Urn, Rift, bridge buffs, mid boss, Rejuvenator and soul bags on the ground.
import { state, h, s, hero, tip, num, teamName } from './core.js';

const BUFF_COLOR = { gun: '#e29400', casting: '#a66bff', survival: '#4fc76a', movement: '#33c3e6' };
const BUFF_NAME = { gun: 'weapon', casting: 'spirit', survival: 'survival', movement: 'movement' };

const urnShape = (x, y, r, title) => tip(s('g', { class: 'fx-urn' },
    s('circle', { cx: x, cy: y, r: r * 1.5, fill: '#17120c', stroke: '#7fe3c4', 'stroke-width': r * .25 }),
    s('path', { d: `M${x - r * .7} ${y - r * .5}h${r * 1.4}l${-r * .2} ${r * 1.1}q${-r * .5} ${r * .55} ${-r} 0z M${x - r * .45} ${y - r}h${r * .9}v${r * .35}h${-r * .9}z`, fill: '#7fe3c4' })), title);

const bagShape = (x, y, souls) => tip(s('g', { class: 'fx-bag' },
    s('path', { d: `M${x - 13} ${y + 16}q-7 -20 7 -28l-4 -9h20l-4 9q14 8 7 28z`, fill: '#5ef2b4', stroke: '#0b3d2a', 'stroke-width': 2.5 }),
    s('text', { x, y: y + 38, 'text-anchor': 'middle', style: 'fill:#f7eed7;font-size:21px;font-weight:700;paint-order:stroke;stroke:#17120c;stroke-width:4px' }, num(souls))),
`Soul bag on the ground: ${num(souls)}`);

/** place(hero, t) gives the hero's spot on the map. Returns update(t) and the announcements for the caption. */
export function mapFx(m, svg, X, Y, place) {
    const layer = s('g', {});
    svg.append(layer);
    const ev = m.mapEvents;
    const spots = state.assets.map || { urn: [], midboss: [], rift: [] };
    const within = (t, x) => t >= x.from && t < x.to;
    const news = [];

    // bags lie where their owner fell until somebody picks them up
    const bags = m.events.filter(e => e.type === 'bag').map(e => {
        const death = m.deaths.filter(d => d.victim === e.from && d.t <= e.t).at(-1);
        return death && { from: death.t, to: e.t, pos: death.pos, souls: e.souls };
    }).filter(Boolean);

    // a fumble picked straight back up is one carry
    const carries = [];
    for (const c of ev?.carry || []) {
        const last = carries.at(-1);
        if (last && last.hero === c.hero && c.from - last.to <= 3) last.to = c.to;
        else carries.push({ ...c });
    }
    const carried = carries.map(c => {
        const end = place(c.hero, c.to);
        const delivered = spots.urn.some(p => Math.hypot(X(p[0]) - end.x, Y(p[1]) - end.y) < 60);
        news.push({ t: c.from, nodes: [hero(m, c.hero), ' picked up the Soul Urn'] });
        news.push({ t: c.to, nodes: [hero(m, c.hero), delivered ? ' delivered the Soul Urn' : ' dropped the Soul Urn'] });
        return c;
    });
    // a dropped urn lying there is not a new one
    for (const u of ev?.urn || []) if (!carries.some(c => Math.abs(c.to - u.from) <= 6)) news.push({ t: u.from, nodes: ['A Soul Urn has appeared'] });
    for (const r of ev?.rifts || []) {
        news.push({ t: r.from, nodes: [`A Rift opens in ${r.open - r.from} seconds`] });
        news.push({ t: r.open, nodes: ['The Rift is open'] });
        if (r.winner) news.push({ t: r.to, nodes: [h('b', { class: r.winner === 'team_1' ? 't1' : 't2' }, teamName(r.winner)), ' took the Rift'] });
    }
    for (const b of ev?.buffs || []) news.push({ t: b.from, nodes: [hero(m, b.hero), ` took the ${BUFF_NAME[b.kind] || b.kind} bridge buff`] });
    for (const k of m.midBoss || []) news.push({ t: k.t, nodes: [h('b', { class: k.team === 'team_1' ? 't1' : 't2' }, teamName(k.team)), ' brought down the Mid Boss'] });

    // each effect is created once and then only moved, so its CSS animation can actually run
    const shown = new Map();
    let used;
    const put = (key, make) => {
        let node = shown.get(key);
        if (!node) {
            node = make();
            shown.set(key, node);
            layer.append(node);
        }
        used.add(key);
        return node;
    };
    const follow = (node, p) => node.setAttribute('transform', `translate(${p.x},${p.y})`);
    const outline = 'font-weight:700;paint-order:stroke;stroke:#17120c;stroke-width:5px';

    function update(t) {
        used = new Set();
        bags.forEach((b, i) => { if (t >= b.from && t < b.to) put('bag' + i, () => bagShape(X(b.pos[0]), Y(b.pos[1]), b.souls)); });

        const boss = spots.midboss[0] || [0, 0];
        const bossUp = !ev || ev.midboss.some(x => within(t, x));
        put('boss', () => tip(s('image', { href: 'img/map_midboss.webp', x: X(boss[0]) - 26, y: Y(boss[1]) - 26, width: 52, height: 52 }), 'Mid Boss'))
            .setAttribute('opacity', bossUp ? 1 : .16);
        (ev?.rejuv || []).forEach((r, i) => {
            if (!within(t, r)) return;
            const x = X(r.pos[0]) + (i % 3 - 1) * 34, y = Y(r.pos[1]) + 48;
            put('rejuv' + i, () => tip(s('path', { class: 'fx-pulse', d: `M${x} ${y - 17}l13 17l-13 17l-13 -17z`, fill: '#ffe36b', stroke: '#6b4a00', 'stroke-width': 2 }), 'Rejuvenator crystal'));
        });

        (ev?.rifts || []).forEach((r, i) => {
            const x = X(r.pos[0]), y = Y(r.pos[1]), origin = `transform-origin:${x}px ${y}px`;
            if (t >= r.from && t < r.open) {
                const node = put('soon' + i, () => s('g', {},
                    s('circle', { class: 'fx-pulse', cx: x, cy: y, r: 46, fill: '#7b3fd033', stroke: '#c58bff', 'stroke-width': 7, 'stroke-dasharray': '12 8' }),
                    s('text', { x, y: y - 58, 'text-anchor': 'middle', style: `fill:#e6ccff;font-size:34px;${outline}` })));
                node.lastChild.textContent = `${Math.ceil(r.open - t)}s`;
            } else if (t >= r.open && t < r.to) {
                put('open' + i, () => s('g', {},
                    s('circle', { class: 'fx-spin', cx: x, cy: y, r: 52, fill: '#7b3fd066', stroke: '#c58bff', 'stroke-width': 8, 'stroke-dasharray': '44 18', style: origin }),
                    s('image', { href: 'img/map_rift.svg', x: x - 30, y: y - 30, width: 60, height: 60 })));
            } else if (r.winner && t >= r.to && t < r.to + 12) {
                put('won' + i, () => s('circle', { class: 'fx-burst', cx: x, cy: y, r: 64, fill: 'none', stroke: r.winner === 'team_1' ? 'var(--t1-fill)' : 'var(--t2-fill)', 'stroke-width': 9, style: origin }));
            }
        });

        (ev?.urn || []).forEach((u, i) => { if (within(t, u)) put('urn' + i, () => urnShape(X(u.pos[0]), Y(u.pos[1]), 21, 'Soul Urn')); });
        carried.forEach((c, i) => {
            if (!within(t, c)) return;
            const p = place(c.hero, t);
            // the outer group moves, the inner one pulses
            follow(put('carry' + i, () => s('g', {}, urnShape(0, 0, 17, `${c.hero} is carrying the Soul Urn`))), { x: p.x, y: p.y - 58 });
        });
        const slot = {};
        (ev?.buffs || []).forEach((b, i) => {
            if (!within(t, b)) return;
            const p = place(b.hero, t);
            if (!p.alive) return;
            const n = slot[b.hero] = (slot[b.hero] ?? -1) + 1;
            follow(put('buff' + i, () => s('g', {}, tip(s('circle', { class: 'fx-pulse', r: 10, fill: BUFF_COLOR[b.kind] || '#fff', stroke: '#17120c', 'stroke-width': 2.5 }),
                `${b.hero}: ${BUFF_NAME[b.kind] || b.kind} bridge buff`))), { x: p.x - 28 + n * 21, y: p.y + 42 });
        });

        for (const [key, node] of shown) {
            if (used.has(key)) continue;
            node.remove();
            shown.delete(key);
        }
    }
    return { update, news };
}
