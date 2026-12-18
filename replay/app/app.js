import { $, h, store, state, draw, tint, heroArt, teamName } from './core.js';
import { yourStory, section, ticker } from './press.js';
import { matchPage } from './front.js';
import { scoreboard, souls, damage } from './views-a.js';
import { installCards } from './cards.js';
import { usualPanel } from './usual.js';
import { linkTimes } from './times.js';
import { finder } from './finder.js';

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

function chrome() {
    const m = state.match;
    $('nav').replaceChildren(...Object.entries(VIEWS).map(([key, [label]]) =>
        h('button', { type: 'button', 'aria-pressed': String(state.view === key), onpointerenter: () => { if (VIEWS[key][2] && ready[key] === undefined) viewFunction(key); }, onclick: () => { state.view = key; location.hash = key; draw(); } }, label)));
    // on a phone the menu is one row: keep the chosen tab in sight
    const chosen = $('nav').querySelector('[aria-pressed="true"]');
    if (chosen) $('nav').scrollLeft += chosen.getBoundingClientRect().left - $('nav').getBoundingClientRect().left - ($('nav').clientWidth - chosen.offsetWidth) / 2;
    // the hero picker belongs to one match: the Friends page has no use for its band
    $('heroes').style.display = state.view === 'friends' ? 'none' : '';
    if (state.view === 'friends') {
        $('score').replaceChildren();
        $('heroes').replaceChildren();
        $('edition').textContent = 'The friends edition';
        return;
    }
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
        return h('div', { class: 'section-head' }, h('span', { class: 'kicker' }, kicker), h('h2', { class: 'splash' }, title), h('p', { class: 'deck' }, deck));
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

const note = (text, retry) => $('view').replaceChildren(h('div', { class: 'note', role: retry ? 'alert' : 'status', 'aria-live': 'polite' },
    h('p', { class: 'dim' }, text), retry && h('button', { type: 'button', onclick: retry }, 'Try again')));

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
    clearInterval(state.timer);
    state.stop?.();
    $('heroes').replaceChildren();
    $('score').replaceChildren();
    $('view').replaceChildren(loader());
    let match;
    try {
        match = await getJson('/api/match/' + id);
    } catch (error) {
        if ($('match').value === id) note(error.message, () => load(id));
        return;
    }
    if ($('match').value !== id) return;   // you picked another match meanwhile
    state.match = match;
    const link = new URL(location.href);
    link.searchParams.set('match', id);
    history.replaceState(null, '', link);
    const who = Number(state.who);
    const remembered = state.match.heroes.find(x => who && state.match.accounts?.[x] === who)
        || state.match.heroes.find(x => state.match.players[x] === store.get('player'));
    state.focus = remembered || state.match.heroes[0];
    $('tape').replaceChildren(...ticker(state.match));
    draw();
}

function setTheme(name) {
    document.documentElement.dataset.theme = name;
    $('theme').textContent = name === 'night' ? 'Day edition' : 'Night edition';
    store.set('theme', name);
}

async function start() {
    setTheme(store.get('theme') || 'day');
    $('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'night' ? 'day' : 'night');
    // everything the first screen needs is requested at once
    const [assets, map, matches, session] = await Promise.all([
        getJson('/img/assets.json').catch(() => state.assets), getJson('/img/map.json').catch(() => null),
        getJson('/api/matches'), getJson('/api/session').catch(() => ({ local: false, owner: null }))]);
    state.assets = assets;
    state.deprecated = new Set(matches.filter(m => m.deprecated).map(m => m.id));   // matches whose replay is gone: they keep their old, smaller data
    state.assets.map = map;
    // the friends page names everyone we follow: only the PC running the site sees it
    if (!session.local) delete VIEWS.friends;
    state.view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'front';
    chrome();
    // the pinned maps sit below the tab bar, which wraps to one, two or three rows depending on the window
    const tabBarHeight = () => document.documentElement.style.setProperty('--nav-h', `${getComputedStyle($('nav')).position === 'sticky' ? $('nav').offsetHeight : 0}px`);
    new ResizeObserver(tabBarHeight).observe($('nav'));
    addEventListener('resize', tabBarHeight);
    const when = ms => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    // nobody is picked for a visitor; the PC running the site starts on its owner
    const setWho = (id, name = '') => { state.who = id; $('who').value = name; };
    const search = text => getJson('/api/search?q=' + encodeURIComponent(text), 1);
    const remembered = store.get('who') ?? (session.owner ? String(session.owner) : '');
    state.who = remembered;
    if (remembered) search(remembered).then(found => { if (state.who === remembered && found[0]) $('who').value = found[0].name; else if (!found[0]) setWho('')}).catch(() => {});

    const fill = () => {
        const who = state.who;
        const shown = who ? matches.filter(m => m.who[who]) : matches;
        $('match').replaceChildren(...shown.map(m => {
            if (m.pending) {
                // not read yet: listed so you can see it exists, but there is nothing to open
                const waiting = new Option(`${m.id}, ${m.started ? when(m.started) : 'date unknown'}, not downloaded yet (${m.pending})`, m.id);
                waiting.disabled = true;
                return waiting;
            }
            const mine = m.who[who];
            const label = m.started ? when(m.started) + (mine ? `, ${mine[0]}, ${mine[1] ? 'won' : 'lost'}` : '') : 'not read yet';
            return new Option(`${m.id}, ${label}${m.deprecated ? ' \u00b7 deprecated' : m.upgrading ? ' \u00b7 older data' : ''}`, m.id);
        }));
        return shown;
    };
    const wanted = new URLSearchParams(location.search).get('match');
    const first = async () => {
        let shown = fill().filter(m => !m.pending);
        // a shared link wins over the remembered player: show everyone if the match is not theirs
        if (wanted && !shown.some(m => m.id === wanted) && matches.some(m => m.id === wanted && !m.pending)) {
            setWho('');
            shown = fill().filter(m => !m.pending);
        }
        const link = shown.find(m => m.id === wanted);
        if (link) $('match').value = link.id;
        else if (shown.length) $('match').value = shown[0].id;
        if (shown.length) await load(link ? link.id : shown[0].id);
        else note('No matches for this player yet. New editions arrive as replays are collected: check back later.');
    };
    $('match').onchange = () => load($('match').value);
    finder($('who'), $('finder-list'), { search, onPick: item => { setWho(item ? String(item.account_id) : '', item ? item.name : ''); store.set('who', state.who); first(); } });
    await first();
}

// an image that failed (a dropped connection, a restart on the server) gets one more try instead of staying broken
addEventListener('error', event => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || image.dataset.retried) return;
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
