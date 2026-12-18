// Our own mark: how each hero did against the rest of the lobby. Pure maths on one match, shared by the page and the server
// (the Friends tab averages each person's placement over every match).
import { num, short } from './core.js';

// Our own mark. Five groups, each made of parts that are measured against the best in the lobby (1 = the best, 0 = nothing);
// a group is the average of its parts and the mark is the average of the groups. What a hero handed to the other side
// (kills and stolen bags) is taken off at the end, up to 15 points.
export const GROUPS = [
    ['Fighting', '#a8261b'], ['Objectives', '#b07800'], ['Teamwork', '#14602f'], ['Tanking', '#5f3a8f'], ['Economy', '#17457d'],
];
export const PENALTY_POINTS = 15;
const RIFT_RANGE = 3500;                 // how close counts as "was at the Rift", in map units

/** The numbers behind the mark, per hero. The urn, rift and mid boss parts exist only in matches read since they were recorded. */
export function measure(m) {
    const fx = m.mapEvents;
    const crowd = {}, given = {}, urn = {}, rifts = {}, boss = {};
    for (const x of m.heroes) {
        crowd[x] = (m.damageSources?.[x] || []).filter(e => e.type === 'CrowdControl').reduce((n, e) => n + Object.values(e.targets).reduce((a, v) => a + v, 0), 0) / 1000;
        urn[x] = (fx?.carry || []).filter(c => c.hero === x).reduce((n, c) => n + (c.to - c.from), 0);
        boss[x] = fx?.midbossDamage?.[x] || 0;
        rifts[x] = 0;
    }
    // souls only count as given away when the taker was on the other side
    for (const e of m.events) if (e.from !== e.to && m.teams[e.from] !== m.teams[e.to]) given[e.from] = (given[e.from] || 0) + e.souls;
    // everyone of the winning side who stood at the Rift when it was taken
    for (const rift of fx?.rifts || []) {
        if (!rift.winner) continue;
        const at = m.track.times.findIndex(t => t >= rift.to - 2);
        if (at < 0) continue;
        for (const x of m.heroes) {
            const [px, py, alive] = m.track.pos[x]?.[at] || [];
            if (m.teams[x] === rift.winner && alive && Math.hypot(px - rift.pos[0], py - rift.pos[1]) < RIFT_RANGE) rifts[x]++;
        }
    }
    return m.heroes.map(x => {
        const s = m.summary[x];
        // [group, label, value, how to show it]; a part nobody scored in is left out so it cannot water a group down
        return { x, given: given[x] || 0, parts: [
            [0, 'kills + assists', s.kills + s.assists, num], [0, 'hero damage', s.playerDamage, short],
            [1, 'objective damage', s.bossDamage, short],
            ...(fx ? [[1, 'mid boss damage', boss[x], short], [1, 'time carrying the urn', urn[x], v => `${Math.round(v)}s`], [1, 'Rifts taken with the team', rifts[x], num]] : []),
            [2, 'healing + barriers for allies', (s.teammateHealing || 0) + (s.teammateBarriering || 0), short], [2, 'stun and slow time dealt', crowd[x], v => `${Math.round(v)}s`], [2, 'healing prevented', s.healPrevented || 0, short],
            [3, 'damage taken + mitigated', s.playerDamageTaken + (s.damageMitigated || 0), short],
            [4, 'net worth', s.netWorth, short], [4, 'denies', s.denies || 0, num],
        ] };
    });
}

export function breakdown(m) {
    const rows = measure(m);
    const peak = rows[0].parts.map((_, i) => Math.max(...rows.map(r => r.parts[i][2])));
    const worst = Math.max(1, ...rows.map(r => r.given));
    return rows.map(r => {
        const parts = r.parts.map((p, i) => ({ group: p[0], label: p[1], value: p[2], show: p[3], share: peak[i] > 0 ? p[2] / peak[i] : null }));
        const groups = GROUPS.map((_, g) => {
            const used = parts.filter(p => p.group === g && p.share !== null);
            return { score: used.length ? used.reduce((n, p) => n + p.share, 0) / used.length : 0, parts: parts.filter(p => p.group === g) };
        });
        const penalty = PENALTY_POINTS * r.given / worst;
        const score = Math.max(0, groups.reduce((n, g) => n + g.score, 0) / groups.length * 100 - penalty);
        return { x: r.x, groups, given: r.given, penalty, score };
    }).sort((a, b) => b.score - a.score);
}
