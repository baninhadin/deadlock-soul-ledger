// Who a number came from or went to: players, or everything else on the map. Shared by the reader and the one-off correction.

/** Damage each hero blocked, by kind and by ability, from every attacker: the same list and totals as the game's own screen.
 *  The hero-against-hero matrix alone leaves out everything blocked from troopers, neutrals and bosses. */
export function blockedByHero(matrix, slotHero, pretty) {
    const names = matrix?.sourceDetails?.sourceName || [], types = matrix?.sourceDetails?.statType || [], out = {};
    for (const dealer of matrix?.damageDealers || []) {
        const hero = slotHero[dealer.dealerPlayerSlot];
        if (!hero) continue;
        for (const source of dealer.damageSources || []) {
            const i = source.sourceDetailsIndex || 0;
            if (!String(types[i]).endsWith('MitigatedBySource')) continue;
            const amount = (source.damageToPlayers || []).reduce((n, target) => n + (target.damage?.at(-1) || 0), 0);
            if (!amount) continue;
            const name = pretty(names[i]);
            (out[hero] ||= {})[name] = (out[hero][name] || 0) + amount;
        }
    }
    return out;
}

// the replay's code for what kind of thing attacked or was hit (read off the live entities of a real match)
const UNIT = { 4: 'troopers', 6: 'neutrals', 5: 'guardians', 29: 'walkers', 30: 'base guardians', 31: 'patron', 8: 'mid boss', 25: 'soul orbs', 22: 'buildings', 28: 'buildings' };

/** From every hit: what each hero's damage taken came from, and how much their shields soaked from players and from the rest.
 *  These add up close to the game's own figures but not exactly, so the page marks them as approximate. */
export function takenByUnit(damageRows, heroOfPawn) {
    const out = {};
    for (const [, hit] of damageRows || []) {
        const victim = heroOfPawn[hit.entindexVictim];
        if (!victim) continue;
        const attacker = heroOfPawn[hit.entindexAttacker];
        const row = out[victim] ||= { taken: {}, soakedPlayers: 0, soakedOthers: 0 };
        // some abilities cost their owner health (Lady Geist): that is not damage from an enemy
        const self = hit.entindexAttacker === hit.entindexVictim;
        const unit = self ? 'self' : attacker ? 'players' : UNIT[hit.attackerClass] || 'summons and other';
        row.taken[unit] = (row.taken[unit] || 0) + (hit.healthLost || hit.damage || 0);
        row[attacker && !self ? 'soakedPlayers' : 'soakedOthers'] += hit.damageAbsorbed || 0;
    }
    for (const row of Object.values(out)) {
        row.soakedPlayers = Math.round(row.soakedPlayers);
        row.soakedOthers = Math.round(row.soakedOthers);
    }
    return out;
}

// ---- stacks: what builds up all match and never goes back down ----
// Temporary stacks (Spirit Snatch, Split Shot and the like) are left out on purpose.

/** kept by the game on the ability itself, so only a reading of the replay has them: class -> field -> [ability, what is counted] */
export const COUNTERS = {
    CCitadel_Ability_StickyBomb: { m_flBombBonusHits: ['citadel_ability_sticky_bomb', 'hits'], m_flBombBonusKills: ['citadel_ability_sticky_bomb', 'kills'] },
    CCitadel_Ability_VampireBat_BatSwarm: { m_iBonusBats: ['ability_vampirebat_batswarm', 'extra bats'] },
    CCitadel_Ability_UltCombo: { m_iBonusHealth: ['ability_ult_combo', 'health gained'] },
    CCitadel_Ability_Artist_Tether: { m_iPermanentBuffCount: ['ability_artist_tether', 'permanent buffs'] },
};
/** shown by the game as a stack count on the hero, so the full extract has them: ability -> what is counted */
const EFFECTS = { upgrade_trophy_collector: 'trophies', ability_drifter_hunger: 'stacks', citadel_ability_hornet_snipe: 'stacks', ability_guided_arrow: 'stacks' };

/** the game's code for a name (MurmurHash2 of it in lower case) */
function code(name) {
    const data = Buffer.from(name.toLowerCase()), m = 0x5bd1e995;
    const mix = k => { k = Math.imul(k, m) >>> 0; return Math.imul((k ^ (k >>> 24)) >>> 0, m) >>> 0; };
    let h = (0x31415926 ^ data.length) >>> 0, i = 0;
    for (; i + 4 <= data.length; i += 4) h = (Math.imul(h, m) ^ mix(data.readUInt32LE(i))) >>> 0;
    const rest = data.length - i;
    if (rest === 3) h ^= data[i + 2] << 16;
    if (rest >= 2) h ^= data[i + 1] << 8;
    if (rest >= 1) h = Math.imul(h ^ data[i], m) >>> 0;
    h = Math.imul((h ^ (h >>> 13)) >>> 0, m) >>> 0;
    return (h ^ (h >>> 15)) >>> 0;
}
const EFFECT_CODES = new Map(Object.keys(EFFECTS).map(name => [code(name), name]));

/** { hero: [{ name, unit, points: [[second of the match, count]] }] }, one point each time the count went up.
 *  `modifiers` are the extract's effect rows, `counters` is { "class|field|owner pawn": [[tick, value]] }. */
export function stacksOf({ modifiers = [], counters = {}, heroOfPawn, toGame, nameOf }) {
    const found = new Map();
    const note = (hero, ability, unit, tick, value) => {
        const key = `${hero}|${ability}|${unit}`;
        let entry = found.get(key);
        if (!entry) found.set(key, entry = { hero, name: nameOf(ability), unit, points: [] });
        // the replay-to-match clock jumps a second or two between anchors, so a later step is never drawn earlier
        if (value > (entry.points.at(-1)?.[1] || 0)) entry.points.push([Math.max(entry.points.at(-1)?.[0] || 0, toGame(tick)), Math.round(value)]);
    };
    for (const [tick, , effect] of modifiers) {
        const ability = EFFECT_CODES.get(effect.abilitySubclass);
        if (!ability || !(effect.stackCount >= 1) || (effect.caster & 0x3fff) !== (effect.parent & 0x3fff)) continue;
        const hero = heroOfPawn[effect.parent & 0x3fff];
        if (hero) note(hero, ability, EFFECTS[ability], tick, effect.stackCount);
    }
    for (const [key, values] of Object.entries(counters)) {
        const [type, field, owner] = key.split('|');
        const hero = heroOfPawn[owner];
        if (hero) for (const [tick, value] of values) note(hero, ...COUNTERS[type][field], tick, value);
    }
    const out = {};
    for (const { hero, ...entry } of found.values()) (out[hero] ||= []).push(entry);
    return out;
}
