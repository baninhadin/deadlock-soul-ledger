// The search box. Type a match id (or its first digits), or a player's Steam id or Steam profile link.
// Results say what they are: a match shows its date, length, result and heroes, a player shows their record.
// Names are not searched, and the server only ever answers a search, it never sends a list.
import { h, face, heroArt, store } from './core.js';
import { STATUS, ago, dateOf, minutes, result, sidesOf, statusOf } from './format.js';

const steamLink = text => /steamcommunity\.com\//i.test(text);

/** a small message with a title and a sentence: tone is info, warn or wait */
export const notice = (tone, title, text) => h('span', { class: `note-box tone-${tone}` }, h('strong', {}, title), h('span', {}, text));

function describe(item) {
    if (item.type === 'hint') return notice(item.tone, item.title, item.text);
    if (item.type === 'newmatch') {
        return h('span', { class: 'f-row' }, h('span', { class: 'f-face f-plus' }, '+'),
            h('span', { class: 'f-text' }, h('strong', {}, `Match No. ${item.id}`, h('em', {}, ' not on the site yet')),
                h('span', {}, 'Add this match. Its replay is fetched when a key exists, and it opens here once it has been read')),
            h('span', { class: 'f-kind f-chip' }, 'Add match'));
    }
    if (item.type === 'unknown') {
        return h('span', { class: 'f-row' }, h('span', { class: 'f-face f-plus' }, '+'),
            h('span', { class: 'f-text' }, h('strong', {}, item.via ? `Steam profile "${item.via}"` : `Steam id ${item.id}`, h('em', {}, item.via ? ` Steam id ${item.id}, not on the site yet` : ' not on the site yet')),
                h('span', {}, 'Add this player as a Steam id. Their matches from the last 30 days are listed, and the newest ten are collected')),
            h('span', { class: 'f-kind f-chip' }, 'Add player'));
    }
    if (item.type === 'player' && item.tracking) {
        return h('span', { class: 'f-row' }, h('span', { class: 'f-face f-plus' }, '\u2026'),
            h('span', { class: 'f-text' }, h('strong', {}, item.via ? `Steam profile "${item.via}"` : `Steam id ${item.id}`, h('em', {}, ' being collected')), h('span', {}, 'Added. Their matches show up here as their replays arrive')),
            h('span', { class: 'f-kind' }, 'Player'));
    }
    if (item.type === 'player') {
        const [hero] = item.top[0] || [];
        const record = `${item.games} ${item.games === 1 ? 'match' : 'matches'}, ${Math.round(item.wins / item.games * 100)}% won`;
        return h('span', { class: 'f-row' },
            hero ? h('span', { class: 'f-face' }, face({ teams: {} }, hero)) : h('span', { class: 'f-face' }),
            h('span', { class: 'f-text' },
                h('strong', {}, item.name || `Player ${item.id}`, h('em', {}, item.via ? ` Steam profile "${item.via}", id ${item.id}` : ` Steam id ${item.id}`)),
                h('span', {}, `${record} · last played ${ago(item.last)}`, item.top.length ? ` · plays ${item.top.map(([name]) => name).join(', ')}` : '')),
            h('span', { class: 'f-kind' }, 'Player'));
    }
    const status = STATUS[statusOf(item)];
    const card = item.h ? { h: item.h, k: item.k, win: item.win } : null;
    const sides = card && sidesOf(card);
    return h('span', { class: 'f-row' },
        h('span', { class: 'f-face' }, card && card.win ? face(sides, card.h[card.win - 1][0]) : h('span')),
        h('span', { class: 'f-text' },
            h('strong', {}, `Match No. ${item.id}`),
            h('span', {}, [item.started ? dateOf(item.started) : 'date unknown', card ? minutes(item.dur) : '', card ? result(card) : item.reason].filter(Boolean).join(' · ')),
            card && h('span', { class: 'f-heroes' }, ...card.h[0].map(x => face(sides, x)), h('i', {}, 'against'), ...card.h[1].map(x => face(sides, x)))),
        status ? h('span', { class: 'f-kind f-chip', title: status[1] }, status[0]) : h('span', { class: 'f-kind' }, 'Match'));
}

// the last few players and matches picked, kept in this browser and shown when the box is opened empty
const RECENT = 'recent', RECENT_MAX = 8;
const recents = () => { try { return JSON.parse(store.get(RECENT) || '[]').filter(x => x && (x.type === 'player' || x.type === 'match')); } catch { return []; } };
const remember = item => {
    if (item.type !== 'player' && item.type !== 'match') return;
    if (item.type === 'player' && item.tracking) return;
    const { via, ...keep } = item;
    store.set(RECENT, JSON.stringify([keep, ...recents().filter(x => !(x.type === keep.type && String(x.id) === String(keep.id)))].slice(0, RECENT_MAX)));
};

/** `search(text)` returns results; `onPick(item)` gets the one chosen. */
const freshen = list => { list.classList.remove('stale'); return list; };

export function finder(input, list, { search, onPick }) {
    let items = [], active = -1, timer = 0, ticket = 0;
    const answers = new Map();                                   // text -> { at, found }: typing the same thing again costs nothing
    const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const mark = index => {
        active = index;
        const options = [...list.querySelectorAll('[role="option"]')];
        options.forEach((li, i) => li.setAttribute('aria-selected', String(i === index)));
        if (index >= 0 && options[index]) input.setAttribute('aria-activedescendant', options[index].id); else input.removeAttribute('aria-activedescendant');
    };
    const pick = item => { remember(item); close(); input.value = ''; onPick(item); };
    /** what to say when there is nothing to show: what happened and what to do about it, never just "failed" */
    const nothing = text => {
        if (/^\d{1,3}$/.test(text)) return ['info', 'Keep typing', 'A match id has nine digits. Paste more of it, or a Steam id.'];
        if (/^\d{4,}$/.test(text)) return ['info', 'No match like that here yet', 'No stored match starts with those digits. Paste the whole match id to add it, or a Steam id for a player.'];
        if (/^[A-Za-z0-9_-]{2,64}$/.test(text)) return ['info', `No Steam profile called "${text}"`, 'This looks up Steam custom names, the part after steamcommunity.com/id/. Check the spelling, or paste the whole profile link.'];
        if (steamLink(text)) return ['info', 'Nothing for that link', 'Paste a profile link like steamcommunity.com/profiles/765\u2026 or steamcommunity.com/id/yourname.'];
        return ['info', 'Not something we can look up', 'Type a match id, a Steam id, a Steam profile link, or just the custom name from one, like Puppil from steamcommunity.com/id/Puppil.'];
    };
    const paint = text => {
        const id = n => `${list.id}-${n}`;
        freshen(list).replaceChildren(...(items.length
            ? items.map((item, i) => h('li', { id: id(i), role: 'option', 'aria-selected': 'false', onmousedown: event => { event.preventDefault(); pick(item); } }, describe(item)))
            : [h('li', { class: 'finder-note', role: 'presentation' }, notice(...nothing(text)))]));
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
    };
    input.addEventListener('input', () => {
        clearTimeout(timer);
        const text = input.value.trim();
        if (!text) { close(); return; }
        list.classList.add('stale');                      // what is listed answers the old text: dimmed, and Enter ignores it, until the new answer arrives
        const slow = /^[A-Za-z0-9_-]{2,64}$/.test(text) && !/^\d+$/.test(text) || steamLink(text);
        const known = answers.get(text.toLowerCase());
        timer = setTimeout(async () => {
            const mine = ++ticket;
            let found;
            // a custom profile link is looked up at Steam, which can take a second: say so
            const looking = setTimeout(() => { if (mine === ticket) { items = []; freshen(list).replaceChildren(h('li', { class: 'finder-note', role: 'presentation' }, notice('wait', 'Looking\u2026', 'Checking that with Steam.'))); list.hidden = false; input.setAttribute('aria-expanded', 'true'); } }, 350);
            try {
                if (known && Date.now() - known.at < 30000) found = known.found;
                else { found = await search(text); answers.set(text.toLowerCase(), { at: Date.now(), found }); if (answers.size > 40) answers.delete(answers.keys().next().value); }
            }
            catch { clearTimeout(looking); if (mine === ticket) { items = []; freshen(list).replaceChildren(h('li', { class: 'finder-note', role: 'presentation' }, notice('warn', 'Search is not answering', 'Check your connection and keep typing to try again.'))); list.hidden = false; } return; }
            clearTimeout(looking);
            if (mine !== ticket) return;                   // a newer search is already on its way
            items = found.filter(item => item.type !== 'hint');
            if (!items.length && found.length) { freshen(list).replaceChildren(...found.map(hint => h('li', { class: 'finder-note', role: 'presentation' }, describe(hint)))); list.hidden = false; input.setAttribute('aria-expanded', 'true'); return; }
            paint(text);
            if (items.length === 1) mark(0);
        }, known && Date.now() - known.at < 30000 ? 0 : slow ? 550 : 150);
    });
    input.addEventListener('keydown', event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!items.length || list.hidden) return;
            event.preventDefault();
            mark((active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
        } else if (event.key === 'Enter') {
            if (list.classList.contains('stale')) { event.preventDefault(); return; }
            if (!list.hidden && items.length && (input.value.trim() || active >= 0)) {
                event.preventDefault();
                // adding a player or a match changes things: with more than one choice, Enter waits until one is picked with the arrows or the mouse
                if (active < 0 && items.length > 1 && (items[0].type === 'newmatch' || items[0].type === 'unknown')) return;
                pick(items[Math.max(0, active)]);
            }
        } else if (event.key === 'Escape') close();
    });
    /** an empty box shows what was picked last time */
    const showRecent = () => {
        items = recents();
        if (!items.length) return;
        const id = n => `${list.id}-${n}`;
        freshen(list).replaceChildren(h('li', { class: 'finder-note recent-head', role: 'presentation' }, h('span', {}, 'Recent'),
            h('button', { type: 'button', class: 'recent-clear', onmousedown: event => { event.preventDefault(); store.set(RECENT, '[]'); items = []; close(); } }, 'Clear')),
            ...items.map((item, i) => h('li', { id: id(i), role: 'option', 'aria-selected': 'false', onmousedown: event => { event.preventDefault(); pick(item); } }, describe(item))));
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
    };
    input.addEventListener('focus', () => { if (input.value.trim() && items.length) { paint(input.value.trim()); list.hidden = false; } else if (!input.value.trim()) showRecent(); });
    input.addEventListener('blur', () => setTimeout(close, 150));
}
