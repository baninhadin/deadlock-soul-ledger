// Small, per-tab views of a match's full extract, so a page loads a few hundred KB instead of the whole file.
//   series: every hero's live stats and position once a second
//   damage: every hit (when, who, whom, how much, with what)
//   combat: each hero's closing stats the game itself kept (accuracy against heroes, parries and so on)
//   lite:   the standings stats every 5 seconds, small enough to load beside the map
//   bins:   hero-to-hero damage added up in 5-second bins, for the damage windows beside the map
// The extract stays on disk; these are rebuilt from it whenever they are missing.
//   node slices.mjs <matchId>
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HEROES = JSON.parse(readFileSync(fileURLToPath(new URL('./heroes.json', import.meta.url)), 'utf8'));
const heroName = id => HEROES[id] || `hero ${id}`;
const CELL = 512, ORIGIN = 32768;                                    // world position = cell * 512 - 32768 + offset
const ORIGIN_KEY = 'CBodyComponent.m_skeletonInstance.m_vecOrigin.';
const BULLET = 1, MELEE = 3;
const PARRIED_STUN = 2538815426;
const DEBUFFS = JSON.parse(readFileSync(fileURLToPath(new URL('./modifiers.json', import.meta.url)), 'utf8'));   // modifier code -> [kind, ability]
export const STATUS_KINDS = ['stunned', 'slowed', 'silenced', 'rooted', 'disarmed'];

// controller field -> short name used by the page
const LIVE = {
    netWorth: 'm_PlayerDataGlobal.m_iGoldNetWorth', apWorth: 'm_PlayerDataGlobal.m_iAPNetWorth', gold: 'm_PlayerDataGlobal.m_iGold',
    level: 'm_PlayerDataGlobal.m_iLevel', kills: 'm_PlayerDataGlobal.m_iPlayerKills', assists: 'm_PlayerDataGlobal.m_iPlayerAssists', deaths: 'm_PlayerDataGlobal.m_iDeaths',
    denies: 'm_PlayerDataGlobal.m_iDenies', lastHits: 'm_PlayerDataGlobal.m_iLastHits', killStreak: 'm_PlayerDataGlobal.m_iKillStreak',
    heroDamage: 'm_PlayerDataGlobal.m_iHeroDamage', healing: 'm_PlayerDataGlobal.m_iHeroHealing', selfHealing: 'm_PlayerDataGlobal.m_iSelfHealing',
    objectiveDamage: 'm_PlayerDataGlobal.m_iObjectiveDamage', creepGold: 'm_PlayerDataGlobal.m_iCreepGold',
    ultStart: 'm_PlayerDataGlobal.m_flUltimateCooldownStart', ultEnd: 'm_PlayerDataGlobal.m_flUltimateCooldownEnd',
};

/** a change log { s: [seconds], v: [values] } as one value per second, holding the last value until it changes */
function perSecond(column, seconds) {
    const out = new Array(seconds + 1);
    if (!column || !column.s.length) return out.fill(0);
    let at = 0, value = column.v[0];
    for (let t = 0; t <= seconds; t++) {
        while (at + 1 < column.s.length && column.s[at + 1] <= t) at++;
        value = column.v[at];
        out[t] = value;
    }
    return out;
}

function heroEntities(rich) {
    const byHero = {};
    for (const [key, e] of Object.entries(rich.entities)) {
        if (!e.hero) continue;
        const kind = key.startsWith('CCitadelPlayerPawn') ? 'pawn' : key.startsWith('CCitadelPlayerController') ? 'ctrl' : null;
        if (kind) (byHero[e.hero] ||= {})[kind] = key;
        if (kind === 'pawn') byHero[e.hero].team = e.team;
    }
    return byHero;
}

// the 15 Sinner's Sacrifice objects stand at the same spots in every match checked (3 matches, 2 map versions); an orb paid from within 150 units of one is theirs
const SINNER_SPOTS = [[2752, -1888], [3440, -1739], [3440, -2048], [-3138, -1524], [-3424, -1728], [4320, 3008], [4000, 3008], [2320, -904], [-2348, 1024], [5760, -1136], [-5728, 1088], [-6016, -1184], [6008, 1348], [-2176, 3136], [-2176, 1984]];
const SINNER_NEAR = 150;

export function buildSlices(rich) {
    const seconds = rich.seconds;
    const entities = heroEntities(rich);
    // a placeholder controller (hero_base) has no pawn: only entities with both are players
    const heroes = Object.keys(entities).filter(h => entities[h].pawn && entities[h].ctrl).sort();

    // ---- series ----
    const stats = {}, team = {};
    for (const hero of heroes) {
        const { pawn, ctrl } = entities[hero];
        const c = ctrl ? rich.timeline[ctrl] : {}, p = pawn ? rich.timeline[pawn] : {};
        const row = {};
        for (const [name, field] of Object.entries(LIVE)) row[name] = perSecond(c[field], seconds);
        row.health = perSecond(p.m_iHealth, seconds);
        row.maxHealth = perSecond(p.m_iMaxHealth, seconds);
        row.alive = perSecond(p.m_lifeState, seconds).map(v => v === 0 ? 1 : 0);
        const cellX = perSecond(p[`${ORIGIN_KEY}m_cellX`], seconds), cellY = perSecond(p[`${ORIGIN_KEY}m_cellY`], seconds);
        const vecX = perSecond(p[`${ORIGIN_KEY}m_vecX`], seconds), vecY = perSecond(p[`${ORIGIN_KEY}m_vecY`], seconds);
        row.x = cellX.map((cx, t) => Math.round(cx * CELL - ORIGIN + vecX[t]));
        row.y = cellY.map((cy, t) => Math.round(cy * CELL - ORIGIN + vecY[t]));
        stats[hero] = row;
        team[hero] = entities[hero].team || '';
    }
    const series = { seconds, heroes, team, stats };

    // ---- damage ----
    const index = Object.fromEntries(heroes.map((h, i) => [h, i]));
    const heroOfPawn = {};
    for (const [key, e] of Object.entries(rich.entities)) if (e.hero && key.startsWith('CCitadelPlayerPawn')) heroOfPawn[Number(key.slice(key.lastIndexOf(':') + 1))] = index[e.hero];
    const cols = { t: [], a: [], v: [], d: [], k: [], ab: [], ac: [], vc: [] };
    for (const [tick, hit] of rich.events[300]?.rows || []) {
        const amount = hit.healthLost || hit.damage || 0;
        if (amount <= 0) continue;
        cols.t.push(Math.round(tick / rich.tickRate * 10) / 10);
        cols.a.push(heroOfPawn[hit.entindexAttacker] ?? -1);
        cols.v.push(heroOfPawn[hit.entindexVictim] ?? -1);
        cols.d.push(amount);
        cols.k.push(hit.citadelType === MELEE ? 2 : hit.citadelType === BULLET ? 0 : 1);       // 0 gun, 1 spirit, 2 melee
        cols.ab.push(hit.abilityId || 0);
        cols.ac.push(hit.attackerClass || 0);
        cols.vc.push(hit.victimClass || 0);
    }
    const damage = { seconds, heroes, team, ...cols };

    // ---- combat: the stats the game kept itself, by name ----
    const names = Object.fromEntries((rich.postMatch?.customUserStats || []).map(s => [s.id, s.name]));
    const custom = {};
    for (const player of rich.postMatch?.players || []) {
        const hero = heroName(player.heroId);
        const last = player.stats?.at(-1);
        if (!last?.customUserStats) continue;
        custom[hero] = Object.fromEntries(last.customUserStats.filter(s => names[s.id]).map(s => [names[s.id], s.value]));
    }

    // ---- lite: a few stats every 5 seconds ----
    const STEP = 5, count = Math.ceil(seconds / STEP) + 1;
    const LITE = ['netWorth', 'heroDamage', 'healing', 'objectiveDamage', 'kills', 'deaths', 'assists', 'level', 'lastHits', 'denies'];
    const sample = values => Array.from({ length: count }, (_, i) => values[Math.min(seconds, i * STEP)]);
    const lite = { seconds, step: STEP, heroes, team, stats: Object.fromEntries(heroes.map(h => [h, Object.fromEntries(LITE.map(k => [k, sample(stats[h][k])]))])) };

    // ---- bins: damage from one hero to an enemy hero, summed per 5 seconds ----
    const sums = new Map();
    for (let i = 0; i < damage.t.length; i++) {
        const a = damage.a[i], v = damage.v[i];
        if (a < 0 || v < 0 || team[heroes[a]] === team[heroes[v]]) continue;
        const key = (Math.floor(damage.t[i] / STEP) * 64 + a) * 64 + v;
        sums.set(key, (sums.get(key) || 0) + damage.d[i]);
    }
    const ordered = [...sums].sort((x, y) => x[0] - y[0]);
    const bins = { seconds, step: STEP, heroes, team, b: [], a: [], v: [], d: [] };
    for (const [key, amount] of ordered) { bins.b.push(Math.floor(key / 4096)); bins.a.push(Math.floor(key / 64) % 64); bins.v.push(key % 64); bins.d.push(amount); }
    // ---- parries: the stun a parried attacker gets, applied by the one who parried (its code has no readable name) ----
    const seen = new Set(), parries = [];
    for (const [tick, , effect] of rich.modifiers || []) {
        if (effect.modifierSubclass !== PARRIED_STUN) continue;
        const key = `${effect.serialNumber}:${effect.parent}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const by = heroOfPawn[effect.caster & 0x3fff], on = heroOfPawn[effect.parent & 0x3fff];
        if (by !== undefined && on !== undefined && team[heroes[by]] !== team[heroes[on]]) parries.push([Math.round(tick / rich.tickRate * 10) / 10, by, on]);
    }
    // ---- status: when each hero was stunned, slowed, silenced, rooted or disarmed, for the rings on the map ----
    // an effect opens when it appears and closes when it is removed, replaced, or its duration runs out
    const open = new Map(), spans = [];
    const close = (id, tick) => {
        const d = open.get(id);
        if (!d) return;
        open.delete(id);
        const planned = d.duration > 0 ? d.refreshed + d.duration * rich.tickRate : d.refreshed + rich.tickRate;
        const end = Math.max(d.start + 1, tick !== null ? Math.min(tick, d.duration > 0 ? planned : tick) : planned);
        spans.push([d.hero, STATUS_KINDS.indexOf(d.kind), Math.round(d.start / rich.tickRate * 10) / 10, Math.round(end / rich.tickRate * 10) / 10]);
    };
    for (const [tick, id, effect] of rich.modifiers || []) {
        const now = open.get(id);
        if (now && (now.serial !== effect.serialNumber || effect.entryType !== 1)) close(id, now.serial === effect.serialNumber ? tick : null);
        const kind = effect.entryType === 1 && DEBUFFS[effect.modifierSubclass]?.[0];
        const hero = heroOfPawn[effect.parent & 0x3fff];
        if (!kind || hero === undefined || !STATUS_KINDS.includes(kind)) continue;
        const d = open.get(id) || { serial: effect.serialNumber, kind, hero, start: tick };
        d.refreshed = tick;
        d.duration = effect.duration > 0 ? effect.duration : 0;
        open.set(id, d);
    }
    for (const id of [...open.keys()]) close(id, null);
    spans.sort((a, b) => a[2] - b[2]);
    const status = { seconds, heroes, team, kinds: STATUS_KINDS, spans };

    // ---- income: the game files four different things under "Neutrals"; this splits them (docs/STATS.md) ----
    // Every soul payment is a currency message with a source code and the player's number (the controller's index minus one).
    // Code 15 pays for neutral camps and for the orbs of Sinner's Sacrifice, told apart by where the payment came from: the 15 objects stand at fixed spots.
    const heroOfUser = {};
    for (const hero of heroes) heroOfUser[Number(entities[hero].ctrl.split(':')[1]) - 1] = hero;
    const parts = Object.fromEntries(heroes.map(hero => [hero, { camps: 0, sinner: 0, midboss: 0, creatures: 0, bags: 0 }]));
    for (const [, p] of rich.events?.['345']?.rows || []) {
        const row = parts[heroOfUser[p.userid ?? 0]];                  // player 0 has no userid in the stored row (zero is left out)
        if (!row || p.currencyType || !(p.delta > 0)) continue;
        if (p.currencySource === 15) {
            const near = p.victimPos && SINNER_SPOTS.some(([x, y]) => Math.hypot(x - p.victimPos.x, y - p.victimPos.y) < SINNER_NEAR);
            row[near ? 'sinner' : 'camps'] += p.delta;
        } else if (p.currencySource === 16) row.midboss += p.delta;
        else if (p.currencySource === 31) row.creatures += p.delta;
        else if (p.currencySource === 36) row.bags += p.delta;
    }
    const income = { heroes, parts };
    return { series, damage, combat: { heroes, team, custom, parries }, lite, bins, status, income };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const { readRich, saveSlices } = await import('./store.mjs');
    const id = Number(process.argv[2]);
    saveSlices(id, buildSlices(readRich(id)));
    process.exit(0);
}
