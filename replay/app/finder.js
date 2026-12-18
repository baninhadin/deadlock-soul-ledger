// The search box. Type a match id (or its first digits), or a player's Steam id or Steam profile link.
// Results say what they are: a match shows its date, length, result and heroes, a player shows their record.
// Names are not searched, and the server only ever answers a search, it never sends a list.
import { h, face, heroArt } from './core.js';
import { STATUS, ago, dateOf, minutes, result, sidesOf, statusOf } from './format.js';

const steamLink = text => /steamcommunity\.com\//i.test(text);

function describe(item) {
    if (item.type === 'unknown') {
        return h('span', { class: 'f-row' }, h('span', { class: 'f-face f-plus' }, '+'),
            h('span', { class: 'f-text' }, h('strong', {}, `Steam id ${item.id}`, h('em', {}, ' not on the site yet')),
                h('span', {}, 'Add this player and their matches from the last three weeks are collected. It can take a while')),
            h('span', { class: 'f-kind f-chip' }, 'Add player'));
    }
    if (item.type === 'player' && item.tracking) {
        return h('span', { class: 'f-row' }, h('span', { class: 'f-face f-plus' }, '\u2026'),
            h('span', { class: 'f-text' }, h('strong', {}, `Steam id ${item.id}`, h('em', {}, ' being collected')), h('span', {}, 'Added. Their matches show up here as their replays arrive')),
            h('span', { class: 'f-kind' }, 'Player'));
    }
    if (item.type === 'player') {
        const [hero] = item.top[0] || [];
        const record = `${item.games} ${item.games === 1 ? 'match' : 'matches'}, ${Math.round(item.wins / item.games * 100)}% won`;
        return h('span', { class: 'f-row' },
            hero ? h('span', { class: 'f-face' }, face({ teams: {} }, hero)) : h('span', { class: 'f-face' }),
            h('span', { class: 'f-text' },
                h('strong', {}, item.name || `Player ${item.id}`, h('em', {}, ' Steam id ', item.id)),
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

/** `search(text)` returns results; `onPick(item)` gets the one chosen. */
export function finder(input, list, { search, onPick }) {
    let items = [], active = -1, timer = 0, ticket = 0;
    const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const mark = index => {
        active = index;
        [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === index)));
        if (index >= 0) input.setAttribute('aria-activedescendant', list.children[index].id); else input.removeAttribute('aria-activedescendant');
    };
    const pick = item => { close(); input.value = ''; onPick(item); };
    const note = text => {
        if (steamLink(text) && /\/id\//i.test(text)) return 'A profile name link cannot be read. Open the profile and use the link with a long number, steamcommunity.com/profiles/...';
        if (/^\d{1,3}$/.test(text)) return 'Keep typing: a match id has nine digits';
        if (/^\d+$/.test(text) || steamLink(text)) return 'Nothing stored for that yet';
        return 'Paste a match id, a Steam id or a Steam profile link. Names are not searched';
    };
    const paint = text => {
        const id = n => `${list.id}-${n}`;
        list.replaceChildren(...(items.length
            ? items.map((item, i) => h('li', { id: id(i), role: 'option', 'aria-selected': 'false', onmousedown: event => { event.preventDefault(); pick(item); } }, describe(item)))
            : [h('li', { class: 'finder-note', role: 'presentation' }, note(text))]));
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
    };
    input.addEventListener('input', () => {
        clearTimeout(timer);
        const text = input.value.trim();
        if (!text) { close(); return; }
        timer = setTimeout(async () => {
            const mine = ++ticket;
            let found;
            try { found = await search(text); } catch { return; }
            if (mine !== ticket) return;                   // a newer search is already on its way
            items = found;
            paint(text);
            if (items.length === 1) mark(0);
        }, 150);
    });
    input.addEventListener('keydown', event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!items.length || list.hidden) return;
            event.preventDefault();
            mark((active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
        } else if (event.key === 'Enter') {
            if (!list.hidden && items.length) { event.preventDefault(); pick(items[Math.max(0, active)]); }
        } else if (event.key === 'Escape') close();
    });
    input.addEventListener('focus', () => { if (input.value.trim() && items.length) { paint(input.value.trim()); list.hidden = false; } });
    input.addEventListener('blur', () => setTimeout(close, 150));
}
