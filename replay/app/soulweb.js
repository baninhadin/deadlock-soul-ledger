// The soul web: who fed whom, drawn as ribbons between the heroes. Used by the Money trail tab.
import { s, h, hero, color, num, tip, heroArt, panel, choice, state, short, signed, face, side, clock, teamName } from './core.js';

export function soulWeb(m, focus, shown) {
    const order = [...m.heroes].sort((a, b) => m.teams[a].localeCompare(m.teams[b]) || a.localeCompare(b));
    const flow = new Map();
    for (const e of shown) {
        if (e.from === e.to || !order.includes(e.from) || !order.includes(e.to)) continue;
        const key = `${e.from}|${e.to}`;
        flow.set(key, (flow.get(key) || 0) + e.souls);
    }
    const peak = Math.max(1, ...flow.values());
    const C = 400, R = 320;
    // first team on the left half, second on the right, with a gap at top and bottom
    const spot = Object.fromEntries(order.map((x, i) => {
        const left = m.teams[x] === m.teams[order[0]];
        const index = order.filter((y, j) => j < i && m.teams[y] === m.teams[x]).length;
        const step = 140 / 5;
        const angle = (left ? 250 - index * step : -70 + index * step) * Math.PI / 180;
        return [x, [C + R * Math.cos(angle), C + R * Math.sin(angle)]];
    }));

    const ribbons = [...flow].map(([key, souls]) => {
        const [from, to] = key.split('|');
        const [a, b] = [spot[from], spot[to]];
        const bend = [(a[0] + b[0]) / 2 * .35 + C * .65, (a[1] + b[1]) / 2 * .35 + C * .65];
        const path = s('path', { d: `M${a} Q${bend} ${b}`, fill: 'none', stroke: color(m, to), 'stroke-width': 2 + souls / peak * 22, 'stroke-linecap': 'round', class: 'ribbon' });
        return { from, to, souls, path: tip(path, `${to} took ${num(souls)} from ${from}`) };
    }).sort((a, b) => a.souls - b.souls);

    const detail = h('div', { class: 'web-detail' });
    const nodes = {};
    const light = who => {
        for (const r of ribbons) {
            const on = r.from === who || r.to === who;
            r.path.classList.toggle('on', on);
            r.path.classList.toggle('gain', on && r.to === who);
        }
        for (const x of order) nodes[x].setAttribute('opacity', x === who || ribbons.some(r => (r.from === who && r.to === x) || (r.to === who && r.from === x)) ? 1 : .35);
        const list = (title, key, other, cls) => {
            const mine = ribbons.filter(r => r[key] === who).sort((a, b) => b.souls - a.souls);
            const sum = rows => num(rows.reduce((n, r) => n + r.souls, 0));
            return h('div', {}, h('h3', {}, `${title}: `, h('b', { class: cls }, sum(mine)), mine.some(r => m.teams[r[other]] === m.teams[who]) ? ` (${sum(mine.filter(r => m.teams[r[other]] !== m.teams[who]))})` : ''),
                h('div', { class: 'list' }, mine.slice(0, 6).map(r => h('div', { class: 'row' }, hero(m, r[other]), h('b', { class: 'push' }, num(r.souls))))));
        };
        detail.replaceChildren(h('h2', {}, hero(m, who)), list('Took', 'to', 'from', 'good'), list('Gave', 'from', 'to', 'bad'));
    };

    const web = s('svg', { viewBox: '0 0 800 800', class: 'web', role: 'img', 'aria-label': 'Souls passed between heroes' },
        ribbons.map(r => r.path),
        order.map(x => {
            const [cx, cy] = spot[x];
            const g = s('g', { class: 'node', tabindex: 0, 'aria-label': x },
                s('circle', { cx, cy, r: 40, fill: color(m, x) }),
                heroArt(x).face && s('image', { href: heroArt(x).face, x: cx - 35, y: cy - 35, width: 70, height: 70, style: 'clip-path:circle(50%)' }),
                s('text', { x: cx, y: cy + 58, 'text-anchor': 'middle', class: 'node-name' }, x));
            g.addEventListener('pointerenter', () => light(x));
            g.addEventListener('focus', () => light(x));
            nodes[x] = g;
            return g;
        }),
        s('text', { x: 40, y: 40, class: 'node-name', style: `fill:var(--t1)` }, teamName(m.teams[order[0]])),
        s('text', { x: 760, y: 40, 'text-anchor': 'end', class: 'node-name', style: `fill:var(--t2)` }, teamName(m.teams[order.at(-1)])));
    web.addEventListener('pointerleave', () => light(focus));
    light(focus);
    return panel('Soul web', h('p', { class: 'dim' }, 'Each line is souls changing hands, coloured by who took them. Dashes flow towards the taker. A figure in brackets is enemies only. Point at a portrait.'),
        h('div', { class: 'web-layout' }, web, detail));
}
