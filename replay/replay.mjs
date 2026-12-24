// Reads one .dem in a single pass and returns everything the viewer shows.
//   node replay.mjs <replay.dem> <out.json>
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, brotliDecompressSync, constants as zlibConstants } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import protobuf from 'protobufjs';
import { blockedByHero, COUNTERS, stacksOf, takenByUnit } from './sources.mjs';
import { InterceptorStage, MessagePacketType, Parser, StringTableType } from '@deademx/deadlock';

const here = name => fileURLToPath(new URL(name, import.meta.url));
const HEROES = JSON.parse(readFileSync(here('./heroes.json'), 'utf8'));
const NAMES = JSON.parse(readFileSync(here('./names.json'), 'utf8'));
const DEBUFFS = JSON.parse(readFileSync(here('./modifiers.json'), 'utf8'));   // modifier hash -> [kind, ability class]

// what each non-hero attacker is called in game
const UNITS = {
    CNPC_Trooper: 'Trooper', CNPC_TrooperNeutral: 'Neutral camp', CNPC_TrooperBoss: 'Guardian', CNPC_Boss_Tier2: 'Walker',
    CNPC_BarrackBoss: 'Base Guardian', CNPC_Boss_Tier3: 'Patron', CNPC_MidBoss: 'Mid Boss', CNPC_Neutral_SinnersSacrifice: "Sinner's Sacrifice",
};
const OBJECTIVES = ['CNPC_TrooperBoss', 'CNPC_Boss_Tier2', 'CNPC_BarrackBoss', 'CNPC_Boss_Tier3'];
const MAPMODS = JSON.parse(readFileSync(here('./mapmods.json'), 'utf8'));   // modifier hash -> 'urn' or 'buff:<kind>'
// things that come and go on the map, followed by whether the entity exists
const COMINGS = { CCitadelItemPickupIdol: 'urn', CCitadelItemKothSpawner: 'riftSoon', CCitadel_KothCashIn: 'riftOpen', CCitadelItemPickupRejuv: 'rejuv', CNPC_MidBoss: 'midboss' };

const TICKS_PER_SECOND = 64;
const HANDLE_INDEX_MASK = 0x3fff;       // a handle is the entity index plus a serial number in the high bits
const CELL = 512, ORIGIN = 32768;       // world position = cell * 512 - 32768 + offset (matches the game's death records)
const UNITS_PER_METRE = 39.37;
const NEAR_METRES = 30;
const RECAP_SECONDS = 60;              // the viewer lets you narrow this to 15 or 30
const TRACK_SECONDS = 2;
const TEAM = { 2: 'team_1', 3: 'team_2', k_ECitadelLobbyTeam_Team0: 'team_1', k_ECitadelLobbyTeam_Team1: 'team_2' };
const MELEE = 3, BULLET = 1;            // citadelType on a damage message
const ORIGIN_KEY = 'CBodyComponent.m_skeletonInstance.m_vecOrigin.';

// ---- the full extract (data version 4) ----
// Everything we might want later, at the replay's own resolution: every message of the types below at its exact tick, and every field of
// every hero, player, team and boss entity once a second (stored as a change log, so a value that never changes costs one entry).
const RICH_VERSION = 4;
const RICH_EVENT_TYPES = new Set([300, 303, 304, 309, 310, 313, 317, 318, 319, 320, 323, 324, 325, 327, 329, 330, 331, 333, 334, 337, 338, 339, 345, 346, 347, 348, 349, 350, 351, 353, 354, 355, 356, 357, 360, 362, 365, 366, 367, 368, 372, 374, 450]);
const RICH_ROW_LIMIT = 400000;                                                  // no single message type may run away with the file
const RICH_CLASSES = ['CCitadelPlayerPawn', 'CCitadelPlayerController', 'CCitadelTeam', 'CCitadelGameRulesProxy', ...OBJECTIVES, 'CNPC_MidBoss'];
const IDENTITY = /steamid|playername|accountid/i;                              // other people's identities stay out of the extract

/** a protobuf message as plain JSON: no class wrappers, bigints as text, and the zero/empty defaults left out */
function toPlain(value, depth = 0) {
    if (typeof value === 'bigint') return String(value);
    if (value === null || typeof value !== 'object') return typeof value === 'number' && !Number.isFinite(value) ? undefined : value;
    if (depth > 4) return undefined;
    if (Array.isArray(value) || ArrayBuffer.isView(value)) return Array.from(value, x => toPlain(x, depth + 1)).slice(0, 200);
    const out = {};
    for (const [key, x] of Object.entries(value)) {
        if (key.startsWith('$') || typeof x === 'function' || IDENTITY.test(key)) continue;
        const plain = toPlain(x, depth + 1);
        if (plain !== undefined && plain !== 0 && plain !== '' && plain !== false) out[key] = plain;
    }
    return out;
}
const scalar = value => {
    if (typeof value === 'bigint') return Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
    if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : undefined;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'string') return value.length <= 80 ? value : undefined;
    return undefined;
};

let schema;
async function matchSchema() {
    if (!schema) {
        const root = new protobuf.Root();
        root.resolvePath = (from, target) => target.startsWith('google/protobuf/')
            ? here('./node_modules/protobufjs/' + target) : here('./proto/' + target.split('/').pop());
        await root.load('citadel_gcmessages_common.proto');
        schema = root.lookupType('CMsgMatchMetaDataContents');
    }
    return schema;
}

// Internal class names must never reach the screen: use the display name, else call weapons what they are.
export function pretty(raw) {
    if (/weapon\w*crit/.test(raw)) return 'Headshot bonus';
    if (/weapon\w*alt/.test(raw)) return 'Alt fire';
    if (raw !== 'Bullet' && !String(raw).includes('_')) return String(raw);   // already a display name
    const display = NAMES.classes[raw];
    if (display && !display.includes('_')) return display;
    if (/weapon/i.test(raw)) return 'Gun';
    if (raw === 'Bullet') return 'Gun';
    return String(raw).replace(/^(citadel_|upgrade_|ability_|modifier_|npc_)+/i, '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}
const kindName = kind => kind === MELEE ? 'melee' : kind === BULLET ? 'gun' : 'spirit';
const sum = list => list.reduce((a, b) => a + b, 0);

function position(fields) {
    const axis = a => fields[ORIGIN_KEY + 'm_cell' + a] * CELL - ORIGIN + fields[ORIGIN_KEY + 'm_vec' + a];
    return [Math.round(axis('X')), Math.round(axis('Y'))];
}
const metres = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / UNITS_PER_METRE;

// ---- one pass over the file ----

async function collect(file) {
    const raw = { kills: [], bags: [], damage: [], samples: [], blob: null, pawns: {}, controllers: [], debuffs: [], objectives: new Map(), comings: [], holds: [], midbossDamage: {}, counters: {} };
    const present = new Map(), holding = new Map();
    const live = new Map();   // debuffs currently on someone, by table entry
    const parser = new Parser();
    let nextSample = 0;
    const rich = { events: {}, counts: {}, timeline: {}, modifiers: [], lastTick: 0 };
    let lastRichSecond = -1;
    const modifierSeen = new Map();     // entry -> what it last looked like: the table repeats an unchanged effect many times over

    /** once per game second: every field of every entity we follow, noting only when a value changes */
    const sampleRich = tick => {
        const second = Math.floor(tick / TICKS_PER_SECOND);
        if (second === lastRichSecond) return;
        lastRichSecond = second;
        const demo = parser.getDemo();
        // stacks the game keeps on the ability itself (Bebop's bomb and the like)
        for (const [type, fields] of Object.entries(COUNTERS)) {
            for (const entity of demo.getEntitiesByClassName(type) || []) {
                const f = entity.unpackFlattened();
                for (const field of Object.keys(fields)) {
                    if (!(f[field] > 0)) continue;
                    const list = raw.counters[`${type}|${field}|${f.m_hOwnerEntity & HANDLE_INDEX_MASK}`] ||= [];
                    if (list.at(-1)?.[1] !== f[field]) list.push([tick, f[field]]);
                }
            }
        }
        for (const type of RICH_CLASSES) {
            for (const entity of demo.getEntitiesByClassName(type)) {
                const series = rich.timeline[`${type}:${entity.index}`] ||= {};
                const note = (name, value) => {
                    const v = scalar(value);
                    if (v === undefined) return;
                    const column = series[name];
                    if (!column) series[name] = { s: [second], v: [v] };
                    else if (column.v[column.v.length - 1] !== v) { column.s.push(second); column.v.push(v); }
                };
                for (const [name, value] of Object.entries(entity.unpackFlattened())) {
                    if (IDENTITY.test(name)) continue;
                    // vectors and angles arrive as small objects: one column per part
                    if (value && typeof value === 'object' && !Array.isArray(value)) for (const [part, x] of Object.entries(value)) note(`${name}.${part}`, x);
                    else note(name, value);
                }
            }
        }
    };

    const pawnPositions = () => {
        const pos = {};
        for (const pawn of parser.getDemo().getEntitiesByClassName('CCitadelPlayerPawn')) {
            const f = pawn.unpackFlattened();
            pos[pawn.index] = [...position(f), f.m_lifeState === 0 ? 1 : 0];
        }
        return pos;
    };

    parser.registerPostInterceptor(InterceptorStage.MESSAGE_PACKET, (demoPacket, packet) => {
        const tick = demoPacket.tick, data = packet.data;
        const typeId = packet.type?._id;
        if (typeId !== undefined) {
            rich.counts[typeId] = (rich.counts[typeId] || 0) + 1;
            if (RICH_EVENT_TYPES.has(typeId)) {
                const bucket = rich.events[typeId] ||= { code: String(packet.type._code || '').replace(/^k_EUserMsg_|^k_EEntityMsg_/, ''), rows: [] };
                if (bucket.rows.length < RICH_ROW_LIMIT) bucket.rows.push([tick, toPlain(data)]);
            }
        }
        if (tick > 0) { rich.lastTick = tick; sampleRich(tick); }
        if (tick >= nextSample && tick > 0) {
            nextSample = tick + TRACK_SECONDS * TICKS_PER_SECOND;
            const worth = {};
            for (const controller of parser.getDemo().getEntitiesByClassName('CCitadelPlayerController')) {
                const f = controller.unpackFlattened();
                worth[f['m_PlayerDataGlobal.m_nHeroID']] = f['m_PlayerDataGlobal.m_iGoldNetWorth'];
            }
            raw.samples.push({ tick, pos: pawnPositions(), worth });
            for (const [type, kind] of Object.entries(COMINGS)) {
                for (const entity of parser.getDemo().getEntitiesByClassName(type)) {
                    const key = `${kind}:${entity.index}`;
                    let thing = present.get(key);
                    // entity numbers get reused, so a gap means a new thing
                    if (!thing || tick - thing.last > 3 * TRACK_SECONDS * TICKS_PER_SECOND) {
                        thing = { kind, pos: position(entity.unpackFlattened()), first: tick };
                        present.set(key, thing);
                        raw.comings.push(thing);
                    }
                    thing.last = tick;
                }
            }
            for (const type of OBJECTIVES) {
                for (const entity of parser.getDemo().getEntitiesByClassName(type)) {
                    const f = entity.unpackFlattened();
                    if (!(f.m_iHealth > 0)) continue;
                    const known = raw.objectives.get(entity.index) || { type: UNITS[type], team: TEAM[f.m_iTeamNum], pos: position(f), first: tick };
                    known.last = tick;
                    raw.objectives.set(entity.index, known);
                }
            }
        }
        if (packet.type === MessagePacketType.CITADEL_USER_MESSAGE_DAMAGE) {
            const amount = data.healthLost || data.damage;
            if (amount > 0) {
                const attacker = parser.getDemo().getEntity(data.entindexAttacker)?.class.name;
                const unit = attacker && attacker !== 'CCitadelPlayerPawn' ? UNITS[attacker] || 'Other creature' : '';
                if (attacker === 'CCitadelPlayerPawn' && parser.getDemo().getEntity(data.entindexVictim)?.class.name === 'CNPC_MidBoss') {
                    raw.midbossDamage[data.entindexAttacker] = (raw.midbossDamage[data.entindexAttacker] || 0) + amount;
                }
                raw.damage.push([tick, data.entindexAttacker, data.entindexVictim, amount, data.citadelType || 0, data.abilityId || 0, unit]);
            }
        } else if (packet.type === MessagePacketType.CITADEL_USER_MESSAGE_HERO_KILLED) {
            raw.kills.push({ tick, data, where: pawnPositions() });
        } else if (packet.type === MessagePacketType.CITADEL_USER_MESSAGE_SOUL_BAG_PICKUP) {
            raw.bags.push({ tick, data });
        } else if (packet.type === MessagePacketType.CITADEL_USER_MESSAGE_POST_MATCH_DETAILS) {
            raw.blob = data.matchDetails;
        }
    });

    // stuns, slows and the like live in the game's modifier table
    const settle = key => {
        const d = live.get(key);
        if (d) raw.debuffs.push(d);
        live.delete(key);
    };
    parser.registerPostInterceptor(InterceptorStage.STRING_TABLE, (demoPacket, messagePacket, events) => {
        for (const event of events) {
            if (event.table.type !== StringTableType.ACTIVE_MODIFIERS) continue;
            for (const entry of event.entries) {
                const v = entry.value;
                if (!v) continue;
                const tick = demoPacket.tick;
                const looks = `${v.serialNumber}|${v.entryType}|${v.modifierSubclass}|${v.stackCount || 0}|${v.duration || 0}`;
                if (modifierSeen.get(entry.id) !== looks && rich.modifiers.length < 600000) { modifierSeen.set(entry.id, looks); rich.modifiers.push([tick, entry.id, toPlain(v)]); }
                // urn carrying and bridge buffs are modifiers too
                const held = holding.get(entry.id);
                if (held && (held.serial !== v.serialNumber || v.entryType !== 1)) {
                    held.end = tick;
                    holding.delete(entry.id);
                }
                if (v.entryType === 1 && !holding.has(entry.id)) {
                    const what = MAPMODS[v.modifierSubclass];
                    if (what) {
                        const hold = { serial: v.serialNumber, what, on: v.parent & HANDLE_INDEX_MASK, start: tick, duration: v.duration > 0 ? v.duration : 0 };
                        holding.set(entry.id, hold);
                        raw.holds.push(hold);
                    }
                }
                const current = live.get(entry.id);
                if (current && (current.serial !== v.serialNumber || v.entryType !== 1)) {
                    if (current.serial === v.serialNumber) current.removed = tick;
                    settle(entry.id);
                }
                const debuff = v.entryType === 1 && DEBUFFS[v.modifierSubclass];
                if (!debuff) continue;
                const d = live.get(entry.id) || { serial: v.serialNumber, kind: debuff[0], source: debuff[1], on: v.parent & HANDLE_INDEX_MASK, by: v.caster & HANDLE_INDEX_MASK, start: tick };
                d.refreshed = tick;
                d.duration = v.duration > 0 ? v.duration : 0;
                live.set(entry.id, d);
            }
        }
    });

    try {
        await parser.parse(createReadStream(file));
        for (const key of [...live.keys()]) settle(key);
        const demo = parser.getDemo();
        for (const pawn of demo.getEntitiesByClassName('CCitadelPlayerPawn')) {
            const f = pawn.unpackFlattened();
            raw.pawns[pawn.index] = { heroId: f['m_CCitadelHeroComponent.m_spawnedHero.m_nHeroID'], team: TEAM[f.m_iTeamNum] };
        }
        for (const controller of demo.getEntitiesByClassName('CCitadelPlayerController')) {
            const f = controller.unpackFlattened();
            raw.controllers.push({ index: controller.index, heroId: f['m_PlayerDataGlobal.m_nHeroID'], name: f.m_iszPlayerName,
                account: f.m_steamID ? Number(BigInt(f.m_steamID) - 76561197960265728n) : 0 });
        }
    } finally {
        await parser.dispose();
    }
    raw.rich = rich;
    return raw;
}

// ---- turning the raw pass into what the viewer shows ----

export async function readReplay(file) {
    const raw = await collect(file);
    if (!raw.blob) throw new Error('This replay has no end-of-match summary (was the match finished?)');
    const Type = await matchSchema();
    const info = Type.toObject(Type.decode(raw.blob), { longs: Number, enums: String, arrays: true }).matchInfo;

    const heroName = id => HEROES[id] || `hero ${id}`;
    const pawnHero = {}, teams = {}, heroPawn = {};
    for (const [index, { heroId, team }] of Object.entries(raw.pawns)) {
        const hero = heroName(heroId);
        pawnHero[index] = hero;
        heroPawn[hero] = Number(index);
        teams[hero] = team;
    }
    const heroes = Object.keys(heroPawn).sort();
    const who = index => pawnHero[index] || 'Not a hero';
    const slotHero = Object.fromEntries(info.players.map(p => [p.playerSlot, heroName(p.heroId)]));
    const players = {};
    const accounts = {};
    for (const c of raw.controllers) {
        if (!teams[heroName(c.heroId)]) continue;
        players[heroName(c.heroId)] = c.name;
        accounts[heroName(c.heroId)] = c.account;
    }

    // Replay ticks include pauses; the summary's death times are match time. Pair them up to convert.
    const deathsByHero = Object.fromEntries(info.players.map(p => [heroName(p.heroId), [...p.deathDetails].sort((a, b) => a.gameTimeS - b.gameTimeS)]));
    const used = {};
    const anchors = [];
    for (const kill of raw.kills) {
        const victim = who(kill.data.entindexVictim);
        const n = used[victim] = (used[victim] ?? -1) + 1;
        kill.record = deathsByHero[victim]?.[n];
        if (kill.record) anchors.push([kill.tick, kill.tick / TICKS_PER_SECOND - kill.record.gameTimeS]);
    }
    const gameTime = tick => {
        let offset = anchors.length ? anchors[0][1] : 0;
        for (const [at, value] of anchors) {
            if (at > tick) break;
            offset = value;
        }
        return Math.max(0, Math.round(tick / TICKS_PER_SECOND - offset));
    };

    const events = [
        ...raw.kills.map(({ tick, data }) => ({ type: 'kill', t: gameTime(tick), from: who(data.entindexVictim), to: who(data.entindexScorer),
            souls: data.killfeedGold || 0, assists: (data.entindexAssisters || []).map(who) })),
        ...raw.bags.map(({ tick, data }) => ({ type: 'bag', t: gameTime(tick), from: who(data.victimPlayer & HANDLE_INDEX_MASK),
            to: who(data.pickupPlayer & HANDLE_INDEX_MASK), souls: data.killfeedGold || 0, assists: [] })),
    ].sort((a, b) => a.t - b.t);

    // end-of-match numbers and their history
    const times = info.players[0].stats.map(s => s.timeStampS);
    const summary = {}, series = {}, gold = {}, builds = {};
    const SERIES = ['netWorth', 'playerDamage', 'playerDamageTaken', 'bossDamage', 'playerHealing', 'creepKills', 'neutralKills', 'denies', 'kills', 'deaths', 'assists', 'damageMitigated'];
    for (const p of info.players) {
        const hero = heroName(p.heroId);
        const last = p.stats.at(-1) || {};
        const shots = (last.shotsHit || 0) + (last.shotsMissed || 0);
        summary[hero] = {
            ...Object.fromEntries(Object.entries(last).filter(([, v]) => typeof v === 'number')),
            netWorth: p.netWorth, kills: p.kills, deaths: p.deaths, assists: p.assists, lastHits: p.lastHits, denies: p.denies,
            level: p.level, lane: p.assignedLane, mvpRank: p.mvpRank || 0,
            accuracy: shots ? last.shotsHit / shots : 0,
            headshotRate: last.heroBulletsHit ? (last.heroBulletsHitCrit || 0) / last.heroBulletsHit : 0,
        };
        series[hero] = Object.fromEntries(SERIES.map(k => [k, p.stats.map(s => s[k] || 0)]));
        gold[hero] = (last.goldSources || []).map(g => ({ source: String(g.source).replace(/^k_e/, ''), souls: (g.gold || 0) + (g.goldOrbs || 0) }))
            .filter(g => g.souls);
        builds[hero] = p.items
            .filter(item => NAMES.ids[item.itemId])
            .map(item => ({
                t: item.gameTimeS, sold: item.soldTimeS || 0, name: pretty(NAMES.ids[item.itemId]),
                kind: NAMES.ids[item.itemId] && NAMES.items.includes(item.itemId) ? 'item' : 'ability',
            }))
            .sort((a, b) => a.t - b.t);
    }

    // damage by source and target, from the game's own matrix
    const matrix = info.damageMatrix || {};
    const damageSources = Object.fromEntries(heroes.map(h => [h, []]));
    const sourceName = matrix.sourceDetails?.sourceName || [], sourceType = matrix.sourceDetails?.statType || [];
    for (const dealer of matrix.damageDealers || []) {
        const hero = slotHero[dealer.dealerPlayerSlot];
        if (!hero) continue;
        for (const source of dealer.damageSources) {
            const i = source.sourceDetailsIndex || 0;
            const targets = {};
            for (const target of source.damageToPlayers) {
                const total = target.damage?.at(-1) || 0;
                if (total && slotHero[target.targetPlayerSlot]) targets[slotHero[target.targetPlayerSlot]] = total;
            }
            if (Object.keys(targets).length) {
                // the game's own gun / spirit / melee totals, and "Misc", which repeats damage already listed under its real source
                const rollup = ['Bullet', 'Ability', 'Melee'].includes(sourceName[i]) || (pretty(sourceName[i]) === 'Misc' && String(sourceType[i] || '').endsWith('Damage'));
                damageSources[hero].push({ source: pretty(sourceName[i]), type: String(sourceType[i] || 'k_eType_Damage').replace('k_eType_', ''), rollup, targets });
            }
        }
    }

    // the game's "Mitigated" is the sum of this list; the figure in the per-player stats misses what abilities absorbed
    const blocked = blockedByHero(matrix, slotHero, pretty);
    const units = takenByUnit(raw.rich.events[300]?.rows, Object.fromEntries(Object.entries(raw.pawns).map(([index, p]) => [index, heroName(p.heroId)])));
    for (const hero of heroes) if (blocked[hero]) summary[hero].damageMitigated = Object.values(blocked[hero]).reduce((a, v) => a + v, 0);

    // gun / spirit / melee split, and the individual hits on heroes for the death recap
    const rolled = (hero, name) => sum(damageSources[hero].filter(s => s.rollup && s.type === 'Damage' && s.source === name)
        .flatMap(s => Object.values(s.targets)));
    const split = Object.fromEntries(heroes.map(h => [h, { gun: rolled(h, 'Gun'), spirit: rolled(h, 'Ability'), melee: rolled(h, 'Melee') }]));
    const heroHits = [];
    for (const [tick, attacker, victim, amount, kind, ability, unit] of raw.damage) {
        const to = pawnHero[victim];
        if (!to) continue;
        const from = pawnHero[attacker];
        heroHits.push([tick, from, to, amount, kind, ability, unit]);
    }

    const debuffs = raw.debuffs.filter(d => pawnHero[d.on]).map(d => {
        const planned = d.duration ? d.refreshed + d.duration * TICKS_PER_SECOND : d.refreshed;
        return { ...d, end: Math.max(d.start + 1, d.removed ? Math.min(d.removed, d.duration ? planned : d.removed) : planned) };
    });

    const deaths = raw.kills.map(({ tick, data, where, record }) => {
        const victim = who(data.entindexVictim);
        const from = tick - RECAP_SECONDS * TICKS_PER_SECOND;
        const hits = heroHits.filter(h => h[2] === victim && h[0] > from && h[0] <= tick);
        const lethal = hits.length - 1;
        const before = t => Math.round((t - tick) / TICKS_PER_SECOND * 10) / 10;
        // [seconds before death, damage, who, kind, source, final blow]
        const timeline = hits.map(([at, attacker, , amount, kind, ability, unit], i) => [
            before(at), amount, attacker || unit || 'Other creature', kindName(kind),
            attacker && NAMES.ids[ability] ? pretty(NAMES.ids[ability]) : kindName(kind) === 'gun' ? 'Gun' : kindName(kind) === 'melee' ? 'Melee' : 'Spirit',
            i === lethal ? 1 : 0,
        ]);
        const suffered = debuffs.filter(d => d.on === data.entindexVictim && d.end > from && d.start <= tick && d.by !== d.on)
            .map(d => ({ kind: d.kind, from: before(Math.max(d.start, from)), to: Math.min(0, before(d.end)), by: pawnHero[d.by] || 'Not a hero', source: pretty(d.source) }));
        const mine = where[data.entindexVictim];
        const near = Object.entries(where)
            .filter(([index, p]) => Number(index) !== data.entindexVictim && p[2] && metres(mine, p) <= NEAR_METRES)
            .map(([index, p]) => ({ hero: who(Number(index)), ally: teams[who(Number(index))] === teams[victim], metres: Math.round(metres(mine, p)), pos: p.slice(0, 2) }));
        return {
            t: gameTime(tick), tick, victim, killer: who(data.entindexScorer), assists: (data.entindexAssisters || []).map(who),
            souls: data.killfeedGold || 0, respawn: record?.deathDurationS || 0, timeToKill: record?.timeToKillS || 0,
            pos: mine.slice(0, 2), near, timeline, debuffs: suffered,
        };
    });

    // fights: deaths close together in time and place
    const groups = [];
    for (const death of deaths) {
        const group = groups.find(g => death.t - g.end <= 18 && metres(g.pos, death.pos) <= 70);
        if (group) {
            group.deaths.push(death);
            group.end = death.t;
        } else groups.push({ start: death.t, end: death.t, pos: death.pos, deaths: [death] });
    }
    const hitTimes = heroHits.map(h => [gameTime(h[0]), h[1], h[2], h[3]]);
    const fights = groups.filter(g => g.deaths.length >= 2).map(g => {
        const involved = new Set(g.deaths.flatMap(d => [d.victim, d.killer, ...d.assists]).filter(h => teams[h]));
        const damage = Object.fromEntries([...involved].map(h => [h, 0]));
        for (const [t, from, to, amount] of hitTimes) {
            if (t >= g.start - 10 && t <= g.end + 2 && involved.has(from) && involved.has(to) && from !== to) damage[from] += amount;
        }
        const lost = { team_1: 0, team_2: 0 }, souls = { team_1: 0, team_2: 0 };
        for (const d of g.deaths) lost[teams[d.victim]] += 1;
        for (const e of events) {
            if (e.t >= g.start && e.t <= g.end + 20 && teams[e.to] && g.deaths.some(d => d.victim === e.from)) souls[teams[e.to]] += e.souls;
        }
        return {
            start: g.start, end: g.end, pos: g.pos, damage, lost, souls,
            deaths: g.deaths.map(d => ({ t: d.t, victim: d.victim, killer: d.killer })),
            winner: lost.team_1 === lost.team_2 ? '' : lost.team_1 < lost.team_2 ? 'team_1' : 'team_2',
        };
    });

    // ---- things that come and go on the map ----
    const step = TRACK_SECONDS * TICKS_PER_SECOND;
    const span = thing => ({ from: gameTime(thing.first), to: gameTime(thing.last + step), pos: thing.pos });
    const of = kind => raw.comings.filter(c => c.kind === kind);
    const lastTick = raw.samples.at(-1).tick;
    const rifts = of('riftOpen').map(open => {
        const soon = of('riftSoon').filter(x => x.first <= open.first).at(-1);
        const taken = open.last < lastTick - 3 * step;
        return { from: gameTime(soon ? soon.first : open.first), open: gameTime(open.first), to: gameTime(open.last), pos: open.pos,
            taken };
    });
    const until = hold => hold.end || (hold.duration ? hold.start + hold.duration * TICKS_PER_SECOND : lastTick);
    const mapEvents = {
        urn: of('urn').map(span),
        carry: raw.holds.filter(x => x.what === 'urn' && pawnHero[x.on]).map(x => ({ hero: pawnHero[x.on], from: gameTime(x.start), to: gameTime(until(x)) })),
        buffs: raw.holds.filter(x => x.what.startsWith('buff:') && pawnHero[x.on])
            .map(x => ({ hero: pawnHero[x.on], kind: x.what.slice(5), from: gameTime(x.start), to: gameTime(until(x)) })),
        rifts,
        midboss: of('midboss').map(span),
        rejuv: of('rejuv').map(span),
        midbossDamage: Object.fromEntries(Object.entries(raw.midbossDamage).filter(([i]) => pawnHero[i]).map(([i, v]) => [pawnHero[i], v])),
    };

    // net worth lead and positions over time
    const track = { times: [], pos: Object.fromEntries(heroes.map(h => [h, []])), worth: Object.fromEntries(heroes.map(h => [h, []])) };
    for (const sample of raw.samples) {
        const t = gameTime(sample.tick);
        if (t <= 0 || t <= (track.times.at(-1) ?? 0) || t > info.durationS) continue;
        track.times.push(t);
        for (const hero of heroes) {
            track.pos[hero].push(sample.pos[heroPawn[hero]] || [0, 0, 0]);
            track.worth[hero].push(sample.worth[raw.pawns[heroPawn[hero]].heroId] || 0);
        }
    }
    const lead = track.times.map((t, i) => [t, sum(heroes.map(h => (teams[h] === 'team_1' ? 1 : -1) * track.worth[h][i]))]);

    // a taken Rift pays every player on one team at once, so look for the side where nobody missed out
    for (const rift of mapEvents.rifts) {
        const before = track.times.findIndex(t => t >= rift.to - 4), after = track.times.findIndex(t => t >= rift.to + 6);
        const least = team => before < 0 || after < 0 ? 0 : Math.min(...heroes.filter(h => teams[h] === team).map(h => track.worth[h][after] - track.worth[h][before]));
        const one = least('team_1'), two = least('team_2');
        rift.winner = rift.taken && Math.max(one, two) > 150 ? (one > two ? 'team_1' : 'team_2') : '';
    }

    // the minutes where the lead moved most
    const WINDOW = 60;
    const candidates = lead.map(([t, value], i) => {
        const later = lead.find((p, j) => j > i && p[0] >= t + WINDOW);
        return later ? { start: t, end: later[0], change: later[1] - value } : null;
    }).filter(Boolean).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    const swings = [];
    for (const c of candidates) {
        if (swings.length === 5) break;
        if (swings.every(s => c.end <= s.start || c.start >= s.end)) swings.push(c);
    }
    swings.sort((a, b) => a.start - b.start);

    const objectives = (info.objectives || []).filter(o => o.destroyedTimeS).map(o => ({
        t: o.destroyedTimeS, team: TEAM[o.team] || '', name: String(o.teamObjectiveId || '').replace('k_eCitadelTeamObjective_', '').replace(/_/g, ' '),
    })).sort((a, b) => a.t - b.t);
    const midBoss = (info.midBoss || []).map(m => ({ t: m.destroyedTimeS, team: TEAM[m.teamClaimed] || '' }));

    const structures = [...raw.objectives.values()].map(o => ({
        type: o.type, team: o.team, pos: o.pos,
        // still standing in the final samples means it was never destroyed
        gone: raw.samples.at(-1).tick - o.last > 10 * TICKS_PER_SECOND ? gameTime(o.last) : 0,
    }));

    // ---- the full extract ----
    const heroOfEntity = key => {
        const [type, index] = [key.slice(0, key.lastIndexOf(':')), Number(key.slice(key.lastIndexOf(':') + 1))];
        if (type === 'CCitadelPlayerPawn') return raw.pawns[index] ? { hero: heroName(raw.pawns[index].heroId), team: raw.pawns[index].team } : {};
        if (type === 'CCitadelPlayerController') { const c = raw.controllers.find(x => x.index === index); return c ? { hero: heroName(c.heroId) } : {}; }
        return {};
    };
    const entities = Object.fromEntries(Object.keys(raw.rich.timeline).map(key => [key, heroOfEntity(key)]));
    const withoutIdentity = (key, value) => IDENTITY.test(key) ? undefined : typeof value === 'bigint' ? String(value) : value;
    const richExtract = {
        version: RICH_VERSION, id: info.matchId, tickRate: TICKS_PER_SECOND, lastTick: raw.rich.lastTick, seconds: Math.round(raw.rich.lastTick / TICKS_PER_SECOND),
        entities, timeline: raw.rich.timeline, events: raw.rich.events, modifiers: raw.rich.modifiers, messageCounts: raw.rich.counts,
        postMatch: JSON.parse(JSON.stringify(info, withoutIdentity)),
    };

    const output = {
        rich: RICH_VERSION,
        structures, accounts, mapEvents, version: 3, id: info.matchId, duration: info.durationS, started: info.startTime, gameMode: info.gameMode, matchMode: info.matchMode, botDifficulty: info.botDifficulty, winner: TEAM[info.winningTeam] || '',
        heroes, teams, players, events, times, summary, series, gold, damageSources, blocked, units, split, builds, deaths, fights,
        lead, swings, objectives, midBoss, track,
    };
    output.stacks = stacksOf({ modifiers: raw.rich.modifiers, counters: raw.counters, heroOfPawn: pawnHero, toGame: gameTime, nameOf: pretty });
    output.stackCounters = true;                 // the ability-held stacks were looked for, not only the ones shown as effects
    Object.defineProperty(output, 'richExtract', { value: richExtract, enumerable: false });
    return output;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    // the parser logs progress to stdout, so the result goes to a file
    const result = await readReplay(process.argv[2]);
    writeFileSync(process.argv[3], JSON.stringify(result));
    // the full extract can be 150 MB of text: it is compressed here, in the reader's own process, so the website is never frozen by it (the server only moves the finished file)
    if (process.argv[4]) {
        const text = JSON.stringify(result.richExtract);
        const packed = brotliCompressSync(text, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 9, [zlibConstants.BROTLI_PARAM_SIZE_HINT]: text.length } });
        // never hand over a file that does not unpack to the same text: the replay may be gone from Valve by the time anyone notices
        if (brotliDecompressSync(packed).length !== Buffer.byteLength(text)) throw new Error('the compressed extract did not unpack to the same size');
        writeFileSync(process.argv[4], packed);
    }
}
