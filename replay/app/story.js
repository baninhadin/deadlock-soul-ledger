// The two signature views: the match played back with souls flying between heroes, and the soul web.
import { state, store, h, s, panel, hero, face, side, color, num, short, signed, clock, teamName, heroArt, tip, choice, clocks, loadSlice, legend } from './core.js';
import { mapBase, marker, structures } from './views-b.js';
import { mapFx } from './mapfx.js';
import { statPanels } from './stats.js';
import { momentBoard } from './moment.js';

const FLIGHT_SECONDS = 1.1;   // real time an orb takes to reach its collector
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// the rings on a hero that is stunned, slowed, silenced, rooted or disarmed: the first in the list wins when several apply
const RINGS = [['stunned', '#f2c200', ''], ['silenced', '#a66bff', '2 5'], ['rooted', '#4fc76a', '10 5'], ['disarmed', '#ff7a2a', ''], ['slowed', '#2a8cff', '6 6']];

function balances(m, until) {
    const net = Object.fromEntries(m.heroes.map(x => [x, 0]));
    for (const e of m.events) {
        if (e.t > until) break;
        if (e.from === e.to) continue;
        if (e.to in net) net[e.to] += e.souls;
        if (e.from in net) net[e.from] -= e.souls;
    }
    return net;
}

const sentence = (m, e) => {
    const stolen = m.teams[e.to] !== m.teams[e.from];
    return [hero(m, e.to), e.type === 'kill' ? ' killed ' : stolen ? ' stole the bag of ' : ' saved the bag of ', hero(m, e.from)];
};

/** Objectives, Rifts, the Mid Boss, urn carries and fights on the timeline. Point at one to read it; clicking jumps there like anywhere on the bar. */
function marks(m) {
    const at = t => t / m.duration * 1000, taker = owner => owner === 'team_1' ? 'var(--t2-fill)' : 'var(--t1-fill)';
    const fill = team => team === 'team_1' ? 'var(--t1-fill)' : team === 'team_2' ? 'var(--t2-fill)' : 'var(--dim)';
    const diamond = (x, y, r, color) => s('path', { d: `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`, fill: color, stroke: 'var(--text)', 'stroke-width': 1 });
    const events = m.mapEvents || {};
    return s('g', {},
        m.fights.map(f => tip(s('rect', { x: at(f.start), y: 34, width: Math.max(3, at(f.end) - at(f.start)), height: 8, fill: fill(f.winner), opacity: .55 }), `${clock(f.start)} fight: ${f.deaths.length} died`)),
        m.objectives.map(o => tip(diamond(at(o.t), 14, 7, taker(o.team)), `${clock(o.t)} ${teamName(o.team)} lost ${o.name}`)),
        (events.rifts || []).filter(r => r.taken).map(r => tip(s('circle', { cx: at(r.to), cy: 62, r: 6, fill: fill(r.winner), stroke: 'var(--text)', 'stroke-width': 1.5 }), `${clock(r.to)} Rift taken${r.winner ? ` by ${teamName(r.winner)}` : ''}`)),
        m.midBoss.map(b => tip(diamond(at(b.t), 38, 11, fill(b.team)), `${clock(b.t)} Mid Boss killed${b.team ? `, rejuvenator to ${teamName(b.team)}` : ''}`)),
        (events.carry || []).map(c => tip(s('rect', { x: at(c.from), y: 70, width: Math.max(3, at(c.to) - at(c.from)), height: 5, fill: fill(m.teams[c.hero]) }), `${clock(c.from)} to ${clock(c.to)}: ${c.hero} carried the urn`)));
}

export function story(m, focus) {
    const { svg, X, Y } = mapBase(m, { live: true });
    const standing = structures(m, svg, X, Y);
    const tokens = s('g', {}), orbs = s('g', {});
    svg.append(tokens, orbs);

    // one token per hero, moved every frame instead of redrawn
    const token = Object.fromEntries(m.heroes.map(x => {
        const g = marker(m, x, 0, 0, focus, x, x === focus ? 40 : 31);
        tokens.append(g);
        return [x, g];
    }));

    // stuns, slows and the like (the full extract has them; an older match simply has no rings)
    const rings = {};
    for (const x of m.heroes) {
        const g = token[x], radius = (x === focus ? 40 : 31) + 7;
        rings[x] = s('circle', { r: radius, fill: 'none', 'stroke-width': 4, class: 'fx-ring', visibility: 'hidden', 'pointer-events': 'none' });
        g.append(rings[x]);
    }
    let statuses = null;
    const { toReplay } = clocks(m);
    if (m.rich) loadSlice(m, 'status').then(slice => {
        if (!slice) return;
        statuses = Object.fromEntries(slice.heroes.map((name, i) => [name, slice.spans.filter(sp => sp[0] === i).map(sp => [slice.kinds[sp[1]], sp[2], sp[3]])]));
        paintRings(t);
        ringKey.hidden = !slice.spans.length;
    });
    const ringKey = h('span', { class: 'ring-key', hidden: true }, h('span', {}, 'Rings on a hero:'), legend(RINGS.map(([name, colour]) => [name, colour])));
    function paintRings(at) {
        if (!statuses) return;
        const now = toReplay(at);
        for (const x of m.heroes) {
            const active = new Set();
            for (const [kind, from, to] of statuses[x] || []) if (now >= from && now < to) active.add(kind);
            const top = RINGS.find(([name]) => active.has(name));
            const ring = rings[x];
            if (!top) { ring.setAttribute('visibility', 'hidden'); continue; }
            ring.setAttribute('visibility', 'visible');
            ring.setAttribute('stroke', top[1]);
            if (top[2]) ring.setAttribute('stroke-dasharray', top[2]); else ring.removeAttribute('stroke-dasharray');
            ring.setAttribute('class', top[0] === 'stunned' ? 'fx-ring fx-pulse' : 'fx-ring');
        }
    }

    const times = m.track.times;
    const place = (x, t) => {
        let i = 0, j = times.length - 1;
        while (i < j) { const mid = (i + j + 1) >> 1; if (times[mid] <= t) i = mid; else j = mid - 1; }
        const a = m.track.pos[x][i], b = m.track.pos[x][i + 1] || a;
        const k = Math.max(0, Math.min(1, (t - times[i]) / ((times[i + 1] || times[i] + 2) - times[i])));
        // a respawn teleports, so only glide between nearby samples
        const near = Math.hypot(b[0] - a[0], b[1] - a[1]) < 2500;
        return { x: X(near ? a[0] + (b[0] - a[0]) * k : a[0]), y: Y(near ? a[1] + (b[1] - a[1]) * k : a[1]), alive: a[2] };
    };

    // urn, rift, buffs, mid boss and bags, drawn above the heroes
    const fx = mapFx(m, svg, X, Y, place);
    svg.append(orbs);
    const feed = [...m.events.map(e => ({ t: e.t, event: e })), ...fx.news].sort((a, b) => a.t - b.t);
    let telling = -2;
    const tell = at => {
        let i = feed.findIndex(x => x.t > at);
        i = (i < 0 ? feed.length : i) - 1;
        if (i === telling) return;
        telling = i;
        const item = feed[i];
        if (!item) return caption.replaceChildren(h('span', { class: 'dim' }, 'Nothing has changed hands yet. The first move shows up here.'));
        if (item.nodes) return caption.replaceChildren(h('span', { class: 'dim' }, clock(item.t)), ...item.nodes.map(n => n instanceof Node ? n.cloneNode(true) : n));
        say(item.event);
    };

    const ranking = h('div', { class: 'race' });
    const rows = Object.fromEntries(m.heroes.map(x => {
        const bar = h('i', {}), value = h('b', {});
        const row = h('div', { class: x === focus ? 'racer focus' : 'racer' }, face(m, x), h('span', { class: side(m, x) }, x), h('span', { class: 'gauge' }, bar), value);
        ranking.append(row);
        return [x, { row, bar, value }];
    }));
    ranking.style.height = `${m.heroes.length * 34}px`;

    const rank = t => {
        const net = balances(m, t);
        const peak = Math.max(1000, ...Object.values(net).map(Math.abs));
        [...m.heroes].sort((a, b) => net[b] - net[a]).forEach((x, i) => {
            const { row, bar, value } = rows[x];
            row.style.transform = `translateY(${i * 34}px)`;
            const share = Math.abs(net[x]) / peak * 50;
            bar.style.cssText = `width:${share}%;left:${net[x] < 0 ? 50 - share : 50}%;background:var(--${net[x] < 0 ? 'bad' : 'good'})`;
            value.textContent = signed(net[x]);
        });
    };

    const board = momentBoard(m, focus);                  // items, levels and score at the same instant
    const extras = statPanels(m, focus);                  // standings and damage windows, for matches with the full extract
    const caption = h('div', { class: 'caption', 'aria-live': 'polite' });
    const stamp = h('b', { class: 'clock' });
    const say = e => {
        if (!e) return caption.replaceChildren(h('span', { class: 'dim' }, 'Nothing has changed hands yet. The first move shows up here.'));
        caption.replaceChildren(h('span', { class: 'dim' }, clock(e.t)), ...sentence(m, e), h('strong', { class: side(m, e.to) }, `+${num(e.souls)}`));
    };

    // ---- timeline with the net worth lead under it; click anywhere to jump ----
    const W = 1000, H = 76;
    const peak = Math.max(1, ...m.lead.map(p => Math.abs(p[1])));
    const LX = t => t / m.duration * W, LY = v => H / 2 - v / peak * (H / 2 - 6);
    const area = clip => [`0,${H / 2}`, ...m.lead.map(p => `${LX(p[0]).toFixed(1)},${LY(clip(p[1])).toFixed(1)}`), `${LX(m.lead.at(-1)[0])},${H / 2}`].join(' ');
    const head = s('line', { y1: 0, y2: H, stroke: 'var(--text)', 'stroke-width': 3 });
    const timeline = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'timeline', role: 'slider', tabindex: 0, 'aria-label': 'Match time' },
        s('polygon', { points: area(v => Math.max(0, v)), fill: 'var(--t1-fill)', opacity: .75 }),
        s('polygon', { points: area(v => Math.min(0, v)), fill: 'var(--t2-fill)', opacity: .75 }),
        s('line', { class: 'axis', x1: 0, x2: W, y1: H / 2, y2: H / 2 }),
        m.events.filter(e => e.type === 'kill').map(e => s('rect', { x: LX(e.t) - 1, y: e.from === focus || e.to === focus ? 0 : H - 10, width: 2.5, height: e.from === focus || e.to === focus ? 14 : 10,
            fill: e.from === focus ? 'var(--bad)' : e.to === focus ? 'var(--good)' : 'var(--dim)' })),
        marks(m),
        head);

    // arriving from a clicked time, the map waits at that moment instead of running on
    let t = state.ui['story-' + m.id] ?? 0, playing = !state.ui.holdStory && !reduced() && t < m.duration - 1, frame = 0, last = 0;
    state.ui.holdStory = false;
    let next = 0;               // index of the next event to fire
    const flying = [];

    const seek = to => {
        t = Math.max(0, Math.min(m.duration, to));
        next = m.events.findIndex(e => e.t > t);
        if (next < 0) next = m.events.length;
        flying.splice(0).forEach(o => o.node.remove());
        telling = -2;
        rank(t);
        paint();
    };

    const launch = e => {
        if (!(e.from in token) || !(e.to in token)) return;
        const origin = place(e.from, e.t);
        const count = Math.max(4, Math.min(18, Math.round(e.souls / 120)));
        for (let i = 0; i < count; i++) {
            const node = s('circle', { r: 10, class: 'orb' });
            orbs.append(node);
            flying.push({ node, from: origin, to: e.to, age: -i * .045, bend: (i % 2 ? 1 : -1) * (30 + (i * 23) % 70) });
        }
        const label = s('text', { 'text-anchor': 'middle', class: 'gain', style: `fill:${color(m, e.to)}` }, `+${num(e.souls)}`);
        orbs.append(label);
        flying.push({ node: label, from: origin, text: true, age: 0 });
    };

    function paint(elapsed = 0) {
        stamp.textContent = clock(t);
        extras?.update(t);
        board.update(t);
        standing.update(t);
        fx.update(t);
        paintRings(t);
        tell(t);
        head.setAttribute('x1', LX(t));
        head.setAttribute('x2', LX(t));
        for (const x of m.heroes) {
            const p = place(x, t);
            token[x].setAttribute('transform', `translate(${p.x},${p.y})`);
            token[x].setAttribute('opacity', p.alive ? 1 : .18);
        }
        for (let i = flying.length - 1; i >= 0; i--) {
            const o = flying[i];
            o.age += elapsed;
            const k = o.age / (o.text ? FLIGHT_SECONDS * 1.8 : FLIGHT_SECONDS);
            if (k >= 1) { o.node.remove(); flying.splice(i, 1); continue; }
            const at = Math.max(0, k);
            if (o.text) {
                o.node.setAttribute('x', o.from.x);
                o.node.setAttribute('y', o.from.y - 30 - at * 50);
                o.node.setAttribute('opacity', 1 - at * at);
                continue;
            }
            const end = place(o.to, t), ease = at * at * (3 - 2 * at);
            const dx = end.x - o.from.x, dy = end.y - o.from.y, length = Math.hypot(dx, dy) || 1;
            const swell = Math.sin(Math.PI * ease) * o.bend;
            o.node.setAttribute('cx', o.from.x + dx * ease - dy / length * swell);
            o.node.setAttribute('cy', o.from.y + dy * ease + dx / length * swell);
            o.node.setAttribute('opacity', k < 0 ? 0 : 1);
        }
    }

    const SPEEDS = [['5', '0.25x'], ['10', '0.5x'], ['20', '1x'], ['40', '2x'], ['80', '4x'], ['160', '8x']];
    // an older saved choice (8, 45, 100) lands on the nearest multiple
    const speedKey = () => { const want = Number(choice('speed', store.get('speed') || '20')); return SPEEDS.reduce((a, b) => Math.abs(Number(b[0]) - want) < Math.abs(Number(a[0]) - want) ? b : a)[0]; };
    const speed = () => Number(speedKey());
    const play = h('button', { type: 'button', class: 'play' });
    const label = () => { play.textContent = playing ? 'Pause' : 'Play'; };
    const loop = now => {
        if (!svg.isConnected && last) return;                 // the view was replaced
        const elapsed = last ? Math.min(.1, (now - last) / 1000) : 0;
        last = now;
        if (playing) {
            t = Math.min(m.duration, t + elapsed * speed());
            let fired = false;
            while (next < m.events.length && m.events[next].t <= t) { launch(m.events[next]); next++; fired = true; }
            if (fired) rank(t);
            if (t >= m.duration) { playing = false; label(); }
            state.ui['story-' + m.id] = t;
        }
        paint(elapsed);
        frame = requestAnimationFrame(loop);
    };
    play.onclick = () => {
        if (!playing && t >= m.duration - 1) seek(0);
        playing = !playing;
        label();
    };

    const jump = e => { const box = timeline.getBoundingClientRect(); seek((e.clientX - box.left) / box.width * m.duration); state.ui['story-' + m.id] = t; };
    timeline.addEventListener('pointerdown', e => { timeline.setPointerCapture(e.pointerId); jump(e); });
    timeline.addEventListener('pointermove', e => { if (e.buttons) jump(e); });
    timeline.addEventListener('keydown', e => {
        const step = { ArrowLeft: -10, ArrowRight: 10 }[e.key];
        if (step) { seek(t + step); e.preventDefault(); }
    });

    // 1x is the pace the map has always run at (20 match seconds for every real second); the others are multiples of it
    const speeds = h('select', { 'aria-label': 'Playback speed', title: '1x is 20 match seconds for every real second', onchange: e => { state.ui.speed = e.target.value; store.set('speed', e.target.value); } },
        SPEEDS.map(([v, text]) => h('option', { value: v, selected: speedKey() === v ? '' : undefined }, text)));

    label();
    seek(t);
    state.stop = () => cancelAnimationFrame(frame);
    frame = requestAnimationFrame(loop);

    return h('div', { class: 'story' },
        // controls sit above the map so they are on screen without scrolling
        h('div', { class: 'stage' }, h('div', { class: 'panel transport' }, play, stamp, timeline, speeds, h('p', { class: 'mark-key' }, 'On the bar: \u25c6 objective lost, \u25cf Rift, big \u25c6 Mid Boss, bars are fights and urn carries', ringKey)), caption, h('div', { class: 'board' }, svg)),
        h('div', { class: 'side' }, board.node, h('section', { class: 'panel' }, h('h2', {}, 'Soul swing so far'), ranking), extras?.side, extras?.below));
}
