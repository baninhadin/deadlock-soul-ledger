// The second-by-second stats that sit beside the map in "Follow the souls": standings for any stat, and who hurt whom in a time window.
// They follow the same clock as the map. Only matches with the full extract have the data; for the others there is nothing to show.
import { h, panel, bars, hero, color, num, loadSlice, clocks } from './core.js';

const METRICS = [['netWorth', 'Net worth'], ['heroDamage', 'Hero damage'], ['healing', 'Healing'], ['objectiveDamage', 'Objective damage'], ['kills', 'Kills'], ['deaths', 'Deaths'],
    ['assists', 'Assists'], ['level', 'Level'], ['lastHits', 'Last hits'], ['denies', 'Denies'], ['soulsPerMin', 'Souls per minute']];
const WINDOWS = [['30', 'Last 30 s'], ['120', 'Last 2 min'], ['0', 'So far']];

/** first index whose value is >= x (the values are sorted) */
function lowerBound(values, x) {
    let lo = 0, hi = values.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (values[mid] < x) lo = mid + 1; else hi = mid; }
    return lo;
}

// a row of buttons that only repaints its own panel, so the map keeps playing
function pick(options, current, onpick) {
    const row = h('div', { class: 'toolbar', role: 'group' });
    const draw = () => row.replaceChildren(...options.map(([value, label]) => h('button', { type: 'button', 'aria-pressed': String(current() === value), onclick: () => { onpick(value); draw(); } }, label)));
    draw();
    return row;
}

/** { side, below, update(t) } or null when the match has no full extract. update is cheap to call every frame. */
export function statPanels(m, focus) {
    if (!m.rich) return null;
    let metric = 'netWorth', windowSeconds = 30;
    let series = null, damage = null, wanted = 0, shown = -1, peak = 1;
    const { toReplay } = clocks(m);                  // the map runs on the game clock, the data on the replay's
    const standings = h('div', {}), windows = h('div', { class: 'grid cols2' });
    const side = h('section', { class: 'panel' }, h('h2', {}, 'Standings by stat'), pick(METRICS, () => metric, v => { metric = v; scale(); paint(); }), standings);
    const below = h('div', { class: 'below' }, pick(WINDOWS, () => String(windowSeconds), v => { windowSeconds = Number(v); paint(); }), windows);

    // the light slice holds a value every `step` seconds
    const value = (x, at) => {
        const row = series.stats[x], i = Math.min(row.netWorth.length - 1, Math.round(at / series.step));
        return metric === 'soulsPerMin' ? row.netWorth[i] / Math.max(1, at / 60) : row[metric][i];
    };
    // one scale for the whole match, so the bars grow as time moves instead of rescaling
    const scale = () => { peak = 1; if (!series) return; for (const x of series.heroes) for (let at = 0; at <= series.seconds; at += 10) peak = Math.max(peak, value(x, at)); };

    function paint() {
        if (!series) return;
        const t = Math.min(series.seconds, Math.max(0, Math.floor(wanted)));
        shown = t;
        const ranked = series.heroes.map(x => ({ x, v: value(x, t) })).sort((a, b) => b.v - a.v);
        standings.replaceChildren(bars(ranked.map(r => ({ label: hero(m, r.x), parts: [[r.v, color(m, r.x)]], text: num(r.v) })), peak));

        // damage to enemy heroes inside the window
        const heroes = series.heroes, me = heroes.indexOf(focus);
        const from = windowSeconds ? Math.max(0, t - windowSeconds) : 0;
        const dealt = heroes.map(() => 0), mine = heroes.map(() => 0), taken = heroes.map(() => 0);
        // bins of damage are 5 seconds wide: the window is those bins, to the nearest bin
        for (let i = lowerBound(damage.b, Math.floor(from / damage.step)), end = lowerBound(damage.b, Math.floor(t / damage.step) + 1); i < end; i++) {
            const a = damage.a[i], v = damage.v[i];
            dealt[a] += damage.d[i];
            if (a === me) mine[v] += damage.d[i];
            if (v === me) taken[a] += damage.d[i];
        }
        const enemies = heroes.map((x, i) => i).filter(i => series.team[heroes[i]] !== series.team[focus]);
        const top = Math.max(1, ...mine, ...taken);
        const label = WINDOWS.find(w => w[0] === String(windowSeconds))[1].toLowerCase();
        windows.replaceChildren(
            panel(`Hero damage dealt, ${label}`, bars(heroes.map((x, i) => ({ label: hero(m, x), parts: [[dealt[i], color(m, x)]], text: num(dealt[i]) })).sort((a, b) => b.parts[0][0] - a.parts[0][0]), Math.max(1, ...dealt))),
            panel(`${focus} against each enemy, ${label}`,
                h('h3', {}, 'Dealt'), bars(enemies.map(i => ({ label: hero(m, heroes[i]), parts: [[mine[i], color(m, focus)]], text: num(mine[i]) })), top),
                h('h3', { style: 'margin-top:14px' }, 'Taken'), bars(enemies.map(i => ({ label: hero(m, heroes[i]), parts: [[taken[i], color(m, heroes[i])]], text: num(taken[i]) })), top)));
    }

    // the data is fetched when the panels come into view, so the map and the souls paint first
    const fetchData = () => Promise.all([loadSlice(m, 'lite'), loadSlice(m, 'bins')]).then(([s, d]) => {
        if (!s || !d) { side.remove(); below.remove(); return; }       // still being prepared: the souls view works without them
        series = s; damage = d;
        scale();
        paint();
    });
    const watch = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { watch.disconnect(); fetchData(); } }, { rootMargin: '200px' });
    queueMicrotask(() => { watch.observe(side); watch.observe(below); });
    return { side, below, update: t => { wanted = toReplay(t); if (series && Math.floor(wanted) !== shown) paint(); } };
}
