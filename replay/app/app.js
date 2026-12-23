import { $, h, store, state, draw, showView, tint, heroArt, teamName, face } from './core.js';
import { yourStory, section, ticker } from './press.js';
import { matchPage } from './front.js';
import { scoreboard, souls, damage } from './views-a.js';
import { installCards } from './cards.js';
import { usualPanel } from './usual.js';
import { linkTimes } from './times.js';
import { landingPage, playerPage, missing, to } from './home.js';
import { finder } from './finder.js';
import { GROUPS, HINTS, reveal, statFinder } from './guide.js';
import { STATUS, dateOf } from './format.js';

// [label, the view, or null and a loader that fetches its code the first time the tab is opened]
const VIEWS = {
    front: ['Front page', matchPage], you: ['Your story', yourStory],
    story: ['Follow the souls', null, () => import('./story.js').then(x => x.story)],
    souls: ['Money trail', souls],
    deaths: ['Obituaries', null, () => import('./obits.js').then(x => x.deaths)],
    fights: ['War report', null, () => import('./views-b.js').then(x => x.fights)],
    scoreboard: ['Box score', scoreboard], damage: ['Ballistics', damage],
    team: ['Underworld', null, () => import('./views-b.js').then(x => x.team)],
    graphs: ['Finance', null, () => import('./views-b.js').then(x => x.graphs)],
    lanes: ['Streets', null, () => import('./views-b.js').then(x => x.lanes)],
    builds: ['Shopping', null, () => import('./views-b.js').then(x => x.builds)],
    map: ['Crime map', null, () => import('./views-b.js').then(x => x.map)],
    friends: ['Friends', null, () => import('./friends.js').then(x => x.friendsPage)],
};
const ready = {};                       // the lazy views fetched so far
/** the function that draws a tab, or null while its code is still arriving (it redraws by itself once it has) */
function viewFunction(key) {
    const [, eager, load] = VIEWS[key];
    if (eager) return eager;
    if (!ready[key]) {
        ready[key] = false;
        load().then(fn => { ready[key] = fn; if (state.view === key) draw(); })
            .catch(() => { ready[key] = undefined; if (state.view === key) note('That tab could not be loaded. Check your connection and try again.', draw); });
    }
    return ready[key] || null;
}

/** after a tab is chosen the page glides so the tab bar is at the top and the content starts right under it (the masthead and hero faces are one scroll up) */
/** On a short window a match page is zoomed out as a whole (about 80 percent), like the browser's own zoom, so a tab's picture, table or chart keeps its proportions
 *  and fits. Everything that sizes itself by the window height is told the height the page really has (--vh1 is one percent of it). */
function applyFit() {
    const wide = innerWidth > 700 && document.body.dataset.page === 'match';
    const k = wide ? Math.min(1, Math.max(.78, innerHeight / 900)) : 1;
    state.zoom = k;
    $('page').style.zoom = k === 1 ? '' : String(k);
    document.documentElement.style.setProperty('--vh1', `${innerHeight / 100 / k}px`);
}
addEventListener('resize', () => applyFit());

let glide = 0;
function settle(instant = false) {
    cancelAnimationFrame(glide);
    const from = scrollY, began = performance.now(), duration = instant || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650;
    const step = now => {
        // the target is looked up every frame: the new tab is drawn a moment later (a lazy one a little after that) and a short page cannot scroll far yet
        const target = $('masthead').getBoundingClientRect().bottom + scrollY, p = duration ? Math.min(1, (now - began) / duration) : 1;
        const eased = p < .5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;        // slow start, slow finish
        scrollTo({ top: from + (target - from) * eased, behavior: 'instant' });
        if (p < 1 || (now - began < 900 && Math.abs(scrollY - target) > 2)) glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
}
// grabbing the page stops the glide
for (const kind of ['wheel', 'touchstart', 'keydown', 'mousedown']) addEventListener(kind, () => cancelAnimationFrame(glide), { passive: true });

/** The game files four different things under "Neutrals". When the match has its income slice, the Neutrals figure of each hero is replaced by its parts,
 *  so the Finance tab can tell camps, Sinner's Sacrifice, the Mid Boss, other creatures and soul bags apart. Anything the payments do not explain stays as a rest. */
function splitNeutrals(m, income) {
    const NAMES = [['camps', 'NeutralCamps'], ['sinner', 'SinnersSacrifice'], ['midboss', 'MidBoss'], ['creatures', 'NeutralCreatures'], ['bags', 'SoulBags']];
    for (const hero of m.heroes) {
        const parts = income.parts?.[hero], at = m.gold[hero]?.findIndex(g => g.source === 'Neutrals');
        if (!parts || at === undefined || at < 0) continue;
        const game = m.gold[hero][at].souls, known = NAMES.reduce((n, [key]) => n + parts[key], 0);
        let rest = game - known;
        if (Math.abs(rest) > Math.max(300, game * .05)) continue;                // the payments do not describe this hero's figure: leave it whole
        const split = NAMES.map(([key, source]) => ({ source, souls: parts[key] }));
        if (rest < 0) { const camps = split[0]; camps.souls = Math.max(0, camps.souls + rest); rest = 0; }     // a few souls too many: taken off the camps
        if (rest > 0) split.push({ source: 'NeutralsOther', souls: rest });
        m.gold[hero].splice(at, 1, ...split.filter(p => p.souls > 0));
    }
}

/** the focused hero in the tab bar, with a small menu to change it, so the hero faces up in the masthead need not be scrolled back to */
function focusChip(m) {
    const choose = x => { state.focus = x; store.set('player', m.players[x]); draw(); };
    const menu = h('div', { class: 'focus-pop', hidden: true, role: 'radiogroup', 'aria-label': 'Focused hero' },
        ['team_1', 'team_2'].map(team => h('div', { class: 'focus-team' }, h('b', {}, teamName(team)),
            m.heroes.filter(x => m.teams[x] === team).map(x => h('button', { type: 'button', role: 'radio', 'aria-checked': String(state.focus === x), title: m.players[x] || '', onclick: () => choose(x) }, face(m, x), h('span', {}, x))))));
    const button = h('button', { type: 'button', class: 'focus-chip', 'aria-haspopup': 'true', 'aria-expanded': 'false', title: 'Change the focused hero', onclick: event => {
            event.stopPropagation();
            menu.hidden = !menu.hidden;
            button.setAttribute('aria-expanded', String(!menu.hidden));
            if (menu.hidden) return;
            // under the chip, kept inside the window wherever the tab bar wrapped it to
            const at = button.getBoundingClientRect(), width = menu.getBoundingClientRect().width, k = state.zoom || 1;       // the page may be zoomed: a fixed box inside it is placed in its units
            Object.assign(menu.style, { position: 'fixed', top: `${at.bottom / k}px`, left: `${Math.max(8, Math.min(innerWidth - width - 8, at.right - width)) / k}px`, right: 'auto' });
        } },
        face(m, state.focus), h('span', {}, state.focus), h('i', { 'aria-hidden': 'true' }, '\u25be'));
    return h('div', { class: 'nav-focus' }, button, menu);
}
const closeMenu = () => { const menu = document.querySelector('.focus-pop'); if (menu) menu.hidden = true; };
addEventListener('scroll', closeMenu, { passive: true });
addEventListener('resize', closeMenu);
addEventListener('click', event => { const menu = document.querySelector('.focus-pop'); if (menu && !menu.hidden && !event.target.closest?.('.nav-focus')) menu.hidden = true; });

function chrome() {
    const m = state.match;
    $('nav').style.display = '';
    // four groups with a small heading each; a tooltip on every tab says what is inside
    $('nav').replaceChildren(...GROUPS.map(([name, keys]) => h('div', { class: 'nav-group', role: 'group', 'aria-label': name },
        h('span', { class: 'nav-cap' }, name),
        h('div', { class: 'nav-row' }, keys.filter(key => VIEWS[key]).map(key =>
            h('button', { type: 'button', title: HINTS[key], 'aria-pressed': String(state.view === key), onpointerenter: () => { if (VIEWS[key][2] && ready[key] === undefined) viewFunction(key); }, onclick: () => { showView(key); settle(); } }, VIEWS[key][0]))))).filter(g => g.querySelector('button')));
    if (m && state.view !== 'friends') $('nav').append(focusChip(m));
    $('statfind').hidden = !state.match;
    // on a phone the menu is one row: keep the chosen tab in sight
    const chosen = $('nav').querySelector('[aria-pressed="true"]');
    if (chosen) $('nav').scrollLeft += chosen.getBoundingClientRect().left - $('nav').getBoundingClientRect().left - ($('nav').clientWidth - chosen.offsetWidth) / 2;
    // the hero picker belongs to one match: the Friends page has no use for it, but its band keeps its room (hidden, not removed) so the page does not jump between tabs
    const friends = state.view === 'friends';
    $('heroes').style.visibility = $('score').style.visibility = friends ? 'hidden' : '';
    if (!m) return;
    const pick = x => h('button', {
        type: 'button', role: 'radio', class: 'pick', 'aria-checked': String(state.focus === x), style: tint(m, x),
        title: `${x}, ${m.players[x] || ''}`, onclick: () => { state.focus = x; store.set('player', m.players[x]); draw(); },
    }, heroArt(x).tall && h('img', { src: heroArt(x).tall, alt: '' }), h('span', {}, x));
    const members = team => m.heroes.filter(x => m.teams[x] === team);
    const kills = team => members(team).reduce((n, x) => n + m.summary[x].kills, 0);
    $('score').replaceChildren(
        h('span', { class: 'side t1' }, teamName('team_1')), h('b', { class: 't1' }, kills('team_1')),
        h('span', {}, `after ${Math.floor(m.duration / 60)}:${String(m.duration % 60).padStart(2, '0')}`),
        h('b', { class: 't2' }, kills('team_2')), h('span', { class: 'side t2' }, teamName('team_2')));
    $('edition').textContent = 'Late edition, ' + new Date(m.started * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    $('heroes').replaceChildren(
        h('div', { class: 'team' }, members('team_1').map(pick)),
        h('div', { class: 'team' }, members('team_2').map(pick)));
}

/** the stamp above every tab of a match that does not have the full data */
const MISSING = ['Second by second stats', 'Aim and parries', 'Damage over time', 'Heat map'];
function notice(m) {
    const dead = state.deprecated?.has(String(m.id));
    if (!dead && m.rich) return null;
    const [stamp, small, title, text] = dead
        ? ['Deprecated', 'replay destroyed', 'Archive copy, printed from old data', 'Valve has deleted this replay, so this edition can never be reprinted. What you see is all there will be.']
        : ['Old print', 'reprint due', 'A new edition is on its way', 'This match is still waiting to be read again. The crossed-out features arrive when it has been.'];
    return h('aside', { class: `flag ${dead ? 'flag-dead' : 'flag-wait'}`, role: 'note' },
        h('div', { class: 'flag-stamp' }, stamp, h('small', {}, small)),
        h('div', { class: 'flag-body' }, h('h3', {}, title), h('p', {}, text),
            h('ul', { 'aria-label': 'Not available for this match' }, MISSING.map(x => h('li', {}, h('s', {}, x))))));
}

state.render = () => {
    chrome();
    if (state.view === 'friends') {
        clearInterval(state.timer);
        state.stop?.();
        state.stop = null;
        $('tip').hidden = true;
        const show = viewFunction('friends');
        $('view').replaceChildren(show ? show() : loader());
        return;
    }
    if (!state.match) return;
    clearInterval(state.timer);
    state.stop?.();
    state.stop = null;
    $('tip').hidden = true;
    const m = state.match, view = $('view');
    const head = () => {
        const [kicker, title, deck] = section(state.view, m, state.focus);
        return h('div', { class: 'section-head' }, h('span', { class: 'kicker' }, kicker), h('h2', { class: 'splash' }, title), h('p', { class: 'deck' }, deck), h('p', { class: 'hint' }, `In this tab: ${HINTS[state.view]}`));
    };
    const show = viewFunction(state.view);
    if (!show) { view.replaceChildren(loader()); return; }
    const body = [show(m, state.focus), state.view === 'you' ? usualPanel(m, state.focus) : null].flat(Infinity).filter(Boolean);
    const flag = notice(m);
    view.replaceChildren(...(state.view === 'front' || state.view === 'you' ? [flag, ...body] : [head(), flag, ...body]).filter(Boolean));
};

/** the waiting screen: same height as a page, so nothing jumps when the match arrives */
const loader = () => h('div', { class: 'ld', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'ld-box' }, h('b', {}, 'Setting the type'), h('i', {}), h('span', {}, 'The match is coming off the press')),
    h('span', { class: 'sr-only' }, 'Loading the match'));

const note = (text, retry, home = false) => $('view').replaceChildren(h('div', { class: 'note', role: retry ? 'alert' : 'status', 'aria-live': 'polite' },
    h('p', { class: 'dim' }, text), retry && h('button', { type: 'button', onclick: retry }, 'Try again'), home && h('p', {}, to(go, {}, { class: 'back' }, 'Back to the front desk'))));

/** fetch that survives a shaky connection: retries network failures and 5xx, explains the rest */
async function getJson(url, tries = 3) {
    let failure;
    for (let attempt = 1; attempt <= tries; attempt++) {
        try {
            const response = await fetch(url);
            if (response.ok) return await response.json();
            if (response.status === 404) throw Object.assign(new Error('That edition is not in the archive.'), { final: true });
            if (response.status === 429) throw Object.assign(new Error('Too many requests. Give it a minute and try again.'), { final: true });
            failure = new Error(`The press room answered ${response.status}.`);
        } catch (error) {
            if (error.final) throw error;
            failure = navigator.onLine === false ? new Error('You are offline. The page will try again when the connection is back.') : error;
        }
        if (attempt < tries) await new Promise(done => setTimeout(done, 400 * attempt ** 2));
    }
    throw failure;
}

async function load(id) {
    state.match = null;
    state.loading = id;
    clearInterval(state.timer);
    state.stop?.();
    $('heroes').replaceChildren();
    $('score').replaceChildren();
    $('view').replaceChildren(loader());
    let match;
    try {
        // the matches that are only an archive copy are listed once, so the match can say so
        const [found, list, income] = await Promise.all([getJson('/api/match/' + id), state.deprecated ? null : getJson('/api/matches').catch(() => []), getJson(`/api/match/${id}/income`, 1).catch(() => null)]);
        match = found;
        if (income) splitNeutrals(match, income);
        if (list) state.deprecated = new Set(list.filter(m => m.deprecated).map(m => m.id));
    } catch (error) {
        if (state.loading !== id) return;
        // a match that was asked for but is not read yet: say where it is and open it by itself when it is ready
        const waiting = error.final && await getJson('/api/search?q=' + id, 1).then(found => found.find(x => x.type === 'match' && String(x.id) === String(id))).catch(() => null);
        if (waiting && state.loading === id) { waitingPage(id, waiting); return; }
        $('nav').style.display = 'none'; $('statfind').hidden = true;        // no match, so no tabs to choose from
        // a match that is not in the archive will not appear by trying again: offer the way out instead
        note(error.message, error.final ? null : () => load(id), !!error.final);
        return;
    }
    if (state.loading !== id) return;   // you opened something else meanwhile
    state.match = match;
    document.title = `Match No. ${id}, ${dateOf(match.started * 1000)} | The Soul Ledger`;
    const who = Number(state.who);
    const remembered = state.match.heroes.find(x => who && state.match.accounts?.[x] === who)
        || state.match.heroes.find(x => state.match.players[x] === store.get('player'));
    state.focus = remembered || state.match.heroes[0];
    $('tape').replaceChildren(...ticker(state.match));
    matchLine(match, id);
    draw();
    settle(true);
    // fetch the code of the other tabs while the first one is being read, so choosing one never shows the "setting the type" screen for a moment
    clearTimeout(state.prefetch);
    state.prefetch = setTimeout(() => { for (const key of Object.keys(VIEWS)) if (VIEWS[key][2] && ready[key] === undefined) viewFunction(key); }, 900);
}

/** the page for a match that is in the queues: where it is, and it opens by itself once its replay has been read */
function waitingPage(id, item) {
    const [label, text] = STATUS[item.status] || STATUS.waiting;
    $('nav').style.display = 'none'; $('statfind').hidden = true;
    $('view').replaceChildren(h('div', { class: 'note', role: 'status', 'aria-live': 'polite' },
        h('h2', { class: 'splash' }, `Match No. ${id}`),
        h('p', {}, h('span', { class: `chip st-${item.status}` }, label)),
        h('p', { class: 'dim' }, text),
        h('p', { class: 'dim' }, 'This page checks again by itself and opens the match when it has been read. A replay can take a few minutes to a few hours, depending on the queue.')));
    clearInterval(state.timer);
    state.timer = setInterval(async () => {
        if (state.loading !== id) { clearInterval(state.timer); return; }
        try { await getJson('/api/match/' + id, 1); clearInterval(state.timer); load(id); }
        catch { const again = await getJson('/api/search?q=' + id, 1).then(f => f.find(x => x.type === 'match' && String(x.id) === String(id))).catch(() => null); if (again && again.status !== item.status) waitingPage(id, again); }
    }, 20000);
}

/** above a match: the way back, which match this is, and the neighbours when you came from a player's file */
function matchLine(match, id) {
    const line = $('matchline');
    line.hidden = false;
    line.replaceChildren(
        to(go, state.who ? { player: state.who } : {}, { class: 'back' }, state.who ? '\u2190 Player file' : '\u2190 Front desk'),
        h('span', { class: 'which' }, `Match No. ${id}, ${new Date(match.started * 1000).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`));
    if (!state.who) return;
    const player = state.who;
    getJson('/api/player/' + player, 1).then(p => {
        const ids = p.matches.filter(m => m.h).map(m => m.id), at = ids.indexOf(String(id));
        if (at < 0 || state.loading !== String(id)) return;
        line.append(...[at > 0 && to(go, { match: ids[at - 1], player }, { class: 'step', title: 'The next match' }, 'Newer \u203a'),
            at < ids.length - 1 && to(go, { match: ids[at + 1], player }, { class: 'step', title: 'The match before' }, '\u2039 Older')].filter(Boolean));
    }).catch(() => {});
}

function setTheme(name) {
    document.documentElement.dataset.theme = name;
    $('theme').textContent = name === 'night' ? 'Day edition' : 'Night edition';
    store.set('theme', name);
}

const today = () => 'Late edition, ' + new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const search = text => getJson('/api/search?q=' + encodeURIComponent(text), 1);

/** open a match, a player's file, or (no parameters) the front desk, without reloading the page */
// Back and Forward return to where you were on the front desk and a player's file, however far down you had scrolled
history.scrollRestoration = 'manual';
const scrolls = new Map();
let here = location.pathname + location.search, restoring = false;
function go(params = {}) {
    scrolls.set(here, scrollY);
    const url = new URL(location.href);
    url.search = new URLSearchParams(params).toString();
    url.hash = '';
    history.pushState(null, '', url);
    here = url.pathname + url.search;
    restoring = false;
    scrollTo(0, 0);
    route();
}
function back() {
    scrolls.set(here, scrollY);
    here = location.pathname + location.search;
    restoring = true;
    route();
}
/** a message that goes by itself: tone is ok, info or problem; a problem stays longer and says what to do */
function toast(text, tone = 'info', title = '') {
    let box = $('toast');
    if (!box) { box = h('div', { id: 'toast' }); document.body.append(box); }
    box.className = `on ${tone}`;
    box.setAttribute('role', tone === 'problem' ? 'alert' : 'status');
    box.replaceChildren(h('span', { class: 'toast-text' }, title && h('strong', {}, title), h('span', {}, text)), h('button', { type: 'button', 'aria-label': 'Dismiss', onclick: () => box.classList.remove('on') }, '\u00d7'));
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => box.classList.remove('on'), tone === 'problem' ? 14000 : 6000);
}

/** ask the site to collect a player it does not have yet, then open their file */
async function addPlayer(id) {
    toast('Checking that this player has recent matches.', 'info', 'Looking that player up');
    try {
        const response = await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
        const answer = await response.json().catch(() => ({}));
        if (!response.ok) { toast(answer.error || 'Something went wrong on our side. Try again in a minute.', 'problem', 'This player was not added'); return; }
        toast(answer.already ? 'Their file is already here, so there is nothing to add.' : 'Their recent matches are being collected. This page fills in by itself.', 'ok', answer.already ? 'Already on the site' : 'Player added');
        go({ player: id });
    } catch { toast('We could not reach the site. Check your connection and try again.', 'problem', 'This player was not added'); }
}
/** ask the site to fetch one match by its number, then open its page, which waits for it */
async function addMatch(id) {
    toast('Checking that this match exists.', 'info', 'Looking that match up');
    try {
        const response = await fetch('/api/match-add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
        const answer = await response.json().catch(() => ({}));
        if (!response.ok) { toast(answer.error || 'Something went wrong on our side. Try again in a minute.', 'problem', 'This match was not added'); return; }
        toast(answer.already === 'read' ? 'It is already here.' : answer.already ? 'It is already in the queue.' : 'It is in the queue. Its page opens by itself when the replay has been read.', 'ok', answer.already === 'read' ? 'Already on the site' : 'Added');
        go({ match: id });
    } catch { toast('We could not reach the site. Check your connection and try again.', 'problem', 'This match was not added'); }
}
const pick = item => item.type === 'newmatch' ? addMatch(item.id) : item.type === 'unknown' ? addPlayer(item.id) : go(item.type === 'player' ? { player: item.id } : { match: item.id });
/** unlock one match of an added player, or the next twelve, and look at the file again */
async function unlock(player, params) {
    toast('Putting it in the queue.', 'info', 'Unlocking');
    try {
        const response = await fetch('/api/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player, ...params }) });
        const answer = await response.json().catch(() => ({}));
        if (!response.ok) { toast(answer.error || 'Something went wrong on our side. Try again in a minute.', 'problem', 'Could not unlock'); return; }
        if (answer.unlocked) toast(`${answer.unlocked} ${answer.unlocked === 1 ? 'match is' : 'matches are'} in the queue now. They open here as their replays are read.${answer.limited ? ' That is today\u2019s limit for this connection, the rest can be unlocked tomorrow.' : ''}`, 'ok', 'Unlocked');
        else toast(answer.note || 'Nothing to unlock.', 'info', 'Nothing unlocked');
        await refreshPlayer(String(player));
    } catch { toast('We could not reach the site. Check your connection and try again.', 'problem', 'Could not unlock'); }
}
async function refreshPlayer(player) {
    if (state.who !== player) return;
    const fresh = await getJson(`/api/player/${player}?t=${Date.now()}`, 1);
    state.lastPlayer = JSON.stringify(fresh);
    $('view').replaceChildren(...playerPage(fresh, desk));
    return fresh;
}
const desk = { go, search, pick, unlock };

/** what the address says: ?match= opens a match, ?player= a player's file, nothing is the front desk */
function route() {
    const query = new URLSearchParams(location.search);
    const match = /^\d{1,12}$/.test(query.get('match') || '') ? query.get('match') : '';
    const player = /^\d{3,12}$/.test(query.get('player') || '') ? query.get('player') : '';
    state.who = player;
    clearInterval(state.timer);
    state.stop?.();
    state.stop = null;
    $('tip').hidden = true;
    document.body.dataset.page = match ? 'match' : player ? 'player' : 'home';
    applyFit();
    if (match) {
        state.view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'front';
        // Back or Forward between two tabs of the match that is already open: just show the tab, do not fetch the match again
        const opened = `${match}|${player}`;
        if (state.match && state.openedKey === opened) { state.render(); return; }          // (route has its own, later, local named draw)
        state.openedKey = opened;
        load(match);
        return;
    }
    state.match = null;
    state.loading = '';
    $('score').replaceChildren();
    $('heroes').replaceChildren();
    $('matchline').hidden = true;
    $('edition').textContent = today();
    document.title = player ? 'Player file | The Soul Ledger' : 'The Soul Ledger: who gave souls to whom in Deadlock';
    $('view').replaceChildren(loader());
    const ticket = state.page = (state.page || 0) + 1;
    const draw = (promise, page) => promise.then(data => { if (ticket === state.page) { $('view').replaceChildren(...page(data)); if (restoring) { restoring = false; scrollTo(0, scrolls.get(here) || 0); } } },
        error => { if (ticket === state.page) $('view').replaceChildren(...missing(error.message, desk)); });
    if (player) {
        draw(getJson(`/api/player/${player}?t=${Date.now()}`), data => { state.lastPlayer = JSON.stringify(data); return playerPage(data, desk); });
        // a file that is still filling up looks again every half minute
        state.timer = setInterval(async () => {
            try {
                if (ticket !== state.page) return;
                const before = state.lastPlayer, fresh = await getJson(`/api/player/${player}?t=${Date.now()}`, 1);
                if (ticket !== state.page) return;
                if (JSON.stringify(fresh) !== before) { state.lastPlayer = JSON.stringify(fresh); $('view').replaceChildren(...playerPage(fresh, desk)); }
            } catch { /* the next look tries again */ }
        }, 20000);
    }
    else draw(getJson('/api/recent'), data => landingPage(data, desk));
}

async function start() {
    setTheme(store.get('theme') || 'day');
    $('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'night' ? 'day' : 'night');
    // everything the first screen needs is requested at once
    const [assets, map, session] = await Promise.all([
        getJson('/img/assets.json').catch(() => state.assets), getJson('/img/map.json').catch(() => null),
        getJson('/api/session').catch(() => ({ local: false, owner: null }))]);
    state.assets = assets;
    state.assets.map = map;
    // the friends page names everyone we follow: only the PC running the site sees it
    if (!session.local) delete VIEWS.friends;
    state.view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'front';
    chrome();
    // the pinned maps sit below the tab bar, which wraps to one, two or three rows depending on the window
    const tabBarHeight = () => document.documentElement.style.setProperty('--nav-h', `${getComputedStyle($('nav')).position === 'sticky' ? $('nav').offsetHeight : 0}px`);
    new ResizeObserver(tabBarHeight).observe($('nav'));
    addEventListener('resize', tabBarHeight);
    finder($('find'), $('finder-list'), { search, onPick: pick });
    // "where is this stat": jump to the tab, switch on the right choice inside it, and flash the heading
    statFinder($('stat-input'), $('stat-list'), entry => {
        if (!state.match || !VIEWS[entry.view]) return;
        Object.assign(state.ui, entry.ui);
        showView(entry.view);
        settle();
        reveal(entry.find);
    });
    addEventListener('popstate', back);
    route();
}

// an image that failed (a dropped connection, a restart on the server) gets one more try instead of staying broken
addEventListener('error', event => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement)) return;
    if (image.dataset.retried) { image.classList.add('missing'); return; }   // still broken after the second try (a copy without Valve's art): no broken-image icon
    image.dataset.retried = '1';
    setTimeout(() => { const src = image.getAttribute('src'); image.removeAttribute('src'); image.setAttribute('src', src); }, 1500);
}, true);

installCards();
linkTimes($('view'));
// the manifest only matters for "install as app", so it is requested after the page is up instead of competing with the first screen
addEventListener('load', () => setTimeout(() => document.head.append(h('link', { rel: 'manifest', href: '/app/manifest.webmanifest' })), 2500));
const begin = () => start().catch(error => note(`Something went wrong: ${error.message}`, begin));
begin();
addEventListener('online', () => { if (!state.match) begin(); });
