// Damage taken, by who and by what. It lives in Ballistics with the rest of the damage figures.
import { h, panel, bars, short, num, total, face, icon, color } from './core.js';

const sourcesOf = (m, who, target) => m.damageSources[who].filter(x => x.type === 'Damage' && !x.rollup).reduce((a, x) => {
    const v = x.targets[target] || 0;
    if (v) a[x.source] = (a[x.source] || 0) + v;
    return a;
}, {});

export function takenPanels(m, focus) {
    const taken = {};
    for (const x of m.heroes) for (const [name, v] of Object.entries(sourcesOf(m, x, focus))) taken[`${x}: ${name}`] = v;
    const rows = Object.entries(taken).sort((a, b) => b[1] - a[1]);
    const byPlayers = panel(`What enemy heroes hurt ${focus} with`, rows.length ? bars(rows.map(([key, v]) => {
        const [who, name] = key.split(': ');
        return { label: h('span', { class: 'lbl' }, face(m, who), icon(name), name), parts: [[v, color(m, who)]], text: short(v) };
    })) : h('p', { class: 'dim' }, 'Nothing recorded.'));
    // troopers, camps, towers and the bosses: added up hit by hit, so close rather than exact
    const rest = Object.entries(m.units?.[focus]?.taken || {}).filter(([unit, v]) => unit !== 'players' && v > 0).sort((a, b) => b[1] - a[1]);
    const whole = rest.reduce((n, [, v]) => n + v, 0);
    return [
        panel(`From everything else: \u2248${short(whole)}`, rest.length
            ? bars(rest.map(([unit, v]) => ({ label: unit, parts: [[v, 'var(--dim)']], text: `\u2248${num(v)}` })))
            : h('p', { class: 'dim' }, m.units ? 'Nothing but heroes touched them.' : 'This older match only records damage from heroes.')),
        h('div', { style: 'height:16px' }),
        byPlayers,
    ];
}
