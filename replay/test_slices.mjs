// Offline checks for the per-tab slices, on a tiny invented extract.
import assert from 'node:assert/strict';
import { buildSlices } from './slices.mjs';

const log = (s, v) => ({ s, v });
const ORIGIN = 'CBodyComponent.m_skeletonInstance.m_vecOrigin.';
const rich = {
    version: 4, tickRate: 64, seconds: 10,
    entities: {
        'CCitadelPlayerPawn:10': { hero: 'Abrams', team: 'team_1' }, 'CCitadelPlayerController:1': { hero: 'Abrams' },
        'CCitadelPlayerPawn:11': { hero: 'Bebop', team: 'team_2' }, 'CCitadelPlayerController:2': { hero: 'Bebop' },
        'CCitadelPlayerController:13': { hero: 'hero_base' },                        // a placeholder with no pawn
    },
    timeline: {
        'CCitadelPlayerController:1': { 'm_PlayerDataGlobal.m_iGoldNetWorth': log([0, 4], [500, 900]), 'm_PlayerDataGlobal.m_iPlayerKills': log([0, 6], [0, 1]) },
        'CCitadelPlayerController:2': { 'm_PlayerDataGlobal.m_iGoldNetWorth': log([1], [300]) },
        'CCitadelPlayerPawn:10': { m_iHealth: log([0, 5], [800, 600]), m_lifeState: log([0], [0]), [ORIGIN + 'm_cellX']: log([0], [64]), [ORIGIN + 'm_vecX']: log([0, 3], [100.4, 250]), [ORIGIN + 'm_cellY']: log([0], [64]), [ORIGIN + 'm_vecY']: log([0], [10]) },
        'CCitadelPlayerPawn:11': { m_iHealth: log([0], [700]) },
    },
    events: { 300: { code: 'Damage', rows: [
        [64, { healthLost: 120, citadelType: 1, entindexAttacker: 10, entindexVictim: 11, abilityId: 7, attackerClass: 1, victimClass: 1 }],
        [128, { damage: 40, citadelType: 3, entindexAttacker: 11, entindexVictim: 10 }],
        [192, { healthLost: 15, entindexAttacker: 999, entindexVictim: 11 }],           // a creep hitting a hero
        [256, { healthLost: 0, entindexAttacker: 10, entindexVictim: 11 }],             // nothing lost: left out
    ] } },
    modifiers: [
        [320, 1, { serialNumber: 5, parent: 11, caster: 10, modifierSubclass: 2538815426 }],
        [330, 1, { serialNumber: 5, parent: 11, caster: 10, modifierSubclass: 2538815426 }],   // the same stun again
        [340, 2, { serialNumber: 6, parent: 999, caster: 10, modifierSubclass: 2538815426 }],  // a parried creep
    ],
    postMatch: { customUserStats: [{ id: 1, name: 'Enemy Hero Accuracy##Hits' }], players: [{ heroId: 6, stats: [{ customUserStats: [{ id: 1, value: 5 }] }, { customUserStats: [{ id: 1, value: 9 }] }] }] },
};

const { series, damage, combat, lite, bins } = buildSlices(rich);
assert.deepEqual(series.heroes, ['Abrams', 'Bebop'], 'the placeholder controller is not a player');
assert.equal(series.stats.Abrams.netWorth.length, 11, 'one value per second, 0 to 10');
assert.deepEqual(series.stats.Abrams.netWorth, [500, 500, 500, 500, 900, 900, 900, 900, 900, 900, 900], 'a value holds until it changes');
assert.equal(series.stats.Bebop.netWorth[0], 300, 'before its first record a value reads as that first record');
assert.equal(series.stats.Abrams.kills[5], 0);
assert.equal(series.stats.Abrams.kills[6], 1);
assert.equal(series.stats.Abrams.health[4], 800);
assert.equal(series.stats.Abrams.health[5], 600);
assert.equal(series.stats.Abrams.x[0], 64 * 512 - 32768 + 100, 'world position from the cell and the offset');
assert.equal(series.stats.Abrams.alive[0], 1);
assert.equal(series.team.Bebop, 'team_2');

assert.equal(damage.t.length, 3, 'a hit that took nothing is dropped');
assert.deepEqual(damage.a, [0, 1, -1], 'attacker as a hero index, -1 for anything else');
assert.deepEqual(damage.v, [1, 0, 1]);
assert.deepEqual(damage.d, [120, 40, 15]);
assert.deepEqual(damage.k, [0, 2, 1], 'gun, melee, spirit');
assert.equal(damage.ab[0], 7);

assert.equal(combat.custom.Abrams['Enemy Hero Accuracy##Hits'], 9, 'the closing value of each game-kept stat, by name');
// the light slices: a stat every 5 seconds, and damage between heroes in 5-second bins that add up to the same totals
assert.equal(lite.step, 5);
assert.equal(lite.stats.Abrams.netWorth.length, 3, 'seconds 0, 5 and 10');
assert.deepEqual(lite.stats.Abrams.netWorth, [500, 900, 900]);
assert.equal(bins.d.reduce((n, x) => n + x, 0), 120 + 40, 'a creep hit and a zero hit are not hero damage');
assert.deepEqual(bins.b, [0, 0], 'both hero hits are in the first bin (seconds 1 and 2)');
assert.deepEqual(combat.parries, [[5, 0, 1]], 'one hero-on-hero parry: Abrams parried Bebop');
console.log('slices: all checks passed');
