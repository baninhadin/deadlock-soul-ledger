// Obituaries: one death at a time, what hit, what held you down, and where.
import { state, draw, h, s, panel, bars, legend, tip, num, clock, hero, face, icon, color, side, store, KINDS } from './core.js';
import { mapBase, marker, structures } from './views-b.js';

const kindColor = Object.fromEntries(KINDS.map(([key, , c]) => [key, c]));
const DEBUFF_ORDER = ['stunned', 'rooted', 'silenced', 'disarmed', 'slowed'];
const DEBUFF_COLOR = { stunned: '#a40f17', rooted: '#8a5a12', silenced: '#5f3a8f', disarmed: '#17457d', slowed: '#4f7d8a' };
const attacker = (m, name) => m.heroes.includes(name) ? hero(m, name) : h('span', { class: 'who unit' }, face(m, name), name);

// Fixed height whatever the window or the number of debuffs: 30 time slots of stacked damage, then one thin row per debuff.
const SLOTS = 30;
const niceTop = value => {
    const step = 10 ** Math.floor(Math.log10(Math.max(1, value)));
    return [1, 2, 2.5, 5, 10].map(k => k * step).find(v => v >= value);
};

function chart(m, d, window) {
    const size = window / SLOTS;
    const slots = Array.from({ length: SLOTS }, () => []);
    for (const hit of d.timeline.filter(x => x[0] >= -window)) slots[Math.min(SLOTS - 1, Math.floor((hit[0] + window) / size))].push(hit);
    const top = niceTop(Math.max(100, ...slots.map(list => list.reduce((n, x) => n + x[1], 0))));
    const held = d.debuffs.filter(x => x.to > -window);
    const kinds = DEBUFF_ORDER.filter(k => held.some(x => x.kind === k));
    const span = x => {
        const from = Math.max(x.from, -window);
        return `left:${(from + window) / window * 100}%;width:${Math.max(.6, (x.to - from) / window * 100)}%`;
    };

    const columns = slots.map((list, i) => {
        const lethal = list.find(x => x[5]);
        const stack = KINDS.map(([kind, , c]) => {
            const damage = list.filter(x => x[3] === kind).reduce((n, x) => n + x[1], 0);
            return damage ? h('i', { style: `height:${damage / top * 100}%;background:${c}` }) : null;
        });
        const column = h('span', { class: lethal ? 'slot lethal' : 'slot' }, stack);
        if (!list.length) return column;
        const from = -window + i * size;
        return tip(column, [`${from.toFixed(1)}s to ${(from + size).toFixed(1)}s: ${num(list.reduce((n, x) => n + x[1], 0))}`,
            ...list.slice(-12).map(x => `${x[2]}: ${num(x[1])} (${x[4]})${x[5] ? '  LETHAL' : ''}`)].join('\n'));
    });

    const final = d.timeline.at(-1);
    return h('div', { class: 'dmg' },
        h('div', { class: 'dmg-final' }, final ? [h('b', {}, 'LETHAL'), ` ${final[2]}, ${num(final[1])} (${final[4]})`] : ''),
        h('div', { class: 'dmg-axis' }, [1, .5, 0].map(k => h('span', {}, num(top * k)))),
        h('div', { class: 'dmg-plot', role: 'img', 'aria-label': `Damage over the last ${window} seconds` },
            held.map(x => h('em', { style: `${span(x)};background:${DEBUFF_COLOR[x.kind]}` })),
            columns),
        kinds.map(kind => [
            h('span', { class: 'dmg-name', style: `color:${DEBUFF_COLOR[kind]}` }, kind),
            h('div', { class: 'dmg-row' }, held.filter(x => x.kind === kind).map(x =>
                tip(h('i', { style: `${span(x)};background:${DEBUFF_COLOR[kind]}` }), `${kind} by ${x.by} (${x.source})\n${x.from}s to ${x.to}s, ${(x.to - x.from).toFixed(1)}s`))),
        ]),
        h('div', { class: 'dmg-time' }, [0, 1, 2, 3].map(i => h('span', {}, i === 3 ? 'death' : `-${window - i * window / 3}s`))));
}

function sceneMap(m, d, focus) {
    const { svg, X, Y } = mapBase(m);
    const cx = X(d.pos[0]), cy = Y(d.pos[1]);
    const metre = Math.abs(X(39.37) - X(0));
    const half = 40 * metre, unit = half / 100;
    svg.setAttribute('viewBox', `${cx - half} ${cy - half} ${half * 2} ${half * 2}`);
    structures(m, svg, X, Y, unit * 6).update(d.t);
    svg.append(s('circle', { cx, cy, r: 30 * metre, fill: 'none', stroke: 'var(--bad)', 'stroke-dasharray': unit * 3, 'stroke-width': unit * .7 }));
    for (const n of d.near) {
        const token = marker(m, n.hero, 0, 0, '', `${n.hero}, ${n.metres} m away`, unit * 7);
        token.setAttribute('transform', `translate(${X(n.pos[0])},${Y(n.pos[1])})`);
        svg.append(token);
    }
    svg.append(s('text', { x: cx, y: cy + unit * 6, 'text-anchor': 'middle', style: `fill:var(--bad);font-size:${unit * 20}px;font-weight:900;paint-order:stroke;stroke:#f7eed7;stroke-width:${unit * 2}px` }, '×'));
    return svg;
}

export function deaths(m, focus) {
    const list = m.deaths.filter(d => d.victim === focus);
    if (!list.length) {
        // pick someone who did die, right here
        const died = m.heroes.filter(x => m.deaths.some(d => d.victim === x));
        return panel(null, h('p', {}, `${focus} never died.`), died.length ? [h('p', { class: 'dim' }, 'Pick a hero who did:'),
            h('div', { class: 'picker', role: 'radiogroup', 'aria-label': 'A hero who died' }, died.map(x => h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', title: `${x}, ${m.players[x] || ''}`, onclick: () => { state.focus = x; store.set('player', m.players[x]); draw(); } }, face(m, x))))] : h('p', { class: 'dim' }, 'Nobody died in this match.'));
    }
    const index = Math.min(state.ui['death-' + m.id + focus] || 0, list.length - 1);
    const d = list[index];
    const window = state.ui.window || 15;
    const allies = d.near.filter(n => n.ally), enemies = d.near.filter(n => !n.ally);
    const hits = d.timeline.filter(x => x[0] >= -window);
    const taken = hits.reduce((n, x) => n + x[1], 0);

    const grouped = new Map();
    for (const [, amount, by, kind, source, lethal] of hits) {
        const key = `${by}|${source}`;
        const g = grouped.get(key) || { by, source, kind, damage: 0, hits: 0, lethal: false };
        g.damage += amount;
        g.hits += 1;
        g.lethal ||= !!lethal;
        grouped.set(key, g);
    }
    const rows = [...grouped.values()].sort((a, b) => b.damage - a.damage);

    const verdict = !allies.length ? (enemies.length > 1 ? `Alone against ${enemies.length}` : 'Alone')
        : enemies.length > allies.length + 1 ? `Outnumbered ${allies.length + 1} against ${enemies.length}` : `${allies.length + 1} against ${enemies.length}`;
    const stat = (value, caption, cls) => h('div', { class: 'panel stat' }, h('b', { class: cls }, value), h('span', {}, caption));

    return [h('div', { class: 'split' },
        h('div', { class: 'list' }, list.map((x, i) => h('button', {
            type: 'button', class: 'row', 'aria-pressed': String(i === index), onclick: () => { state.ui['death-' + m.id + focus] = i; draw(); },
        }, h('time', {}, clock(x.t)), attacker(m, x.killer), h('span', { class: 'dim' }, x.near.some(n => n.ally) ? '' : 'alone')))),
        h('div', {},
            h('p', { class: 'dim' }, `Died at ${clock(d.t)}. Click the time to watch it.`),
            h('div', { class: 'grid cols4' },
                stat(verdict, 'within 30 m at the moment of death', allies.length ? undefined : 'bad'),
                stat(num(d.souls), ['souls to ', attacker(m, d.killer), d.assists.length ? ', helped by ' : '', d.assists.map((a, i) => [i ? ', ' : '', attacker(m, a)])]),
                stat(d.respawn + 's', 'until respawn')),
            panel(null,
                h('div', { class: 'panel-head' },
                    h('h2', {}, `${num(taken)} damage in the last`),
                    h('select', { 'aria-label': 'How far back to look', onchange: e => { state.ui.window = Number(e.target.value); draw(); } },
                        [15, 30, 60].map(v => h('option', { value: v, selected: v === window ? '' : undefined }, `${v} seconds`)))),
                chart(m, d, window),
                legend(KINDS.map(([, label, c]) => [label, c]))),
            h('div', { class: 'grid cols2', style: 'margin-top:20px' },
                panel(`What hit ${focus}`, rows.length ? bars(rows.slice(0, 14).map(r => ({
                    label: h('span', { class: 'lbl' }, face(m, r.by), icon(r.source), m.heroes.includes(r.by) ? r.source : `${r.by}: ${r.source}`, r.lethal && h('b', { class: 'lethal-tag' }, 'LETHAL')),
                    parts: [[r.damage, kindColor[r.kind]]], text: `${num(r.damage)} (${r.hits})`,
                }))) : h('p', { class: 'dim' }, 'No damage recorded.')),
                panel('Where, and who was there', h('div', { class: 'mapwrap' }, sceneMap(m, d, focus)))))), crowdControl(m, focus)];
}

/** Seconds of every kind of crowd control over the whole match, from the game's own totals (more kinds than the death timeline follows). */
function crowdControl(m, focus) {
    const PREFIX = 'Graph CrowdControl ', kinds = {};
    for (const dealer of m.heroes) for (const entry of m.damageSources[dealer] || []) {
        if (entry.type !== 'CrowdControl' || !entry.source.startsWith(PREFIX)) continue;
        const kind = kinds[entry.source.slice(PREFIX.length)] ||= { taken: 0, dealt: 0 };
        kind.taken += (entry.targets[focus] || 0) / 1000;
        if (dealer === focus) kind.dealt += Object.values(entry.targets).reduce((a, v) => a + v, 0) / 1000;
    }
    const rows = Object.entries(kinds).sort((a, b) => b[1].taken - a[1].taken);
    if (!rows.length) return null;
    const side = (title, key, color) => panel(title, bars(rows.map(([name, v]) => ({ label: name, parts: [[v[key], color]], text: `${v[key].toFixed(1)}s` }))));
    return h('div', { class: 'grid cols2', style: 'margin-top:20px' },
        side(`Crowd control done to ${focus}, whole match`, 'taken', 'var(--bad)'), side(`Done by ${focus}`, 'dealt', 'var(--good)'));
}
