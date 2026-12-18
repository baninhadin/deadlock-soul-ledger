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

/** one match: its number, date, result and both teams; for a player's file also what they played and did in it */
export function matchCard(item, { go, player }) {
    item = { ...item, status: statusOf(item) };
    const params = player ? { match: item.id, player } : { match: item.id };
    const readable = !!item.h;
    const sides = readable && sidesOf(item);
    const me = item.me;
    return to(go, params, { class: `card st-${item.status}${me ? (item.won ? ' won' : ' lost') : ''}` },
        h('span', { class: 'card-top' }, h('span', {}, `No. ${item.id}`), h('span', {}, [item.started ? dateOf(item.started) : '', readable ? minutes(item.dur) : ''].filter(Boolean).join(' · '))),
        readable ? h('strong', { class: 'card-result' }, result(item)) : h('strong', { class: 'card-result' }, STATUS[item.status]?.[0] || 'Waiting for a key'),
        readable
            ? h('span', { class: 'card-sides' },
                h('span', { class: `side-faces${item.win === 1 ? ' victor' : ''}` }, ...item.h[0].map(x => face(sides, x))),
                h('span', { class: `side-faces${item.win === 2 ? ' victor' : ''}` }, ...item.h[1].map(x => face(sides, x))))
            : h('span', { class: 'dim card-reason' }, item.reason || ''),
        me && h('span', { class: 'card-me' }, face(sides, me.hero), h('b', {}, me.hero), h('span', {}, `${me.kills} / ${me.deaths} / ${me.assists}`), h('span', { class: `chip ${item.won ? 'result good' : 'result bad'}` }, item.won ? 'Won' : 'Lost')),
        chip(item.status));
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
    const legend = ['ready', 'queued', 'waiting', 'old', 'expired'].map(status => h('li', {}, status === 'ready' ? h('span', { class: 'chip st-ready' }, 'Ready') : chip(status), h('span', {}, status === 'ready' ? 'Fully read from its replay. Every tab works' : STATUS[status][1])));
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
                h('p', { class: 'dim' }, `${counts.read.toLocaleString('en-US')} matches read, ${counts.waiting.toLocaleString('en-US')} waiting for a key, ${counts.expired.toLocaleString('en-US')} expired.`)),
            panel('What the labels mean', h('ul', { class: 'legend-list' }, legend))),
    ];
}

export function playerPage(p, { go }) {
    if (!p.games) return collecting(p, { go });
    const pct = Math.round(p.wins / p.games * 100);
    const state = { result: 'all', hero: '' };
    const grid = h('div', { class: 'cards' });
    const filters = h('div', { class: 'chips filters', role: 'group', 'aria-label': 'Filter matches' });
    const heroesIn = [...new Set(p.matches.filter(m => m.me).map(m => m.me.hero))];
    const shown = () => p.matches.filter(m => !m.me || ((state.result === 'all' || (state.result === 'won') === m.won) && (!state.hero || m.me.hero === state.hero)));
    const paint = () => {
        grid.replaceChildren(...shown().map(m => matchCard(m, { go, player: p.id })));
        filters.replaceChildren(
            ...[['all', 'All'], ['won', 'Won'], ['lost', 'Lost']].map(([key, label]) => h('button', { type: 'button', 'aria-pressed': String(state.result === key), onclick: () => { state.result = key; paint(); } }, label)),
            ...heroesIn.slice(0, 12).map(hero => h('button', { type: 'button', 'aria-pressed': String(state.hero === hero), onclick: () => { state.hero = state.hero === hero ? '' : hero; paint(); } }, hero)));
    };
    paint();
    const stat = (value, label, sub) => h('div', { class: 'stat' }, h('b', {}, value), h('span', {}, label), sub && h('i', {}, sub));
    return [
        heading('Player file', p.name || `Player ${p.id}`, `Steam id ${p.id}`),
        h('div', { class: 'stat-grid' },
            stat(p.games, p.games === 1 ? 'Match on file' : 'Matches on file', `${p.wins} won, ${p.games - p.wins} lost`),
            stat(`${pct}%`, 'Win rate'),
            stat(ago(p.last), 'Last played', dateOf(p.last)),
            h('div', { class: 'stat top-heroes' }, h('span', {}, 'Most played'), h('div', { class: 'top-list' }, p.top.map(([hero, n]) => h('span', {}, face({ teams: {} }, hero), h('b', {}, hero), h('i', {}, `${n}`)))))),
        p.tracking ? h('p', { class: 'collecting still', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), progress(p), ' This page checks again by itself.') : '',
        panel('Matches', filters, grid, h('p', { class: 'dim' }, 'Only matches collected so far are listed. New ones appear as their replays arrive.')),
    ];
}

/** what the fetcher is doing for this player, in one line */
function progress(p) {
    if (!p.tracking) return '';
    const waiting = p.matches.filter(m => m.status === 'waiting').length, ready = p.matches.filter(m => m.h).length;
    const now = p.working ? `${p.working.phase === 'reading' ? 'Reading' : 'Downloading'} match No. ${p.working.id} now. ` : '';
    if (p.tracking === 'history') return 'Looking up their match history\u2026';
    return `${now}${ready} of ${ready + waiting} matches ready, ${waiting} to go.`;
}

/** a player who was added and has no match read yet: what is being done, and the matches that are waiting */
function collecting(p, { go }) {
    const waiting = p.matches.filter(m => m.status === 'waiting').length, expired = p.matches.filter(m => m.status === 'expired').length;
    const line = progress(p) || (p.tracking === 'history'
        ? 'Looking up their match history\u2026'
        : waiting ? `${waiting} ${waiting === 1 ? 'match is' : 'matches are'} waiting for a replay key. Each one opens here as soon as its replay has been read.`
            : 'Nothing is waiting. They have no recent matches the site can read.');
    return [
        heading('Player file', `Player ${p.id}`, `Steam id ${p.id}`),
        panel('Being collected',
            h('p', { class: 'collecting', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), line),
            h('p', { class: 'dim' }, 'Replays are fetched one at a time and each takes a few minutes to read, so a full file can take an hour or more. This page checks again by itself.'),
            expired ? h('p', { class: 'dim' }, `${expired} older ${expired === 1 ? 'match has' : 'matches have'} expired: Valve no longer has the replay.`) : ''),
        p.matches.length ? panel('Matches found', h('div', { class: 'cards' }, p.matches.map(m => matchCard(m, { go, player: p.id })))) : '',
    ];
}

/** the page for a player or match nobody has */
export const missing = (text, { go }) => [heading('Not in the archive', 'Nothing here yet', text), h('p', { class: 'center' }, to(go, {}, { class: 'back' }, 'Back to the front desk'))];
