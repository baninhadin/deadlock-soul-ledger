// The player box: type a name, an account id or a Steam profile link and matching players are suggested as you type.
// The server only ever answers a search, it never sends the whole list.
import { h } from './core.js';

/** `search(text)` returns [{ account_id, name }]; `onPick(item)` gets one of them, or null when the box was emptied (everyone). */
export function finder(input, list, { search, onPick }) {
    let items = [], active = -1, timer = 0, ticket = 0;
    const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const mark = index => {
        active = index;
        [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === index)));
        if (index >= 0) input.setAttribute('aria-activedescendant', `finder-${index}`); else input.removeAttribute('aria-activedescendant');
    };
    const pick = item => { input.value = item.name; close(); onPick(item); };
    const paint = note => {
        list.replaceChildren(...(items.length
            ? items.map((item, i) => h('li', { id: `finder-${i}`, role: 'option', 'aria-selected': 'false', onmousedown: event => { event.preventDefault(); pick(item); } }, item.name))
            : [h('li', { class: 'finder-note', role: 'presentation' }, note)]));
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
            paint(text.length < 2 ? 'Keep typing' : /^\d{5,}$/.test(text) || /steamcommunity/i.test(text) ? 'Not followed yet' : 'No one by that name yet');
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
    // the clear button of a search box, or leaving it empty: back to everyone
    input.addEventListener('search', () => { if (!input.value.trim()) { close(); onPick(null); } });
    input.addEventListener('change', () => { if (!input.value.trim()) onPick(null); });
    input.addEventListener('blur', () => setTimeout(close, 120));
}
