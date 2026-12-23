// Every match time written anywhere on a page ("At 38:35, 4 fell") becomes a link that opens Follow the souls at that moment.
// Done in one place, over the text, so a new line with a time in it is clickable without anyone remembering to make it so.
import { h, state, draw, showView } from './core.js';

const TIME = /\b(\d{1,2}):([0-5]\d)\b/g;
const SKIP = 'button, a, select, option, svg, input, .story';

function open(seconds) {
    state.ui['story-' + state.match.id] = seconds;
    state.ui.holdStory = true;
    showView('story');
    scrollTo(0, 0);
}

function link(text, duration) {
    const parts = [];
    let from = 0;
    for (const found of text.matchAll(TIME)) {
        const seconds = Number(found[1]) * 60 + Number(found[2]);
        if (seconds > duration + 5) continue;
        const button = h('button', { type: 'button', class: 'at-time', title: `Watch ${found[0]} in Follow the souls`, onclick: () => open(seconds) }, found[0]);
        const end = found.index + found[0].length;
        // a full stop or comma right after the time stays on its line instead of wrapping on its own
        const after = /^[.,;!?)]+/.exec(text.slice(end))?.[0] || '';
        parts.push(text.slice(from, found.index), after ? h('span', { class: 'nobr' }, button, after) : button);
        from = end + after.length;
    }
    return parts.length ? [...parts, text.slice(from)].filter(p => p !== '') : null;
}

function linkIn(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.nodeValue.includes(':') && !node.parentElement.closest(SKIP)) found.push(node);
    }
    for (const node of found) {
        const parts = link(node.nodeValue, state.match.duration);
        if (parts) node.replaceWith(...parts);
    }
}

/** Watches the page: whatever is put into it, now or once its data arrives, gets its times linked. */
export function linkTimes(view) {
    const watcher = new MutationObserver(() => {
        if (!state.match || state.view === 'story' || state.view === 'friends') return;
        linkIn(view);
    });
    watcher.observe(view, { childList: true, subtree: true });
}
