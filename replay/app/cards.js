// Hover cards for items and abilities, laid out like the in-game shop tooltip:
// a coloured header with the name and price, a stat band, a Passive/Active bar with the cooldown, the description,
// boxed key numbers, and what the item upgrades from or into. Abilities get key-number tiles and the T1/T2/T3 upgrades.
// The text comes from the game's own files (replay/gamedata.py) and is fetched the first time you hover something.
import { $, h, s, icon, nice, num } from './core.js';

let data;
const loadGameData = () => data ||= fetch('/img/gamedata.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));

const GLYPH = {
    heart: 'M8 14S1 9.5 1 5.2A3.7 3.7 0 0 1 8 3.6 3.7 3.7 0 0 1 15 5.2C15 9.5 8 14 8 14z',
    bolt: 'M9.5 1L3 9h4l-1.2 6L13 7H9z',
    shield: 'M8 1l6 2v5c0 3.5-2.6 5.7-6 7-3.4-1.3-6-3.5-6-7V3z',
    chevron: 'M1.5 10L8 3.5 14.5 10l-2 2L8 7.5 3.5 12z',
    diamond: 'M8 1l7 7-7 7-7-7z',
    clock: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zm-.8 2.5h1.6v4.2l3 1.7-.8 1.4-3.8-2.2z',
    target: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zm0 2.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    stack: 'M8 1l7 3.5L8 8 1 4.5zM1 8l7 3.5L15 8l-1.2-.6L8 10.3 2.2 7.4zM1 11.5L8 15l7-3.5-1.2-.6L8 13.8l-5.8-2.9z',
};
// colour and icon for a kind of stat, from the game's own style name for it
const KIND = [
    [/heal|regen/, '#7be495', 'heart'], [/tech|spirit|magic/, '#d9a0ff', 'bolt'], [/armor|resist|barrier|shield/, '#8fd0ff', 'shield'],
    [/move|speed|sprint|dash/, '#6fdcf0', 'chevron'], [/weapon|bullet|melee|fire_rate|damage|dps/, '#ffb35c', 'diamond'], [/range|distance|radius/, '#e9d9b0', 'target'],
];
const kind = name => KIND.find(([rx]) => rx.test(String(name).toLowerCase())) || [null, '#5ef2b4', 'diamond'];
const glyph = (name, color) => s('svg', { class: 'gc-glyph', viewBox: '0 0 16 16', 'aria-hidden': 'true', style: color ? `fill:${color}` : '' }, s('path', { d: GLYPH[name] }));

const SLOT = { weapon: 'Weapon', vitality: 'Vitality', spirit: 'Spirit' };

/** [[text, style]] into spans; '\n' becomes a line break. Text only, nothing is parsed as HTML. */
const prose = (parts, cls = 'gc-text') => h('p', { class: cls }, parts.map(([text, style]) =>
    text === '\n' ? h('br') : style ? h('span', { class: style === 'h' ? 'gc-hl' : 'gc-dim' }, text) : text));

/** a boxed key number: icon, big value, label */
const tile = ([label, value, type]) => {
    const [, color, shape] = kind(type || label);
    return h('div', { class: 'gc-tile' }, h('b', { style: `color:${color}` }, glyph(shape, color), value), h('span', {}, label));
};
const plain = ([label, value]) => h('div', { class: 'gc-plain' }, h('b', {}, value), ' ', label);

function itemCard(name, d, note) {
    const sections = d.sections.map(section => {
        if (section.t === 'innate') {
            return section.rows.length ? h('div', { class: 'gc-band' }, section.rows.map(([label, value]) => h('div', {}, h('b', {}, value), ' ', label))) : null;
        }
        return [
            h('div', { class: 'gc-bar' }, h('span', {}, section.t === 'active' ? 'Active' : 'Passive'),
                section.cd ? h('span', { class: 'gc-cd' }, glyph('clock'), `${section.cd}s`) : null),
            h('div', { class: 'gc-content' },
                section.text && prose(section.text),
                section.key && h('div', { class: 'gc-tiles' }, section.key.map(tile)),
                section.rows.length ? h('div', { class: 'gc-plains' }, section.rows.map(plain)) : null),
        ];
    });
    const relation = (title, names) => names?.length ? h('div', { class: 'gc-rel' }, h('small', {}, title),
        names.map(n => h('div', { class: 'gc-relitem' }, icon(n), h('b', {}, n)))) : null;
    return h('div', { class: `gc ${d.slot}` },
        h('header', { class: 'gc-head' }, h('div', {}, h('b', {}, name), d.cost ? h('span', { class: 'gc-cost' }, num(d.cost)) : null), icon(name)),
        h('div', { class: 'gc-body' }, sections, relation('Upgrades from:', d.from), relation('Upgrades to:', d.into)),
        h('footer', { class: 'gc-foot' }, h('span', {}, `${SLOT[d.slot] || 'Item'} · Tier ${d.tier}`), note ? h('span', {}, note) : null));
}

function abilityCard(name, d, up) {
    const [, cdColor] = kind('cooldown');
    const facts = [...d.facts.map(([type, value]) => h('span', { class: 'gc-fact' }, glyph(type === 'charges' ? 'stack' : 'clock'), value))];
    const reach = d.reach ? h('div', { class: 'gc-reach' }, glyph('target'), d.reach[1]) : null;
    const known = up !== undefined, unlocked = Number(up);       // up: tiers already bought at that point of the match, when we know it
    const tiers = d.upgrades.length ? h('div', { class: 'gc-tiers' }, d.upgrades.map((parts, i) =>
        h('div', { class: `gc-tier tier-${i + 1}${known && i >= unlocked ? ' off' : ''}` }, h('small', {}, glyph('diamond'), i + 1), prose(parts, 'gc-tiertext')))) : null;
    return h('div', { class: 'gc ability' },
        h('header', { class: 'gc-ahead' }, h('div', {}, h('b', {}, name), reach), h('div', { class: 'gc-facts' }, facts)),
        h('div', { class: 'gc-abody' },
            (d.text.length || d.quip) && h('div', { class: 'gc-desc' }, d.text.length ? prose(d.text) : h('p', { class: 'gc-text' }, d.quip)),
            d.blocks.map(block => h('div', { class: 'gc-block' }, block.title && h('small', {}, block.title),
                h('div', { class: 'gc-tiles' }, block.tiles.map(tile)))),
            d.basic.length ? h('div', { class: 'gc-plains' }, d.basic.map(plain)) : null),
        tiers,
        known && d.upgrades.length ? h('p', { class: 'gc-upnote' }, unlocked ? `${unlocked} of ${d.upgrades.length} upgrades bought by then` : 'No upgrades bought yet at this point') : null);
}

export function installCards() {
    const card = h('div', { id: 'card', role: 'tooltip', hidden: true });
    document.body.append(card);
    let shown = null, ticket = 0;
    const hide = () => { ticket++; shown = null; card.hidden = true; };
    document.addEventListener('pointermove', async event => {
        const target = event.target.closest?.('[data-gd]');
        if (!target) return shown && hide();
        const mine = ++ticket;
        const name = nice(target.dataset.gd);
        const info = (await loadGameData())[name];
        if (mine !== ticket) return;
        if (!info) return shown && hide();               // nothing known: the plain tooltip stays
        $('tip').hidden = true;
        if (shown !== target) {
            card.replaceChildren(info.kind === 'item' ? itemCard(name, info, target.closest('[data-note]')?.dataset.note) : abilityCard(name, info, target.closest('[data-up]')?.dataset.up));
            shown = target;
        }
        card.hidden = false;
        // a card taller than the window (an item with many upgrades on a short screen) is scaled down to fit instead of running off the bottom
        const k = card.offsetHeight > innerHeight - 16 ? Math.max(.5, (innerHeight - 16) / card.offsetHeight) : 1;
        card.style.transformOrigin = '0 0';
        card.style.transform = k < 1 ? `scale(${k})` : '';
        const w = card.offsetWidth * k, tall = card.offsetHeight * k;
        card.style.left = Math.max(8, Math.min(event.clientX + 18, innerWidth - w - 8)) + 'px';
        card.style.top = Math.max(8, Math.min(event.clientY + 14, innerHeight - tall - 8)) + 'px';
    });
    document.addEventListener('pointerleave', hide);
    addEventListener('scroll', hide, { passive: true });
}
