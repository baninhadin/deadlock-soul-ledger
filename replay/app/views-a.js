import { soulWeb } from './soulweb.js';
import { SCOPE, MODES, counted, breakdownPanel } from './scope.js';
import { takenPanels } from './taken.js';
import { KINDS, h, s, panel, table, bars, legend, toggle, choice, loadSlice, clocks, mitigation, lineChart, tip, num, short, signed, pct, clock, total, hero, side, color, teamName, face, icon, named, donut, tint, heroArt, nice } from './core.js';

const rank = (m, focus, key) => 1 + m.heroes.filter(x => (m.summary[x][key] || 0) > (m.summary[focus][key] || 0)).length;
const most = counts => Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
const count = list => list.reduce((acc, k) => (acc[k] = (acc[k] || 0) + 1, acc), {});

/** Damage one hero did to heroes, by source. Rollup rows are the game's gun/spirit/melee totals, so skip them. */
export const sources = (m, name, type = 'Damage') => m.damageSources[name].filter(x => x.type === type && !x.rollup);

function dealt(m, from, to) {
    return sources(m, from).reduce((n, x) => n + (x.targets[to] || 0), 0);
}

function soulNet(m, name) {
    let got = 0, gave = 0;
    for (const e of m.events) {
        if (e.from === e.to) continue;
        if (e.to === name) got += e.souls;
        if (e.from === name) gave += e.souls;
    }
    return { got, gave, net: got - gave };
}

export function leadPanel(m) {
    const points = m.lead;
    const marks = m.swings.map(w => {
        const during = m.events.filter(e => e.type === 'kill' && e.t >= w.start && e.t <= w.end);
        const lost = m.objectives.filter(o => o.t >= w.start && o.t <= w.end);
        return {
            x: w.end, y: points.find(p => p[0] >= w.end)?.[1] ?? 0, color: w.change > 0 ? 'var(--t1)' : 'var(--t2)',
            label: [`${clock(w.start)} to ${clock(w.end)}: ${short(Math.abs(w.change))} swing to ${teamName(w.change > 0 ? 'team_1' : 'team_2')}`,
                ...during.map(e => `${e.to} killed ${e.from}`), ...lost.map(o => `${teamName(o.team)} lost ${o.name}`)].join('\n'),
        };
    });
    return panel('The tide of the night',
        lineChart([{ label: 'Lead', color: 'var(--text)', points }], { marks, height: 220, lead: true }),
        h('p', { class: 'dim' }, 'Above zero: Hidden King ahead. Below: Archmother. Circles are the five biggest one-minute swings; point at one to see what happened.'));
}

const BOARD = {
    basics: [['Souls', 'netWorth'], ['Kills', 'kills'], ['Deaths', 'deaths'], ['Assists', 'assists'], ['Hero dmg', 'playerDamage'], ['Obj dmg', 'bossDamage'], ['Healing', 'playerHealing'], ['Level', 'level']],
    combat: [['Accuracy', 'accuracy', pct], ['Headshot', 'headshotRate', pct], ['Gun kills', 'bulletKills'], ['Melee kills', 'meleeKills'], ['Ability kills', 'abilityKills'], ['Headshot kills', 'headshotKills'], ['Shots hit', 'shotsHit']],
    tanking: [['Taken', 'playerDamageTaken'], ['Mitigated', 'damageMitigated'], ['Absorbed', 'damageAbsorbed'], ['Self heal', 'selfHealing'], ['Max health', 'maxHealth']],
    support: [['Ally heal', 'teammateHealing'], ['Ally barrier', 'teammateBarriering'], ['Heal prevented', 'healPrevented'], ['Self barrier', 'playerBarriering']],
    farm: [['Last hits', 'lastHits'], ['Denies', 'denies'], ['Lane creeps', 'creepKills'], ['Neutral camps', 'neutralKills'], ['Souls/min', 'spm'], ['Lost on death', 'goldDeathLoss'], ['Weapon %', 'weaponPower'], ['Spirit power', 'techPower']],
};

/** Aim against enemy heroes, parries and how often each hero was hit, from the stats the game kept itself (full extract only). */
function aimPanel(m, focus) {
    const box = h('div', {});
    if (!m.rich) return box;
    loadSlice(m, 'combat').then(combat => {
        if (!combat || !box.isConnected) return;
        const get = (x, name) => combat.custom[x]?.[name] || 0;
        const parries = (combat.parries || []).map(([at, by, on]) => ({ at, by: combat.heroes[by], on: combat.heroes[on] }));
        const rows = m.heroes.filter(x => combat.custom[x]).map(x => {
            const shots = get(x, 'Enemy Hero Accuracy##Shots'), hits = get(x, 'Enemy Hero Accuracy##Hits'), heads = get(x, 'Enemy Hero Accuracy##Headshots');
            const takenShots = get(x, 'Enemy Hero Accuracy - Incoming##Shots'), takenHits = get(x, 'Enemy Hero Accuracy - Incoming##Hits');
            return { x, shots, hits, heads, rate: shots ? hits / shots : 0, headRate: hits ? heads / hits : 0, takenRate: takenShots ? takenHits / takenShots : 0,
                parry: get(x, 'Parry Success'), parryMiss: get(x, 'Parry Miss'), gotParried: parries.filter(p => p.on === x).length };
        });
        if (!rows.length) return;
        const columns = [
            { label: 'Hero', value: r => r.x, cell: r => hero(m, r.x) },
            { label: 'Shots at heroes', value: r => r.shots, format: num },
            { label: 'Hits', value: r => r.hits, format: num },
            { label: 'Hit %', value: r => r.rate, format: pct, best: true },
            { label: 'Headshots', value: r => r.heads, format: num },
            { label: 'Headshot %', value: r => r.headRate, format: pct, best: true },
            { label: 'Hit by enemies %', value: r => r.takenRate, format: pct },
            { label: 'Parries', value: r => r.parry, format: num },
            { label: 'Parries missed', value: r => r.parryMiss, format: num },
            { label: 'Got parried', value: r => r.gotParried, format: num },
        ];
        box.replaceChildren(panel('Aim against enemy heroes', table('aim', columns, rows, { rowClass: r => r.x === focus ? 'focus' : undefined }),
            h('p', { class: 'dim' }, 'Only shots at enemy heroes count here, so creeps, walls and the boss are left out. That is why these hit rates are lower than the plain accuracy above, which counts every target.')),
            parries.length ? panel('Who parried whom', h('div', { class: 'list' }, parries.map(p => h('div', { class: 'row' }, h('time', {}, clock(clocks(m).toGame(p.at))), hero(m, p.by), 'parried', hero(m, p.on)))),
                h('p', { class: 'dim' }, 'Read from the stun a parried hero gets. It does not catch every parry the game counts: the Parries column is the full number.')) : '');
    });
    return box;
}

export function scoreboard(m, focus) {
    const group = choice('board', 'basics');
    const mode = choice('count', 'game');
    const value = (row, key) => key === 'spm' ? m.summary[row].netWorth / (m.duration / 60) : m.summary[row][key] || 0;
    const columns = [
        { label: 'Hero', value: x => x, cell: x => [hero(m, x), h('span', { class: 'dim' }, '  ' + (m.players[x] || ''))] },
        // "In game" shows the post-match screen's figures and says under each heading what they count; the other choices recount them
        ...BOARD[group].map(([label, key, format]) => {
            const of = x => counted(m, x, key, mode, value(x, key));
            return { label: mode === 'game' && SCOPE[key] ? `${label}\n${SCOPE[key]}` : label, value: x => of(x)?.v ?? -1, best: !['deaths', 'goldDeathLoss'].includes(key),
                cell: x => {
                    const shown = of(x);
                    if (!shown) return h('span', { class: 'dim', title: 'Nothing of this kind' }, '\u2013');
                    const players = counted(m, x, key, 'players', value(x, key)), others = counted(m, x, key, 'others', value(x, key));
                    const text = v => (format || num)(v);
                    return h('span', { title: players && others ? `Players ${text(players.v)}, others ${text(others.v)}` : undefined }, `${shown.about ? '\u2248' : ''}${text(shown.v)}`);
                } };
        }),
    ];
    const order = [...m.heroes].sort((a, b) => m.teams[a].localeCompare(m.teams[b]) || m.summary[b].netWorth - m.summary[a].netWorth);
    return [
        toggle('board', [['basics', 'Basics'], ['combat', 'Combat'], ['tanking', 'Tanking'], ['support', 'Support'], ['farm', 'Farm']], 'basics'),
        h('div', { class: 'count-switch' }, h('span', {}, 'Count'), toggle('count', MODES, 'game')),
        h('p', { class: 'dim count-help' }, ({
            game: 'In game: the numbers exactly as the game\u2019s own end-of-match screen shows them. Each column counts something different (kills are players only, mitigated includes everything), and the small tag under a column name says which.',
            players: 'Players: only what happened between heroes. Damage to and from enemy heroes, kills of heroes, souls from kills.',
            others: 'Others: only what involved everything that is not a hero: troopers, neutral camps, bosses and buildings.',
            all: 'Everything: heroes and everything else added together, so every column counts the same way. This will not match the game\u2019s screen, which mixes the two.',
        })[choice('count', 'game')]),
        panel(null, table('board-' + group, columns, order, { rowClass: x => x === focus ? 'focus' : undefined })),
        h('p', { class: 'dim' }, 'Bold is the best in the lobby. Click a column name to sort.'),
        breakdownPanel(m, focus),
        group === 'combat' ? aimPanel(m, focus) : null,
    ];
}

export function souls(m, focus) {
    const filter = choice('soulFilter', 'all');
    const shown = m.events.filter(e => filter === 'all' || e.type === filter);
    const sum = test => shown.filter(test).reduce((n, e) => n + e.souls, 0);
    const order = [...m.heroes].sort((a, b) => m.teams[a].localeCompare(m.teams[b]) || a.localeCompare(b));
    // total, then in brackets without what moved between teammates
    const enemies = e => m.teams[e.from] !== m.teams[e.to];
    const both = test => {
        const all = sum(e => test(e) && e.from !== e.to), foes = sum(e => test(e) && e.from !== e.to && enemies(e));
        return all === foes ? num(all) : `${num(all)} (${num(foes)})`;
    };
    const peak = Math.max(1, ...order.flatMap(to => order.map(from => from === to ? 0 : sum(e => e.to === to && e.from === from))));
    const matrix = h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'took ↓ from →'), order.map(x => h('th', { title: x }, face(m, x))), h('th', {}, 'Took'))),
        h('tbody', {}, order.map(to => h('tr', { class: to === focus ? 'focus' : undefined }, h('td', {}, hero(m, to)),
            order.map(from => {
                const v = sum(e => e.to === to && e.from === from);
                return h('td', v && from !== to ? { class: 'heat', style: `--heat:${v / peak};--heat-color:${color(m, to)}` } : { class: 'dim' }, v ? num(v) : '');
            }),
            h('td', {}, both(e => e.to === to)))),
        h('tr', {}, h('td', { class: 'dim' }, 'Gave'), order.map(from => h('td', {}, both(e => e.from === from))), h('td', {})))));
    const stats = order.map(x => {
        const part = (key, type) => sum(e => e[key] === x && e.from !== e.to && e.type === type);
        const row = { x, gotKill: part('to', 'kill'), gotBag: part('to', 'bag'), gaveKill: part('from', 'kill'), gaveBag: part('from', 'bag'),
            saved: sum(e => e.type === 'bag' && e.to !== e.from && e.from === x && m.teams[e.to] === m.teams[x]) };
        row.net = row.gotKill + row.gotBag - row.gaveKill - row.gaveBag;
        row.took = row.gotKill + row.gotBag;
        row.gave = row.gaveKill + row.gaveBag;
        return row;
    });
    const col = (label, key, format = num) => ({ label, value: r => r[key], format });
    const bags = m.events.filter(e => e.type === 'bag' && (e.from === focus || e.to === focus));
    return [
        toggle('soulFilter', [['all', 'Kills + bags'], ['kill', 'Kills only'], ['bag', 'Soul bags only']], 'all'),
        soulWeb(m, focus, shown),
        h('div', { style: 'height:16px' }),
        panel('Every pair in numbers', h('p', { class: 'dim' }, 'Where some of a total moved between teammates, the enemies-only figure follows in brackets.'), h('div', { class: 'pairs' }, matrix)),
        h('div', { class: 'grid', style: 'margin-top:14px' },
            panel('Per hero', table('flow', [{ label: 'Hero', value: r => r.x, cell: r => hero(m, r.x) }, col('Took: kills', 'gotKill'), col('Took: bags', 'gotBag'),
                { label: 'Took', value: r => r.took, format: () => '', cell: r => both(e => e.to === r.x) }, col('Gave: kills', 'gaveKill'), col('Gave: bags', 'gaveBag'),
                { label: 'Gave', value: r => r.gave, cell: r => both(e => e.from === r.x) }, col('Saved by team', 'saved'), col('Net', 'net', signed)], stats, { rowClass: r => r.x === focus ? 'focus' : undefined })),
            panel(`${focus}'s soul bags`, bags.length ? h('div', { class: 'list' }, bags.map(e => h('div', { class: 'row' }, h('time', {}, clock(e.t)),
                e.from === focus
                    ? [hero(m, e.to), m.teams[e.to] === m.teams[focus] ? 'saved the bag' : 'stole the bag', h('b', {}, num(e.souls))]
                    : [`${focus} took the bag of`, hero(m, e.from), h('b', {}, num(e.souls))]))) : h('p', { class: 'dim' }, 'No bags involving this hero.'))),
        h('p', { class: 'dim' }, 'Assisters’ shares of a kill are not included.'),
    ];
}

const DAMAGE_TYPES = [['Damage', 'Damage'], ['Taken', 'Damage taken'], ['Healing', 'Healing'], ['Mitigated', 'Mitigated'], ['CrowdControl', 'Crowd control'], ['HealPrevented', 'Heal prevented'], ['LethalDamage', 'Killing damage']];

/** What built up over the match: every hero's permanent stacks, at ten-minute marks, and a step line for the chosen hero. */
function stacksPanel(m, focus) {
    const rows = m.heroes.flatMap(x => (m.stacks?.[x] || []).map(entry => ({ x, ...entry }))).sort((a, b) => (b.x === focus) - (a.x === focus));
    const unread = m.stacks && !m.stackCounters ? m.heroes.filter(x => ['Bebop', 'Mina', 'Mo & Krill', 'Violet'].includes(x)) : [];
    if (!rows.length && !unread.length) return '';
    const end = Math.max(m.duration, ...rows.map(r => r.points.at(-1)[0]));
    const at = (r, t) => r.points.reduce((value, p) => p[0] <= t ? p[1] : value, 0);
    const marks = Array.from({ length: Math.floor((m.duration - 1) / 600) }, (_, i) => (i + 1) * 600);
    const mine = rows.filter(r => r.x === focus);
    const tones = ['var(--gun)', 'var(--spirit)', 'var(--melee)', 'var(--text)'];
    const lines = mine.map((r, i) => ({ label: `${r.name}: ${r.unit}`, color: tones[i % tones.length], width: 2.4,
        points: [[0, 0], ...r.points.flatMap(([t, v], n) => [[t, n ? r.points[n - 1][1] : 0], [t, v]]), [end, r.points.at(-1)[1]]] }));
    return panel('Stacks built up over the match',
        rows.length ? table('stacks', [
            { label: 'Hero and what stacks', value: r => r.x, cell: r => [hero(m, r.x), h('span', { class: 'dim' }, `${r.name}: ${r.unit}`)] },
            ...marks.map(t => ({ label: clock(t), value: r => at(r, t), format: num })),
            { label: 'End', value: r => at(r, end), format: num },
        ], rows, { rowClass: r => r.x === focus ? 'focus' : undefined }) : h('p', { class: 'dim' }, 'No stacks were seen in this match.'),
        lines.length ? [lineChart(lines, { height: 200, zero: true }), legend(lines.map(l => [l.label, l.color]))] : '',
        unread.length ? h('p', { class: 'dim' }, `This match was read before ability stacks were kept, so ${unread.join(' and ')} may be missing some.`) : '');
}

/** Damage to enemy heroes over time, split into gun, spirit and melee: one point per 20 seconds, from every hit in the match. */
function damageOverTime(m, focus) {
    const box = h('div', {});
    if (!m.rich) return box;
    loadSlice(m, 'damage').then(hits => {
        if (!hits || !box.isConnected) return;
        const me = hits.heroes.indexOf(focus);
        if (me < 0) return;
        const STEP = 20, { toGame } = clocks(m), buckets = Math.ceil((toGame(hits.seconds) + 1) / STEP);
        const made = [0, 1, 2].map(() => new Array(buckets).fill(0)), took = new Array(buckets).fill(0);
        for (let i = 0; i < hits.t.length; i++) {
            const a = hits.a[i], v = hits.v[i];
            if (a < 0 || v < 0 || hits.team[hits.heroes[a]] === hits.team[hits.heroes[v]]) continue;
            const slot = Math.min(buckets - 1, Math.floor(Math.max(0, toGame(hits.t[i])) / STEP));
            if (a === me) made[hits.k[i]][slot] += hits.d[i];
            if (v === me) took[slot] += hits.d[i];
        }
        const line = (label, color, values, extra = {}) => ({ label, color, points: values.map((v, i) => [i * STEP, v]), width: 2.2, ...extra });
        const lines = [line('Gun', 'var(--gun)', made[0]), line('Spirit', 'var(--spirit)', made[1]), line('Melee', 'var(--melee)', made[2]), line('Damage taken', 'var(--dim)', took, { width: 1.6, opacity: .7 })];
        box.replaceChildren(panel(`${focus}: damage to heroes over time`, lineChart(lines, { height: 260, zero: true }),
            legend([['Gun', 'var(--gun)'], ['Spirit', 'var(--spirit)'], ['Melee', 'var(--melee)'], ['Damage taken', 'var(--dim)']]),
            h('p', { class: 'dim' }, `Damage in each ${STEP} seconds of the match, from every hit in the replay. Only hits on enemy heroes.`)));
    });
    return box;
}

export function damage(m, focus) {
    const type = choice('damageType', 'Damage');
    const enemies = m.heroes.filter(x => m.teams[x] !== m.teams[focus]);
    const mine = sources(m, focus, type).map(x => ({ name: x.source, v: total(x.targets) }));
    const merged = Object.entries(mine.reduce((a, x) => (a[x.name] = (a[x.name] || 0) + x.v, a), {})).sort((a, b) => b[1] - a[1]);
    const whole = merged.reduce((n, [, v]) => n + v, 0) || 1;
    const list = entries => entries.length ? bars(entries) : h('p', { class: 'dim' }, 'Nothing recorded.');
    const pair = enemies.map(x => ({ x, out: dealt(m, focus, x), back: dealt(m, x, focus) })).sort((a, b) => b.out + b.back - a.out - a.back);
    const top = Math.max(1, ...pair.flatMap(p => [p.out, p.back]));
    const lobby = [...m.heroes].sort((a, b) => total(m.split[b]) - total(m.split[a]));
    // what holds for the whole tab, whatever the sub-tab: trading with each enemy and the gun/spirit/melee split
    const trading = h('div', { class: 'grid cols2' },
        panel('Trading with each enemy',
            h('h3', {}, `${focus} dealt`), bars([...pair].sort((x, y) => y.out - x.out).map(p => ({ label: hero(m, p.x), parts: [[p.out, color(m, p.x)]], text: short(p.out) })), top),
            h('h3', { style: 'margin-top:14px' }, `Dealt to ${focus}`), bars([...pair].sort((x, y) => y.back - x.back).map(p => ({ label: hero(m, p.x), parts: [[p.back, color(m, p.x)]], text: short(p.back) })), top)),
        panel('Gun, spirit and melee across the lobby', bars(lobby.map(x => ({
            label: hero(m, x), parts: KINDS.map(([key, , c]) => [m.split[x][key], c]), text: short(total(m.split[x])),
            title: KINDS.map(([key, label]) => `${label}: ${num(m.split[x][key])}`).join('\n'),
        }))), legend(KINDS.map(([, label, c]) => [label, c]))));
    const overview = h('div', { class: 'grid' }, trading, stacksPanel(m, focus));
    // the same block sits above the sub-tab bar on every sub-tab, so the bar does not move when you switch
    if (type === 'Taken') return [overview, toggle('damageType', DAMAGE_TYPES, 'Damage'), h('p', { class: 'dim' }, `Everything that hurt ${focus}: enemy heroes by ability, then troopers, camps, towers and bosses.`), takenPanels(m, focus)];
    if (type === 'Mitigated') {
        // the matrix records the blocker as the "dealer" and whoever attacked as the "target"
        const blocked = mitigation(m, focus);
        const how = Object.entries(blocked.list);
        const what = m.damageSources[focus].filter(x => x.type === 'Mitigated' && !x.rollup)
            .flatMap(x => Object.entries(x.targets).map(([who, v]) => ({ who, name: x.source, v }))).sort((a, b) => b.v - a.v).slice(0, 15);
        const sum = blocked.sum || 1;
        return [
            overview,
            toggle('damageType', DAMAGE_TYPES, 'Damage'),
            h('div', { class: 'grid cols2' },
                panel(`How ${focus} blocked ${short(blocked.sum)} damage`, how.length ? bars(how.map(([name, v]) => { const mine = Math.min(v, blocked.players[name] || 0); return { label: named(name, icon(name)), parts: [[mine, color(m, focus)], [v - mine, 'var(--dim)']], text: `${short(v)}  ${pct(v / sum)}`, title: `${nice(name)}: ${num(mine)} from players, ${num(v - mine)} from others` }; }))
                    : h('p', { class: 'dim' }, 'Nothing was blocked.'),
                    h('p', { class: 'dim' }, blocked.complete ? 'Coloured is damage from players, grey from troopers, camps and bosses. Together they are the box score\u2019s Mitigated. Resists are listed by kind, ability armor by ability name.' : 'This older match only records what was blocked from players.')),
                panel('Which attacks were blocked', bars(what.map(x => ({ label: h('span', { class: 'lbl' }, face(m, x.who), icon(x.name), nice(x.name)), parts: [[x.v, color(m, x.who)]], text: short(x.v) }))))),
        ];
    }
    return [
        overview,
        toggle('damageType', DAMAGE_TYPES, 'Damage'),
        panel(`${focus}: by source, ${type === 'Damage' || type === 'LethalDamage' ? 'against players only' : 'players only'}`, list(merged.map(([name, v]) => ({ label: named(name, icon(name)), parts: [[v, color(m, focus)]], text: `${short(v)}  ${pct(v / whole)}` })))),
        type === 'Damage' ? damageOverTime(m, focus) : null,
    ];
}
