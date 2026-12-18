// What every number counts: players only, or everything on the map too, and where the rest went.
// Checked against the hit-by-hit data: "damage taken" and healing are players only; "mitigated" and "absorbed" count everyone.
import { h, panel, bars, short, num, color, face } from './core.js';

export const SCOPE = {
    netWorth: 'all sources', spm: 'all sources', kills: 'players', assists: 'players', deaths: 'any cause',
    playerDamage: 'players', bossDamage: 'objectives', playerHealing: 'players',
    accuracy: 'every target', shotsHit: 'every target', headshotRate: 'players', bulletKills: 'players', meleeKills: 'players', abilityKills: 'players', headshotKills: 'players',
    playerDamageTaken: 'players', damageMitigated: 'everyone', damageAbsorbed: 'everyone',
    teammateHealing: 'players', teammateBarriering: 'players', healPrevented: 'players',
    creepKills: 'troopers', neutralKills: 'neutral camps', lastHits: 'not players', denies: 'not players',
};

const sum = values => Object.values(values).reduce((a, v) => a + v, 0);
const blockedFromPlayers = (m, x) => (m.damageSources[x] || []).filter(e => e.type === 'MitigatedBySource').reduce((n, e) => n + sum(e.targets), 0);

export const MODES = [['game', 'In game'], ['players', 'Players'], ['others', 'Others'], ['all', 'Everything']];
const PLAYERS_ONLY = new Set(['kills', 'assists', 'playerHealing', 'headshotRate', 'bulletKills', 'meleeKills', 'abilityKills', 'headshotKills', 'teammateHealing', 'teammateBarriering', 'healPrevented']);
const NEVER_PLAYERS = new Set(['creepKills', 'neutralKills', 'lastHits', 'denies', 'bossDamage']);

/** One box score number as counted the chosen way: { v, about } (about: added up hit by hit, so close rather than exact),
 *  or null when the stat has nothing of that kind. `value` is the game's own figure. */
export function counted(m, x, key, mode, value) {
    const exact = { v: value };
    if (mode === 'game') return exact;
    const s = m.summary[x], units = m.units?.[x];
    const both = (players, others, about) => mode === 'players' ? players : mode === 'others' ? others : { v: (players?.v || 0) + (others?.v || 0), about };
    if (key === 'playerDamage') return both({ v: value }, { v: (s.creepDamage || 0) + (s.neutralDamage || 0) + (s.bossDamage || 0) });
    if (key === 'netWorth' || key === 'spm') {
        const fromPlayers = (m.gold[x] || []).filter(g => g.source === 'Players' || g.source === 'Assists').reduce((n, g) => n + g.souls, 0), whole = (m.gold[x] || []).reduce((n, g) => n + g.souls, 0);
        const scale = key === 'spm' ? 60 / m.duration : 1;
        return both({ v: fromPlayers * scale }, { v: (whole - fromPlayers) * scale });
    }
    if (key === 'playerDamageTaken') {
        if (!units) return mode === 'others' ? null : exact;
        return both({ v: value }, { v: sum(units.taken) - (units.taken.players || 0) - (units.taken.self || 0), about: true }, true);
    }
    if (key === 'damageMitigated') {
        if (!m.blocked?.[x]) return mode === 'others' ? null : exact;
        const players = blockedFromPlayers(m, x);
        return mode === 'all' ? exact : both({ v: players }, { v: Math.max(0, value - players) });
    }
    if (key === 'damageAbsorbed') {
        if (!units) return mode === 'others' ? null : exact;
        return both({ v: units.soakedPlayers, about: true }, { v: units.soakedOthers, about: true }, true);
    }
    if (PLAYERS_ONLY.has(key)) return mode === 'others' ? null : exact;
    if (NEVER_PLAYERS.has(key)) return mode === 'players' ? null : exact;
    return exact;                                    // level, health, powers: there is only one way to count them
}

/** Everything about one hero, split by who it was done to or came from. */
export function breakdownPanel(m, x) {
    const s = m.summary[x], units = m.units?.[x];
    const group = (title, parts, note) => {
        const rows = parts.filter(p => p[1] > 0).sort((a, b) => b[1] - a[1]), total = rows.reduce((n, p) => n + p[1], 0);
        return panel(`${title}: ${short(total)}`, rows.length
            ? bars(rows.map(([label, v]) => ({ label, parts: [[v, label.startsWith('players') ? color(m, x) : 'var(--dim)']], text: `${num(v)}  ${Math.round(v / total * 100)}%` })))
            : h('p', { class: 'dim' }, 'Nothing.'), note && h('p', { class: 'dim' }, note));
    };
    const players = blockedFromPlayers(m, x);
    return h('div', {},
        h('h3', { class: 'scope-title' }, face(m, x), ` Where ${x}’s numbers come from`),
        h('div', { class: 'grid cols2' },
            group('Damage dealt', [['players', s.playerDamage], ['troopers', s.creepDamage], ['neutral camps', s.neutralDamage], ['bosses and objectives', s.bossDamage]],
                'The game’s own figures. The box score’s "Hero dmg" is the players line only.'),
            units ? group('Damage taken', [['players', s.playerDamageTaken], ...Object.entries(units.taken).filter(([unit]) => unit !== 'players').map(([unit, v]) => [unit === 'self' ? 'own abilities' : unit, v])],
                'The players line is the game’s own figure, the box score’s "Taken". The other lines are added up hit by hit, so read them as close, not exact.')
                : panel('Damage taken', h('p', { class: 'dim' }, `${num(s.playerDamageTaken)} from players. This older match does not record what else hurt ${x}.`)),
            m.blocked?.[x] ? group('Damage blocked', [['players', players], ['troopers, camps and bosses', Math.max(0, s.damageMitigated - players)]], 'This is "Mitigated", as the game’s own screen counts it: resists and ability armor together.')
                : panel('Damage blocked', h('p', { class: 'dim' }, `${num(s.damageMitigated)}. This older match does not record who it was blocked from.`)),
            group('Souls earned', (m.gold[x] || []).map(g => [g.source === 'Players' ? 'players (kills)' : g.source === 'Assists' ? 'players (assists)' : g.source === 'Breakable' ? 'boxes' : g.source.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(), g.souls]),
                `Souls earned. Dying cost ${x} ${num(s.goldDeathLoss || 0)} along the way, and net worth ended at ${num(s.netWorth)}. The game’s split does not add up to the last soul.`)),
        h('p', { class: 'dim' }, 'Healing and crowd control only ever happen between players, so there is nothing else to split.'));
}
