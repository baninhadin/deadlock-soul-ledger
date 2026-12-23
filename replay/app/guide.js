// A map of the match page for people who do not know the newspaper names: which tab holds what, and a small "where is this stat" search.
// Every entry names the tab (view), the choice to switch on inside it (ui) and the heading to scroll to (find).
import { h } from './core.js';

/** the tabs in four groups, each with a plain sentence for what is inside */
export const GROUPS = [
    ['Overview', ['front', 'you', 'scoreboard', 'friends']],
    ['Fights', ['fights', 'deaths', 'damage', 'team']],
    ['Money', ['souls', 'graphs', 'builds']],
    ['Map', ['story', 'map', 'lanes']],
];
export const HINTS = {
    front: 'The match at a glance: score, MVP and the big swings',
    you: 'How the chosen hero did, written out in plain sentences',
    scoreboard: 'Every hero in one table: kills, souls, damage, healing, accuracy',
    friends: 'Your friends\u2019 totals across every match',
    fights: 'Each team fight: who joined, who won, how much damage',
    deaths: 'Every death: what killed the hero, where, and who was nearby',
    damage: 'Damage by weapon and ability, damage taken, healing, blocked and stacks',
    team: 'Who played and killed together',
    souls: 'Who gave souls to whom, through kills and soul bags',
    graphs: 'Net worth, damage and other stats over time, and where souls came from',
    builds: 'The items bought, in order',
    story: 'The match replayed on the map, with a stat table beside it',
    map: 'Where every death happened, and where each hero spent time',
    lanes: 'How the three lanes stood early in the match',
};

// words: what someone might type. name: the stat as it is shown. view/ui/find: where it lives.
const STATS = [
    ['souls net worth networth money', 'Souls (net worth)', 'scoreboard', { board: 'basics' }, '', 'Box score, Basics'],
    ['kills deaths assists kda', 'Kills, deaths, assists', 'scoreboard', { board: 'basics' }, '', 'Box score, Basics'],
    ['hero damage damage dealt', 'Hero damage', 'scoreboard', { board: 'basics' }, '', 'Box score, Basics'],
    ['objective damage boss tower guardian walker', 'Objective damage', 'scoreboard', { board: 'basics' }, '', 'Box score, Basics'],
    ['healing heal', 'Healing', 'scoreboard', { board: 'basics' }, '', 'Box score, Basics'],
    ['level', 'Level', 'scoreboard', { board: 'basics' }, '', 'Box score, Basics'],
    ['accuracy aim shots hit headshot headshots', 'Accuracy and headshots', 'scoreboard', { board: 'combat' }, 'Aim against enemy heroes', 'Box score, Combat'],
    ['gun melee ability kills', 'Kills by gun, melee and ability', 'scoreboard', { board: 'combat' }, '', 'Box score, Combat'],
    ['parry parries parried', 'Parries', 'scoreboard', { board: 'combat' }, 'Who parried whom', 'Box score, Combat'],
    ['damage taken mitigated absorbed self heal max health tank tanking', 'Damage taken, mitigated and absorbed', 'scoreboard', { board: 'tanking' }, '', 'Box score, Tanking'],
    ['ally heal barrier heal prevented support', 'Ally healing and barriers', 'scoreboard', { board: 'support' }, '', 'Box score, Support'],
    ['last hits denies creeps neutrals souls per minute spm farm weapon spirit power', 'Farm: last hits, denies, creeps, souls per minute', 'scoreboard', { board: 'farm' }, '', 'Box score, Farm'],
    ['lost on death death penalty souls lost', 'Souls lost on death', 'scoreboard', { board: 'farm' }, '', 'Box score, Farm'],
    ['mvp most valuable player', 'The MVP count', 'front', {}, 'The MVP count', 'Front page'],
    ['lead tide swing swings advantage', 'Team lead over time', 'front', {}, 'The tide of the night', 'Front page'],
    ['damage by weapon ability source', 'Damage by weapon and ability', 'damage', { damageType: 'Damage' }, '', 'Ballistics'],
    ['damage taken hurt by', 'Damage taken, by enemy and ability', 'damage', { damageType: 'Taken' }, '', 'Ballistics, Damage taken'],
    ['crowd control stun slow silence root cc', 'Crowd control', 'damage', { damageType: 'CrowdControl' }, '', 'Ballistics, Crowd control'],
    ['blocked block mitigated', 'Damage blocked', 'damage', { damageType: 'Mitigated' }, '', 'Ballistics, Mitigated'],
    ['heal prevented anti heal', 'Heal prevented', 'damage', { damageType: 'HealPrevented' }, '', 'Ballistics, Heal prevented'],
    ['killing damage lethal last hit finishing', 'Killing damage', 'damage', { damageType: 'LethalDamage' }, '', 'Ballistics, Killing damage'],
    ['trading each enemy versus matchup', 'Damage traded with each enemy', 'damage', { damageType: 'Damage' }, 'Trading with each enemy', 'Ballistics'],
    ['stacks stack bebop bomb vindicta trophy collector', 'Stacks built up (bombs, trophies and so on)', 'damage', { damageType: 'Damage' }, 'Stacks built up', 'Ballistics'],
    ['damage over time', 'Damage to heroes over time', 'damage', { damageType: 'Damage' }, 'damage to heroes over time', 'Ballistics'],
    ['who gave souls whom feed feeding soul bag bags', 'Who gave souls to whom', 'souls', {}, '', 'Money trail'],
    ['soul web pairs pair', 'Soul web and every pair', 'souls', {}, 'Every pair in numbers', 'Money trail'],
    ['net worth over time chart graph', 'Net worth over time', 'graphs', { metric: 'netWorth' }, '', 'Finance'],
    ['souls per minute net worth change per minute', 'Net worth change per minute', 'graphs', { metric: 'netWorth', rate: 'minute' }, '', 'Finance, Per minute'],
    ['soul source sources treasure rift urn bosses buildings mid boss camps neutrals neutral camps sinner sinners sacrifice soul bags lane creeps troopers where souls came from', 'Where souls came from', 'graphs', { metric: 'netWorth' }, 'What each soul source is', 'Finance'],
    ['hero damage over time', 'Hero damage over time', 'graphs', { metric: 'playerDamage' }, '', 'Finance'],
    ['damage taken over time', 'Damage taken over time', 'graphs', { metric: 'playerDamageTaken' }, '', 'Finance'],
    ['objective damage over time', 'Objective damage over time', 'graphs', { metric: 'bossDamage' }, '', 'Finance'],
    ['healing over time', 'Healing over time', 'graphs', { metric: 'playerHealing' }, '', 'Finance'],
    ['denies lane creeps neutrals over time farm', 'Denies, lane creeps and neutral camps over time', 'graphs', { metric: 'denies' }, '', 'Finance'],
    ['items bought build shop timeline purchases', 'Items bought, in order', 'builds', {}, 'Items, in buying order', 'Shopping'],
    ['deaths died killed by who killed', 'Every death and what caused it', 'deaths', {}, 'What hit', 'Obituaries'],
    ['team fight fights teamfight', 'Team fights', 'fights', {}, '', 'War report'],
    ['partners play together assists with', 'Who killed together', 'team', {}, 'Who', 'Underworld'],
    ['lanes lane streets nine minutes', 'The lanes early on', 'lanes', {}, '', 'Streets'],
    ['map position where died heat time on the map', 'Where deaths happened and time on the map', 'map', {}, '', 'Crime map'],
    ['replay playback watch moment follow buffs speed', 'The match replayed on the map', 'story', {}, '', 'Follow the souls'],
    ['friends roster totals', 'Friends\u2019 totals', 'friends', {}, '', 'Friends'],
].map(([words, name, view, ui, find, where]) => ({ words, name, view, ui, find, where }));

/** the stats that match what was typed: every typed word must appear somewhere in the entry */
export function findStats(text) {
    const tokens = text.toLowerCase().split(/[^a-z0-9%]+/).filter(Boolean);
    if (!tokens.length) return [];
    return STATS.map(e => {
        const hay = `${e.name} ${e.words}`.toLowerCase();
        if (!tokens.every(t => hay.includes(t))) return null;
        const starts = tokens.filter(t => e.name.toLowerCase().split(/\W+/).some(w => w.startsWith(t))).length;
        return [e, starts];
    }).filter(Boolean).sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 7);
}

/** after the tab has drawn: bring the named heading into view and flash it (the tab may still be loading) */
export function reveal(find, tries = 30) {
    if (!find) return;
    const heading = [...document.querySelectorAll('#view h2, #view h3')].find(x => x.textContent.includes(find));
    if (heading) { heading.scrollIntoView({ block: 'center', behavior: 'smooth' }); const box = heading.closest('section') || heading; box.classList.add('flash'); setTimeout(() => box.classList.remove('flash'), 2200); }
    else if (tries) setTimeout(() => reveal(find, tries - 1), 100);
}

/** the "where is this stat" box: `open(entry)` is called with the one picked */
export function statFinder(input, list, open) {
    let items = [], active = -1;
    const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); };
    const mark = i => { active = i; [...list.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === i))); };
    const pick = e => { close(); input.value = ''; open(e); };
    const paint = () => {
        list.replaceChildren(...(items.length
            ? items.map(e => h('li', { role: 'option', 'aria-selected': 'false', onmousedown: ev => { ev.preventDefault(); pick(e); } },
                h('span', { class: 'f-text' }, h('strong', {}, e.name), h('span', {}, `Found in ${e.where}`))))
            : [h('li', { class: 'finder-note', role: 'presentation' }, 'No stat like that. Try a word such as parries, accuracy, souls, healing or items.')]));
        list.hidden = false; input.setAttribute('aria-expanded', 'true');
    };
    input.addEventListener('input', () => { const text = input.value.trim(); if (!text) { close(); return; } items = findStats(text); active = -1; paint(); if (items.length) mark(0); });
    input.addEventListener('keydown', ev => {
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { if (!items.length || list.hidden) return; ev.preventDefault(); mark((active + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length); }
        else if (ev.key === 'Enter') { if (!list.hidden && items.length) { ev.preventDefault(); pick(items[Math.max(0, active)]); } }
        else if (ev.key === 'Escape') close();
    });
    input.addEventListener('blur', () => setTimeout(close, 150));
}
