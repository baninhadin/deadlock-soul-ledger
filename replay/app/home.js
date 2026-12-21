// The front desk (what you see before opening a match) and a player's file.
import { h, panel, face, teamName } from './core.js';
import { finder } from './finder.js';
import { STATUS, ago, dateOf, minutes, result, sidesOf, statusOf } from './format.js';

/** a link that works with the address bar and with the page's own navigation */
export const to = (go, params, attrs, ...children) => h('a', {
    ...attrs, href: '/?' + new URLSearchParams(params),
    onclick: event => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return; event.preventDefault(); go(params); },
}, ...children);

const chip = (status, extra = '') => STATUS[status] && h('span', { class: `chip st-${status} ${extra}`, title: STATUS[status][1] }, STATUS[status][0]);

const time = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const money = n => n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);

/** one match: its number, date, result and both teams; for a player's file also what they played and did in it.
 *  A match whose replay is not read yet shows what the player's history says, and where it is in the queues. */
export function matchCard(item, { go, player, unlock }) {
    const readable = !!item.h, me = item.me, locked = item.status === 'locked';
    const sides = readable ? sidesOf(item) : { teams: {} };
    const top = h('span', { class: 'card-top' }, h('span', {}, `No. ${item.id}`), h('span', {}, [item.started ? dateOf(item.started) : '', readable || item.dur ? minutes(item.dur) : ''].filter(Boolean).join(' \u00b7 ')));
    const myRow = me && h('span', { class: 'card-me' }, face(sides, me.hero), h('b', {}, me.hero), h('span', {}, `${me.kills} / ${me.deaths} / ${me.assists}`),
        me.net ? h('span', { class: 'dim' }, `${money(me.net)} souls`) : '', readable && item.won !== undefined && h('span', { class: `chip ${item.won ? 'result good' : 'result bad'}` }, item.won ? 'Won' : 'Lost'));
    if (readable) {
        const params = player ? { match: item.id, player } : { match: item.id };
        return to(go, params, { class: `card st-${item.status}${me ? (item.won ? ' won' : ' lost') : ''}` }, top, h('strong', { class: 'card-result' }, result(item)),
            h('span', { class: 'card-sides' },
                h('span', { class: `side-faces${item.win === 1 ? ' victor' : ''}` }, ...item.h[0].map(x => face(sides, x))),
                h('span', { class: `side-faces${item.win === 2 ? ' victor' : ''}` }, ...item.h[1].map(x => face(sides, x)))),
            myRow, chip(item.status));
    }
    const label = STATUS[item.status]?.[0] || 'In the queue';
    return h('div', { class: `card st-${item.status}${me ? (item.won ? ' won' : ' lost') : ''}` }, top,
        h('strong', { class: 'card-result' }, me ? (item.won ? 'Won' : 'Lost') : label),
        myRow,
        locked ? h('button', { type: 'button', class: 'unlock', onclick: () => unlock?.(player, { match: item.id }) }, 'Unlock the full report')
            : h('span', { class: 'card-state' }, chip(item.status), item.retry ? h('span', { class: 'dim' }, `Asking again around ${time(item.retry)}`) : item.status === 'expired' ? h('span', { class: 'dim' }, item.reason || '') : ''));
}

function heading(kicker, title, deck) {
    return h('div', { class: 'section-head' }, h('span', { class: 'kicker' }, kicker), h('h2', { class: 'splash' }, title), h('p', { class: 'deck' }, deck));
}

export function landingPage(data, { go, search, pick }) {
    const input = h('input', {
        id: 'find-big', type: 'search', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': 'finder-big-list', 'aria-label': 'Match id or Steam id',
        autocomplete: 'off', spellcheck: 'false', maxlength: '140', placeholder: 'Match id or Steam id',
    });
    const list = h('ul', { id: 'finder-big-list', role: 'listbox', hidden: true });
    finder(input, list, { search, onPick: pick });
    const { counts } = data;
    const legend = ['ready', 'locked', 'keying', 'queued', 'old', 'expired'].map(status => h('li', {}, status === 'ready' ? h('span', { class: 'chip st-ready' }, 'Ready') : chip(status), h('span', {}, status === 'ready' ? 'Fully read from its replay. Every tab works' : STATUS[status][1])));
    return [
        heading('The front desk', 'Find a match or a player', 'Paste a match id, a Steam id or a Steam profile link'),
        h('div', { class: 'desk' },
            h('div', { class: 'finder big' }, input, list),
            h('p', { class: 'dim' }, 'A match id is the number in Deadlock\u2019s match history. A Steam id is the long number in steamcommunity.com/profiles/..., or your account id. A custom Steam name works too: for steamcommunity.com/id/Puppil just type Puppil. Game names are not searched.')),
        panel('Latest editions', h('div', { class: 'cards' }, data.matches.map(m => matchCard(m, { go })))),
        h('div', { class: 'grid cols2' },
            panel('How matches get here',
                h('ol', { class: 'steps' },
                    h('li', {}, h('b', {}, 'A replay is found. '), 'Search for any Steam id. If the site does not have that player yet, add them and the replays of their matches from the last three weeks are collected, as soon as Valve gives out each key.'),
                    h('li', {}, h('b', {}, 'It is read once. '), 'Every fight, soul, item and hit is kept, then the replay itself is deleted.'),
                    h('li', {}, h('b', {}, 'It opens at once. '), 'Search for a match or any player in it and the full report is there.')),
                h('p', { class: 'dim' }, `${counts.read.toLocaleString('en-US')} matches read. ${counts.keys.toLocaleString('en-US')} looking for a key, ${counts.downloads.toLocaleString('en-US')} in the download queue, ${counts.expired.toLocaleString('en-US')} expired.`)),
            panel('What the labels mean', h('ul', { class: 'legend-list' }, legend))),
    ];
}

const SORTS = [['new', 'Newest'], ['kills', 'Most kills'], ['souls', 'Most souls'], ['long', 'Longest']];
const PAGE = 24;

/** the player's form (last ten results) and one row per hero played, from the history of every match, read or not */
function formPanel(p) {
    const mine = p.matches.filter(m => m.me && m.won !== undefined);
    if (mine.length < 3) return '';
    const last = mine.slice(0, 10);
    const rows = new Map();
    for (const m of mine) {
        const r = rows.get(m.me.hero) || { hero: m.me.hero, games: 0, wins: 0, k: 0, d: 0, a: 0, spm: 0, timed: 0 };
        r.games++; r.wins += m.won ? 1 : 0; r.k += m.me.kills; r.d += m.me.deaths; r.a += m.me.assists;
        if (m.me.net && m.dur > 300) { r.spm += m.me.net / (m.dur / 60); r.timed++; }
        rows.set(m.me.hero, r);
    }
    const heroes = [...rows.values()].sort((x, y) => y.games - x.games || y.wins - x.wins);
    const avg = (n, games) => (n / games).toFixed(1);
    const row = r => h('tr', {}, h('th', { scope: 'row' }, h('span', { class: 'hero-cell' }, face({ teams: {} }, r.hero), r.hero)), h('td', {}, r.games),
        h('td', { class: r.wins / r.games >= .5 ? 'good' : 'bad' }, `${Math.round(r.wins / r.games * 100)}%`),
        h('td', {}, `${avg(r.k, r.games)} / ${avg(r.d, r.games)} / ${avg(r.a, r.games)}`), h('td', {}, ((r.k + r.a) / Math.max(1, r.d)).toFixed(2)),
        h('td', {}, r.timed ? Math.round(r.spm / r.timed).toLocaleString('en-US') : '\u2013'));
    const table = shown => h('table', { class: 'hero-table' },
        h('thead', {}, h('tr', {}, ['Hero', 'Games', 'Won', 'Average K / D / A', 'KDA', 'Souls a minute'].map(x => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, shown.map(row)));
    return panel('Form and heroes',
        h('div', { class: 'form-line' }, h('span', { class: 'dim' }, `Last ${last.length}, newest first`),
            h('span', { class: 'form-strip', role: 'img', 'aria-label': last.map(m => m.won ? 'won' : 'lost').join(', ') },
                last.map(m => h('i', { class: m.won ? 'w' : 'l', title: `${m.me.hero}, ${m.me.kills} / ${m.me.deaths} / ${m.me.assists}, ${m.won ? 'won' : 'lost'}` }, m.won ? 'W' : 'L')))),
        table(heroes.slice(0, 6)),
        heroes.length > 6 ? h('details', {}, h('summary', {}, `All ${heroes.length} heroes`), table(heroes.slice(6))) : '',
        h('p', { class: 'dim' }, 'Counted from every match in the last 30 days, including the ones not opened yet. Souls a minute is net worth at the end over the match length.'));
}

export function playerPage(p, ctx) {
    const { go, unlock } = ctx;
    const state = { result: 'all', stage: 'all', hero: '', sort: 'new', limit: PAGE };
    const grid = h('div', { class: 'cards' });
    const filters = h('div', { class: 'chips filters', role: 'group', 'aria-label': 'Filter matches' });
    const more = h('p', { class: 'more-row' });
    const inProgress = new Set(['keying', 'fresh', 'queued', 'working', 'waiting']);
    const heroesIn = [...new Set(p.matches.filter(m => m.me).map(m => m.me.hero))];
    const order = {
        new: () => 0, kills: (a, b) => (b.me?.kills ?? -1) - (a.me?.kills ?? -1), souls: (a, b) => (b.me?.net ?? -1) - (a.me?.net ?? -1), long: (a, b) => (b.dur || 0) - (a.dur || 0),
    };
    const shown = () => p.matches.filter(m => (state.result === 'all' || !m.me || (state.result === 'won') === m.won)
        && (state.stage === 'all' || (state.stage === 'ready' ? !!m.h : state.stage === 'locked' ? m.status === 'locked' : inProgress.has(m.status)))
        && (!state.hero || m.me?.hero === state.hero)).sort(order[state.sort]);
    const paint = () => {
        const all = shown();
        grid.replaceChildren(...all.slice(0, state.limit).map(m => matchCard(m, { go, player: p.id, unlock })));
        more.replaceChildren(...(all.length > state.limit
            ? [h('button', { type: 'button', onclick: () => { state.limit += PAGE; paint(); } }, `Show ${Math.min(PAGE, all.length - state.limit)} more`), h('span', { class: 'dim' }, `${state.limit} of ${all.length} shown`)]
            : all.length ? [h('span', { class: 'dim' }, `${all.length} ${all.length === 1 ? 'match' : 'matches'}`)] : [h('span', { class: 'dim' }, 'No match fits these filters.')]));
        const pill = (group, key, label) => h('button', { type: 'button', 'aria-pressed': String(state[group] === key), onclick: () => { state[group] = key; state.limit = PAGE; paint(); } }, label);
        filters.replaceChildren(
            pill('stage', 'all', 'All'), pill('stage', 'ready', 'Ready'), pill('stage', 'progress', 'In progress'), ...(p.locked ? [pill('stage', 'locked', 'Locked')] : []),
            h('span', { class: 'filter-gap' }),
            pill('result', 'all', 'Any result'), pill('result', 'won', 'Won'), pill('result', 'lost', 'Lost'),
            h('span', { class: 'filter-gap' }),
            h('span', { class: 'dim sort-label' }, 'Sort'), ...SORTS.map(([key, label]) => pill('sort', key, label)),
            h('span', { class: 'filter-gap' }),
            ...heroesIn.slice(0, 10).map(hero => h('button', { type: 'button', 'aria-pressed': String(state.hero === hero), onclick: () => { state.hero = state.hero === hero ? '' : hero; state.limit = PAGE; paint(); } }, hero)));
    };
    paint();
    // the record: the last 30 days from the player's own history when there is one, else what has been read
    const r = p.recent || (p.games ? { games: p.games, wins: p.wins, last: p.last, top: p.top } : null);
    const stat = (value, label, sub) => h('div', { class: 'stat' }, h('b', {}, value), h('span', {}, label), sub && h('i', {}, sub));
    const ready = p.matches.filter(m => m.h).length;
    return [
        heading('Player file', p.name || `Player ${p.id}`, `Steam id ${p.id}`),
        r ? h('div', { class: 'stat-grid' },
            stat(r.games, p.recent ? 'Matches, last 30 days' : (r.games === 1 ? 'Match on file' : 'Matches on file'), `${r.wins} won, ${r.games - r.wins} lost`),
            stat(`${Math.round(r.wins / r.games * 100)}%`, 'Win rate'),
            stat(ago(r.last), 'Last played', dateOf(r.last)),
            h('div', { class: 'stat top-heroes' }, h('span', {}, 'Most played'), h('div', { class: 'top-list' }, r.top.map(([hero, n]) => h('span', {}, face({ teams: {} }, hero), h('b', {}, hero), h('i', {}, `${n}`)))))) : '',
        p.visitor ? queuePanel(p, ready, unlock) : '',
        formPanel(p),
        panel('Matches', filters, p.matches.length ? grid : h('p', { class: 'dim' }, 'No recent matches. Valve keeps replays for about 30 days.'), more,
            p.locked ? h('p', { class: 'dim' }, 'Locked matches are known from the player\u2019s history. Unlocking one puts it in the queue, and it opens here when its replay has been read.') : ''),
    ];
}

/** the two queues, in plain view while something is happening; one quiet line when everything is done */
function queuePanel(p, ready, unlock) {
    const { keys, downloads } = p.queues, busy = p.tracking === 'matches' || p.tracking === 'history';
    const unlockRow = p.locked ? h('div', { class: 'unlock-row' },
        h('button', { type: 'button', class: 'unlock big', disabled: !p.canUnlock, onclick: () => unlock(p.id, { count: 12 }) }, p.canUnlock ? `Unlock the next ${Math.min(12, p.canUnlock)}` : 'Unlock limit reached'),
        h('span', { class: 'dim' }, `${p.locked} locked. A player can have 60 matches unlocked in all.`)) : '';
    if (!busy && !p.working && !keys && !downloads) return panel(null, h('p', { class: 'collecting still', role: 'status' }, `All caught up. ${ready} ${ready === 1 ? 'match is' : 'matches are'} ready.`), unlockRow);
    const now = p.working ? `${p.working.phase === 'reading' ? 'Reading' : 'Downloading'} match No. ${p.working.id} now` : busy ? 'Waiting for the next turn' : 'Nothing in progress';
    return panel('Collecting', h('div', { class: 'queues' },
        h('div', { class: 'queue' }, h('b', {}, p.tracking === 'history' ? '\u2026' : keys), h('span', {}, 'Looking for a key'), h('i', {}, 'Asked for the replay key. New matches can take a few minutes to appear')),
        h('div', { class: 'queue' }, h('b', {}, p.tracking === 'history' ? '\u2026' : downloads), h('span', {}, 'In the download queue'), h('i', {}, 'Key found, waiting for a turn. One at a time, the site\u2019s own players first')),
        h('div', { class: 'queue' }, h('b', {}, ready), h('span', {}, 'Ready'), h('i', {}, 'Fully read. Open them below'))),
        h('p', { class: 'collecting still', role: 'status' }, busy ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : '', now + (busy ? '. This page checks again by itself.' : '.')),
        unlockRow);
}

/** the page for a player or match nobody has */
export const missing = (text, { go }) => [heading('Not in the archive', 'Nothing here yet', text), h('p', { class: 'center' }, to(go, {}, { class: 'back' }, 'Back to the front desk'))];
