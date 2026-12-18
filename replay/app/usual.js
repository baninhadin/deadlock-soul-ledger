// "Your story": this match next to the same person's usual game on the same hero. Only listed friends have a usual game.
import { h, panel, table, num } from './core.js';

let cache = null;
const people = () => cache ||= fetch('/api/friends').then(r => r.ok ? r.json() : null).catch(() => null).then(data => {
    if (!data) cache = null; else setTimeout(() => { cache = null; }, 60e3);
    return data;
});

const soulsAt = (m, hero, second) => {
    const times = [0, ...m.times], values = [0, ...m.series[hero].netWorth];
    const i = times.findIndex(t => t >= second);
    return i < 1 ? null : values[i - 1] + (values[i] - values[i - 1]) * (second - times[i - 1]) / Math.max(1, times[i] - times[i - 1]);
};

export function usualPanel(m, focus) {
    const box = h('div', {});
    const account = m.accounts?.[focus];
    if (!account) return box;
    people().then(data => {
        const person = data?.people.find(p => p.account === String(account));
        const usual = person?.perHero.find(u => u.hero === focus);
        if (!usual || !box.isConnected) return;
        const s = m.summary[focus], a = usual.average;
        const rows = [
            ['Kills', s.kills, a.kills], ['Deaths', s.deaths, a.deaths, true], ['Assists', s.assists, a.assists],
            ['Souls at 10 minutes', soulsAt(m, focus, 600), a.soulsAt10], ['Final net worth', s.netWorth, a.netWorth],
            ['Hero damage', s.playerDamage, a.damage], ['Damage per minute', s.playerDamage / Math.max(1, m.duration / 60), a.damagePerMin],
        ].filter(r => r[1] != null && r[2] != null).map(([label, now, before, lowerIsBetter]) => ({ label, now, before, change: now - before, good: lowerIsBetter ? now < before : now > before }));
        const show = v => Math.abs(v) < 100 ? v.toFixed(1) : num(v);
        box.replaceChildren(panel(`This ${focus} game against ${person.name}’s usual`,
            table('usual', [
                { label: '', value: r => r.label },
                { label: 'This match', value: r => r.now, cell: r => show(r.now) },
                { label: 'Usual', value: r => r.before, cell: r => show(r.before) },
                { label: 'Difference', value: r => r.change, cell: r => h('b', { class: r.good ? 'good' : 'bad' }, `${r.change > 0 ? '+' : ''}${show(r.change)}`) },
            ], rows),
            h('p', { class: 'dim' }, `Usual is the average of ${usual.games} games on ${focus} on file, ${Math.round(usual.wins / usual.games * 100)}% of them won, this one included.`)));
    });
    return box;
}
