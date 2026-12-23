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
                    h('li', {}, h('b', {}, 'A replay is found. '), 'Search for any Steam id. If the site does not have that player yet, add them and their matches from the last 30 days are listed, and the newest ten are collected, as soon as Valve gives out each key.'),
                    h('li', {}, h('b', {}, 'It is read once. '), 'Every fight, soul, item and hit is kept, then the replay itself is deleted.'),
                    h('li', {}, h('b', {}, 'It opens at once. '), 'Search for a match or any player in it and the full report is there.')),
                h('p', { class: 'dim' }, `${counts.read.toLocaleString('en-US')} matches read. ${counts.keys.toLocaleString('en-US')} looking for a key, ${counts.downloads.toLocaleString('en-US')} in the download queue, ${counts.expired.toLocaleString('en-US')} expired.`)),
            panel('What the labels mean', h('ul', { class: 'legend-list' }, legend))),
    ];
}

const views = new Map();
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
        h('td', { class: 'opt' }, `${avg(r.k, r.games)} / ${avg(r.d, r.games)} / ${avg(r.a, r.games)}`), h('td', {}, ((r.k + r.a) / Math.max(1, r.d)).toFixed(2)),
        h('td', {}, r.timed ? Math.round(r.spm / r.timed).toLocaleString('en-US') : '\u2013'));
    const table = shown => h('table', { class: 'hero-table' },
        h('thead', {}, h('tr', {}, ['Hero', 'Games', 'Won', 'Average K / D / A', 'KDA', 'Souls/min'].map(x => h('th', { scope: 'col', class: x.startsWith('Average') ? 'opt' : undefined }, x)))),
        h('tbody', {}, shown.map(row)));
    return panel('Form and heroes',
        h('div', { class: 'form-line' }, h('span', { class: 'dim' }, `Last ${last.length}, newest first`),
            h('span', { class: 'form-strip', role: 'img', 'aria-label': last.map(m => m.won ? 'won' : 'lost').join(', ') },
                last.map(m => h('i', { class: m.won ? 'w' : 'l', title: `${m.me.hero}, ${m.me.kills} / ${m.me.deaths} / ${m.me.assists}, ${m.won ? 'won' : 'lost'}` }, m.won ? 'W' : 'L')))),
        table(heroes.slice(0, 6)),
        heroes.length > 6 ? h('details', {}, h('summary', {}, `All ${heroes.length} heroes`), table(heroes.slice(6))) : '',
        h('p', { class: 'dim' }, 'These figures come from the player\u2019s match history, which lists every match of the last 30 days, so they cover matches whose replay has not been read. Damage, items, parries and the map need the replay and exist only for matches marked Ready. Souls a minute is net worth at the end over the match length.'));
}

/** records, streaks, sessions and when they play, all from the match history (no replay needed) */
function habitsPanel(p, go) {
    const mine = p.matches.filter(m => m.me && m.won !== undefined && m.started);
    if (mine.length < 8) return '';
    const kda = m => (m.me.kills + m.me.assists) / Math.max(1, m.me.deaths);
    const spm = m => m.me.net && m.dur > 600 ? m.me.net / (m.dur / 60) : 0;
    const link = (m, text) => m.h ? to(go, { match: m.id, player: p.id }, {}, text) : h('span', {}, text);
    const record = (label, pick, show) => {
        const m = mine.reduce((a, b) => pick(b) > pick(a) ? b : a);
        return h('div', { class: 'stat' }, h('b', {}, show(m)), h('span', {}, label), h('i', {}, link(m, `${m.me.hero}, ${dateOf(m.started)}`)));
    };
    const chrono = [...mine].reverse();
    let win = 0, loss = 0, run = 0, after = { won: [0, 0], lost: [0, 0] };
    chrono.forEach((m, i) => {
        run = m.won ? (run > 0 ? run + 1 : 1) : (run < 0 ? run - 1 : -1);
        win = Math.max(win, run); loss = Math.max(loss, -run);
        if (i) { const slot = after[chrono[i - 1].won ? 'won' : 'lost']; slot[0] += m.won ? 1 : 0; slot[1]++; }
    });
    const rate = ([w, n]) => n ? `${Math.round(w / n * 100)}%` : '\u2013';
    // sessions: a new one starts after a gap of more than 90 minutes
    const sessions = []; chrono.forEach((m, i) => { const gap = i ? m.started - (chrono[i - 1].started + chrono[i - 1].dur * 1000) : Infinity; if (gap > 90 * 60e3) sessions.push([]); sessions.at(-1).push(m); });
    const nth = n => { const ms = sessions.flatMap(x => x.slice(n, n + 1)); return ms.length >= 3 ? rate([ms.filter(m => m.won).length, ms.length]) : '\u2013'; };
    // when: weekday by hour, in the viewer's own time
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const m of mine) { const d = new Date(m.started); grid[(d.getDay() + 6) % 7][d.getHours()]++; }
    const top = Math.max(...grid.flat(), 1);
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    return panel('Records and habits',
        h('div', { class: 'stat-grid' },
            record('Most kills', m => m.me.kills, m => m.me.kills),
            record('Most assists', m => m.me.assists, m => m.me.assists),
            record('Best KDA', kda, m => kda(m).toFixed(1)),
            record('Most souls', m => m.me.net || 0, m => money(m.me.net || 0)),
            record('Best souls a minute', spm, m => Math.round(spm(m)).toLocaleString('en-US')),
            record('Longest match', m => m.dur || 0, m => minutes(m.dur))),
        h('div', { class: 'habits' },
            h('div', {}, h('h3', {}, 'Streaks and sessions'),
                h('ul', { class: 'plain' },
                    h('li', {}, `Longest winning streak: ${win}`), h('li', {}, `Longest losing streak: ${loss}`),
                    h('li', {}, `Win rate after a win: ${rate(after.won)}, after a loss: ${rate(after.lost)}`),
                    h('li', {}, `${sessions.length} sessions, ${(mine.length / sessions.length).toFixed(1)} matches each on average`),
                    h('li', {}, `Win rate in the 1st match of a session: ${nth(0)}, the 2nd: ${nth(1)}, the 3rd: ${nth(2)}, the 4th or later: ${(() => { const ms = sessions.flatMap(x => x.slice(3)); return ms.length >= 3 ? rate([ms.filter(m => m.won).length, ms.length]) : '\u2013'; })()}`))),
            h('div', {}, h('h3', {}, 'When they play'),
                h('div', { class: 'playtimes', role: 'img', 'aria-label': 'Matches by weekday and hour' },
                    grid.flatMap((row, d) => [h('span', { class: 'playtimes-day' }, days[d]), ...row.map((n, hour) => h('i', { title: `${days[d]} ${hour}:00, ${n} ${n === 1 ? 'match' : 'matches'}`, style: n ? `background: color-mix(in srgb, var(--rule) ${Math.round(18 + 82 * n / top)}%, transparent)` : '' }))])),
                h('div', { class: 'playtimes-axis', 'aria-hidden': 'true' }, ['0:00', '6:00', '12:00', '18:00', '24:00'].map(x => h('span', {}, x))),
                h('p', { class: 'dim' }, 'Hours are in your own time zone.'))));
}

export function playerPage(p, ctx) {
    const { go, unlock } = ctx;
    // the choices (filters, sort, how many shown) survive the page redrawing itself as new data comes in, and coming back to the file
    const state = views.get(p.id) || { result: 'all', stage: 'all', hero: '', sort: 'new', limit: PAGE };
    views.set(p.id, state);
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
        habitsPanel(p, go),
        panel('Matches', filters, p.matches.length ? grid : h('p', { class: 'dim' }, 'No recent matches. Valve keeps replays for about 30 days.'), more,
            p.locked ? h('p', { class: 'dim' }, 'Locked matches are known from the player\u2019s history. Unlocking one puts it in the queue, and it opens here when its replay has been read.') : ''),
    ];
}

/** the two queues, in plain view while something is happening; one quiet line when everything is done */
function queuePanel(p, ready, unlock) {
    const { keys, downloads } = p.queues, busy = p.tracking === 'matches' || p.tracking === 'history';
    const unlockRow = p.locked ? h('div', { class: 'unlock-row' },
        h('button', { type: 'button', class: 'unlock big', disabled: !p.canUnlock, onclick: () => unlock(p.id, { count: 10 }) }, `Unlock the next ${Math.min(10, p.locked)}`),
        p.locked > 10 ? h('button', { type: 'button', class: 'unlock big', onclick: () => unlock(p.id, { count: p.locked }) }, `Unlock all ${p.locked}`) : '',
        h('span', { class: 'dim' }, `${p.locked} locked. Each unlocked match is downloaded and read in turn.`)) : '';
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
