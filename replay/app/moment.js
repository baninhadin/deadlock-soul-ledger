// What everyone had at one instant: level, kills, deaths, assists, net worth, items and ability points. Follows the map's clock.
// Items and abilities are recorded for every match, with when each was bought and sold, so this works on old matches too.
import { h, hero, icon, short, loadSlice, clocks } from './core.js';

export function momentBoard(m, focus) {
    const { toReplay } = clocks(m);
    let lite = null, wanted = 0, shown = -1;
    const order = [...m.heroes].sort((a, b) => m.teams[a].localeCompare(m.teams[b]) || m.summary[b].netWorth - m.summary[a].netWorth);
    // abilities keep one order for the whole match: the order each was first unlocked
    const skills = Object.fromEntries(m.heroes.map(x => [x, [...new Set(m.builds[x].filter(i => i.kind === 'ability').map(i => i.name))]]));
    const totals = h('p', { class: 'moment-totals' });
    const rows = Object.fromEntries(order.map(x => {
        const parts = { level: h('b', { class: 'moment-level' }), score: h('span', {}), worth: h('b', {}), items: h('div', { class: 'moment-items' }), skills: h('div', { class: 'moment-skills' }), bought: '', learned: '' };
        parts.row = h('div', { class: x === focus ? 'moment-row focus' : 'moment-row' }, h('div', { class: 'moment-head' }, hero(m, x), parts.level, parts.score, parts.worth), parts.items, parts.skills);
        return [x, parts];
    }));

    /** net worth at a second: every 5 seconds from the full extract, else interpolated between the 3-minute snapshots */
    function worth(x, t) {
        if (lite) { const row = lite.stats[x].netWorth; return row[Math.min(row.length - 1, Math.round(toReplay(t) / lite.step))]; }
        const times = [0, ...m.times], values = [0, ...m.series[x].netWorth];
        const i = times.findIndex(at => at >= t);
        if (i <= 0) return i === 0 ? values[0] : values.at(-1);
        return values[i - 1] + (values[i] - values[i - 1]) * (t - times[i - 1]) / Math.max(1, times[i] - times[i - 1]);
    }

    function paint() {
        const t = Math.floor(wanted);
        shown = t;
        const team = { team_1: { souls: 0, kills: 0 }, team_2: { souls: 0, kills: 0 } };
        for (const x of order) {
            const p = rows[x];
            let kills = 0, deaths = 0, assists = 0;
            for (const d of m.deaths) {
                if (d.t > t) continue;
                if (d.killer === x) kills++;
                if (d.victim === x) deaths++;
                if (d.assists.includes(x)) assists++;
            }
            // the full extract has the game's own counts; without it they are read off the list of deaths, which can miss an assist
            if (lite) { const row = lite.stats[x], i = Math.min(row.kills.length - 1, Math.round(toReplay(t) / lite.step)); kills = row.kills[i]; deaths = row.deaths[i]; assists = row.assists[i]; }
            const net = worth(x, t);
            if (team[m.teams[x]]) { team[m.teams[x]].souls += net; team[m.teams[x]].kills += kills; }
            p.score.textContent = `${kills} / ${deaths} / ${assists}`;
            p.worth.textContent = short(net);
            p.level.textContent = lite ? `Lv ${lite.stats[x].level[Math.min(lite.stats[x].level.length - 1, Math.round(toReplay(t) / lite.step))]}` : '';
            // pictures are only swapped when something was bought, sold or learned, so they do not flicker
            const owned = m.builds[x].filter(i => i.kind === 'item' && i.t <= t && !(i.sold && i.sold <= t));
            const bought = owned.map(i => i.name).join('|');
            if (bought !== p.bought) { p.bought = bought; p.items.replaceChildren(...owned.map(i => icon(i.name))); }
            const points = m.builds[x].filter(i => i.kind === 'ability' && i.t <= t);
            const learned = skills[x].map(name => points.filter(i => i.name === name).length);
            if (learned.join() !== p.learned) {
                p.learned = learned.join();
                p.skills.replaceChildren(...skills[x].map((name, i) => h('span', { class: learned[i] ? 'skill' : 'skill none' }, icon(name),
                    h('span', { class: 'pips', 'aria-label': `${learned[i]} of 4 points` }, [0, 1, 2, 3].map(n => h('i', { class: n < learned[i] ? 'on' : '' }))))));
            }
        }
        totals.replaceChildren(h('b', { class: 't1' }, `${team.team_1.kills} kills, ${short(team.team_1.souls)}`), h('span', { class: 'dim' }, ' against '), h('b', { class: 't2' }, `${team.team_2.kills} kills, ${short(team.team_2.souls)}`));
    }

    const node = h('section', { class: 'panel' }, h('h2', {}, 'Scoreboard at this moment'), totals, h('div', { class: 'moment' }, order.map(x => rows[x].row)));
    if (m.rich) loadSlice(m, 'lite').then(slice => { if (slice) { lite = slice; paint(); } });
    return { node, update: t => { wanted = t; if (Math.floor(t) !== shown) paint(); } };
}
