// Small shared helpers: DOM building, formatting, tables, bars and SVG charts. No libraries.
export const $ = id => document.getElementById(id);

export const state = { match: null, focus: '', view: 'front', render: null, timer: 0, ui: {}, assets: { heroes: {}, icons: {}, kinds: {} } };
export const draw = () => state.render();
/** switch to another tab of the open match. The address gets the new #tab (so Back works) without the browser's popstate, which would reload the whole match */
export function showView(view) {
    state.view = view;
    history.pushState(null, '', `${location.pathname}${location.search}#${view}`);
    draw();
}
export const KINDS = [['gun', 'Gun', 'var(--gun)'], ['spirit', 'Spirit', 'var(--spirit)'], ['melee', 'Melee', 'var(--melee)']];

export const store = {
    get: key => { try { return localStorage.getItem('soul.' + key); } catch { return null; } },
    set: (key, value) => { try { localStorage.setItem('soul.' + key, value); } catch { /* private window */ } },
};

function build(el, attrs, children) {
    for (const [key, value] of Object.entries(attrs)) {
        if (value === undefined || value === false) continue;
        if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
        else el.setAttribute(key, value);
    }
    // append() only ever creates text nodes from strings, so player names cannot inject markup
    el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false).map(c => c instanceof Node ? c : String(c)));
    return el;
}
export const h = (tag, attrs = {}, ...children) => build(document.createElement(tag), attrs, children);
export const s = (tag, attrs = {}, ...children) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), attrs, children);

export const num = n => Math.round(n).toLocaleString('en-US');
export const short = n => Math.abs(n) >= 1000 ? (n / 1000).toFixed(Math.abs(n) >= 10000 ? 0 : 1) + 'k' : String(Math.round(n));
export const signed = n => (n > 0 ? '+' : '') + num(n);
export const pct = n => Math.round(n * 100) + '%';
export const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
/** A length of time, written so it cannot be taken for a moment in the match (and so is not made clickable). */
export const span = t => `${Math.floor(t / 60)}m ${String(Math.floor(t % 60)).padStart(2, '0')}s`;
export const total = obj => Object.values(obj).reduce((a, b) => a + b, 0);

export const side = (m, hero) => m.teams[hero] === 'team_1' ? 't1' : m.teams[hero] === 'team_2' ? 't2' : 'dim';
export const color = (m, hero) => side(m, hero) === 'dim' ? 'var(--dim)' : `var(--${side(m, hero)}-fill)`;
export const teamName = team => team === 'team_1' ? 'Hidden King' : 'Archmother';
export const nice = label => String(label).replace(/^(Citadel )?Graph (CrowdControl|Mitigation) /i, '').replace(/^UnknownAbility$/, 'Unknown source').replace(/([a-z])([A-Z])/g, '$1 $2');
const art = name => state.assets.heroes[name] || {};
const UNIT_ICON = { Trooper: 'trooper', 'Neutral camp': 'neutral', Guardian: 'guardian', Walker: 'walker', 'Base Guardian': 'base', Patron: 'patron', 'Mid Boss': 'midboss', "Sinner's Sacrifice": 'sinner' };
export const tint = (m, name) => `--hero:${art(name).color || 'var(--ink-2)'};--edge:var(--${side(m, name)}${side(m, name) === 'dim' ? '' : '-bright'})`;
export const face = (m, name) => art(name).face
    ? h('img', { class: 'face', src: art(name).face, alt: '', style: tint(m, name), loading: 'lazy' })
    : h('img', { class: 'face unit-icon', src: `img/unit_${UNIT_ICON[name] || 'other'}.svg`, alt: '' });
// shop items take their in-game category colour; the few without art show their initials
export function icon(label) {
    const cls = `icon ${state.assets.kinds?.[label] || ''}${state.assets.painted?.includes(label) ? ' painted' : ''}`;
    if (label === 'Gun' || label === 'Melee' || label === 'Spirit') return h('img', { class: `${cls} ${label.toLowerCase()}`, src: `img/unit_${label.toLowerCase()}.svg`, alt: '' });
    // data-gd marks the icon as something with a hover card (see cards.js)
    return state.assets.icons[label]
        ? h('img', { class: cls, src: state.assets.icons[label], alt: '', loading: 'lazy', 'data-gd': label })
        : h('span', { class: `${cls} letters`, 'aria-hidden': 'true', 'data-gd': label }, nice(label).split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase());
}
export const hero = (m, name) => h('span', { class: `who ${side(m, name)}` }, face(m, name), name);
export const heroArt = art;
export const named = (label, picture) => h('span', { class: 'lbl' }, picture, nice(label));

/** parts: [[label, value, cssColor]] */
export function donut(parts, centre) {
    const whole = parts.reduce((n, p) => n + p[1], 0) || 1;
    let from = 0;
    const R = 62, C = 2 * Math.PI * R;
    const ring = parts.map(([label, value, c]) => {
        const length = value / whole * C;
        const arc = tip(s('circle', { cx: 80, cy: 80, r: R, fill: 'none', stroke: c, 'stroke-width': 26, 'stroke-dasharray': `${length} ${C - length}`, 'stroke-dashoffset': -from, transform: 'rotate(-90 80 80)' }), `${label}: ${num(value)}`);
        from += length;
        return arc;
    });
    return h('div', { class: 'donut' },
        s('svg', { viewBox: '0 0 160 160', role: 'img', 'aria-label': parts.map(p => `${p[0]} ${Math.round(p[1] / whole * 100)}%`).join(', ') },
            ring, s('text', { x: 80, y: 87, 'text-anchor': 'middle', style: 'fill:var(--text);font:700 24px var(--head)' }, centre)),
        h('div', { class: 'list' }, parts.map(([label, value, c]) => h('div', { class: 'row' },
            h('span', { class: 'legend', style: 'margin:0' }, h('span', {}, h('i', { style: `background:${c}` }), label)), h('b', {}, `${Math.round(value / whole * 100)}%`), h('span', { class: 'dim' }, short(value))))));
}
export const panel = (title, ...body) => h('section', { class: 'panel' }, title && h('h2', {}, title), ...body);

export function tip(el, text) {
    const box = () => $('tip');
    el.addEventListener('pointermove', e => {
        const t = box();
        t.textContent = typeof text === 'function' ? text(e) : text;
        t.hidden = false;
        t.style.left = Math.min(e.clientX + 14, innerWidth - t.offsetWidth - 8) + 'px';
        t.style.top = Math.min(e.clientY + 14, innerHeight - t.offsetHeight - 8) + 'px';
    });
    el.addEventListener('pointerleave', () => { box().hidden = true; });
    return el;
}

/** columns: [{label, value(row), format?, cell?(row), best?}] — click a header to sort. */
export function table(id, columns, rows, { rowClass } = {}) {
    const sort = state.ui[id] ||= { column: null, desc: true };
    const sorted = [...rows];
    if (sort.column !== null && columns[sort.column]) {
        const value = columns[sort.column].value;
        sorted.sort((a, b) => (typeof value(a) === 'string' ? value(a).localeCompare(value(b)) : value(a) - value(b)) * (sort.desc ? -1 : 1));
    }
    const best = columns.map(c => c.best ? Math.max(...rows.map(c.value)) : null);
    return h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, columns.map((c, i) => h('th', {}, h('button', {
            type: 'button', 'data-sorted': sort.column === i,
            // high to low, low to high, then back to the normal order
            onclick: () => {
                if (sort.column !== i) { sort.column = i; sort.desc = true; } else if (sort.desc) sort.desc = false; else sort.column = null;
                draw();
            },
        }, c.label + (sort.column === i ? (sort.desc ? ' ↓' : ' ↑') : '')))))),
        h('tbody', {}, sorted.map(row => h('tr', { class: rowClass?.(row) }, columns.map((c, i) => h('td', {
            class: c.best && best[i] > 0 && c.value(row) === best[i] ? 'best' : undefined,
        }, c.cell ? c.cell(row) : c.format ? c.format(c.value(row)) : c.value(row))))))));
}

/** items: [{label, parts: [[value, cssColor]], text, title?}] */
export function bars(items, max) {
    const top = max || Math.max(1, ...items.map(i => i.parts.reduce((a, p) => a + p[0], 0)));
    return h('div', { class: 'bars' }, items.map(item => {
        const track = h('span', { class: 'track' }, item.parts.map(([v, c]) => h('i', { style: `width:${v / top * 100}%;background:${c}` })));
        if (item.title) tip(track, item.title);
        return [h('span', {}, item.label), track, h('span', {}, item.text)];
    }));
}

export const legend = entries => h('div', { class: 'legend' }, entries.map(([label, c]) => h('span', {}, h('i', { style: `background:${c}` }), label)));

export function toggle(key, options, fallback) {
    const current = state.ui[key] ?? fallback;
    return h('div', { class: 'toolbar', role: 'group' }, options.map(([value, label]) =>
        h('button', { type: 'button', 'aria-pressed': String(current === value), onclick: () => { state.ui[key] = value; draw(); } }, label)));
}
export const choice = (key, fallback) => state.ui[key] ?? fallback;

/** The replay's own clock runs ahead of the game clock (pauses add to it). Deaths carry both, so they are the anchors. */
export function clocks(m) {
    const anchors = m.deaths.filter(d => d.tick).map(d => [d.t, d.tick / 64 - d.t]).sort((a, b) => a[0] - b[0]);
    const gap = (value, position) => { let offset = anchors[0]?.[1] ?? 0; for (const anchor of anchors) { if (position(anchor) > value) break; offset = anchor[1]; } return offset; };
    return { toReplay: g => g + gap(g, a => a[0]), toGame: r => r - gap(r, a => a[0] + a[1]) };
}

/** How a hero blocked damage, as the game lists it: by kind (spirit resist, bullet resist...) and by ability, which do not overlap and
 *  together are the game's "Mitigated". `list` counts every attacker, `players` the part of each that was against heroes. Matches
 *  read before the other attackers were kept only have the players part. */
export function mitigation(m, name) {
    const players = {};
    for (const entry of m.damageSources[name]) {
        if (entry.type === 'MitigatedBySource') players[entry.source] = (players[entry.source] || 0) + total(entry.targets);
    }
    const complete = !!m.blocked?.[name];
    const list = Object.fromEntries(Object.entries(complete ? m.blocked[name] : players).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]));
    return { list, players, complete, sum: total(list) };
}

const slices = new Map();
/** One of a match's small per-tab files (series, damage, combat), cut from its full extract. Resolves to null when it is not there (yet). */
export function loadSlice(m, name) {
    const key = `${m.id}:${name}`;
    if (!slices.has(key)) slices.set(key, fetch(`/api/match/${m.id}/${name}`).then(r => r.ok ? r.json() : null).catch(() => null).then(v => { if (v === null) slices.delete(key); return v; }));
    return slices.get(key);
}

/** series: [{label, color, points: [[x, y]], width?, opacity?}], marks: [{x, label}] */
export function lineChart(series, { height = 260, marks = [], zero = false, format = short, lead = false } = {}) {
    // a narrower drawing on a phone, so the labels are not shrunk to specks
    const W = matchMedia('(max-width: 600px)').matches ? 420 : 900, H = height, L = 46, B = 20;
    const xs = series.flatMap(l => l.points.map(p => p[0])), ys = series.flatMap(l => l.points.map(p => p[1]));
    const x0 = 0, x1 = Math.max(1, ...xs);
    const y0 = Math.min(0, ...ys), y1 = Math.max(zero ? 1 : 0.001, ...ys);
    const X = v => L + (v - x0) / (x1 - x0) * (W - L), Y = v => (H - B) - (v - y0) / (y1 - y0 || 1) * (H - B - 8);
    const ticks = [y0, y0 + (y1 - y0) / 2, y1, ...(y0 < 0 ? [0] : [])];
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': series.map(l => l.label).join(', ') },
        ticks.map(v => [s('line', { class: 'axis', x1: L, x2: W, y1: Y(v), y2: Y(v) }), s('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, format(v))]),
        Array.from({ length: Math.floor(x1 / 300) + 1 }, (_, i) => s('text', { x: X(i * 300), y: H - 4, 'text-anchor': 'middle' }, clock(i * 300))),
        // the lead chart is filled with the colour of whoever is ahead
        lead && ['t1', 't2'].map(team => s('polygon', {
            fill: `var(--${team}-fill)`, opacity: .5,
            points: [`${X(series[0].points[0][0])},${Y(0)}`,
                ...series[0].points.map(p => `${X(p[0]).toFixed(1)},${Y(team === 't1' ? Math.max(0, p[1]) : Math.min(0, p[1])).toFixed(1)}`),
                `${X(series[0].points.at(-1)[0])},${Y(0)}`].join(' '),
        })),
        series.map(l => s('polyline', {
            fill: 'none', pathLength: 1, stroke: l.color, 'stroke-width': l.width || 1.6, opacity: l.opacity ?? 1,
            points: l.points.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' '),
        })),
        marks.map(mark => tip(s('circle', { cx: X(mark.x), cy: Y(mark.y), r: 5, fill: 'var(--bg)', stroke: mark.color || 'var(--text)', 'stroke-width': 2 }), mark.label)));
    const cursor = s('line', { class: 'axis', y1: 0, y2: H - B, x1: -10, x2: -10, stroke: 'var(--dim)' });
    svg.append(cursor);
    tip(svg, e => {
        const box = svg.getBoundingClientRect();
        const t = Math.max(0, Math.min(x1, (e.clientX - box.left) / box.width * W - L) / (W - L) * (x1 - x0));
        cursor.setAttribute('x1', X(t));
        cursor.setAttribute('x2', X(t));
        const shown = series.filter(l => (l.opacity ?? 1) > 0.5);
        return [clock(t), ...shown.map(l => {
            const near = l.points.reduce((a, b) => Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a, l.points[0]);
            return `${l.label}: ${format(near[1])}`;
        })].join('\n');
    });
    return svg;
}
