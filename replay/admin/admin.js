// The control room: plain DOM, text only (textContent), no HTML built from data.
const root = document.getElementById('root');
const el = (tag, props = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids.flat().filter(k => k != null && k !== false));
    return node;
};
async function api(path, method = 'GET', body) {
    const response = await fetch('/admin/api/' + path, {
        method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Admin': '1' },
        body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error || `Error ${response.status}`), { status: response.status });
    return data;
}
const ago = ms => { const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); return s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)} min` : s < 172800 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} days`; };
const stat = (value, label, cls = '') => el('div', { className: 'stat' }, el('b', { className: cls, textContent: String(value) }), el('span', { textContent: label }));

function passwordForm(title, button, submit, hint) {
    const input = el('input', { type: 'password', autocomplete: button === 'Set password' ? 'new-password' : 'current-password', placeholder: 'Password', 'aria-label': 'Password' });
    const message = el('p', { className: 'msg', role: 'status' });
    const form = el('form', { className: 'row' }, input, el('button', { type: 'submit', textContent: button }));
    form.onsubmit = async event => {
        event.preventDefault();
        try { await submit(input.value); } catch (error) { message.textContent = error.message; message.className = 'msg bad'; }
    };
    return el('section', { className: 'panel' }, el('h2', { textContent: title }), hint && el('p', { textContent: hint }), form, message);
}

async function show() {
    const state = await api('state');
    if (!state.configured) {
        return root.replaceChildren(el('h1', { textContent: 'Soul Ledger control room' }), state.canSetUp
            ? passwordForm('Choose your password', 'Set password', async password => { await api('setup', 'POST', { password }); show(); }, 'Pick one only you know, at least 10 characters. It is stored as a hash on this PC.')
            : el('section', { className: 'panel' }, el('p', { textContent: 'The control room is not set up yet. Open http://127.0.0.1:8126/admin on the PC itself to choose a password.' })));
    }
    if (!state.signedIn) {
        return root.replaceChildren(el('h1', { textContent: 'Soul Ledger control room' }),
            passwordForm('Sign in', 'Sign in', async password => { await api('login', 'POST', { password }); show(); }));
    }
    dashboard();
}

function toggleTheme() {
    const night = (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day')) === 'night';
    const next = night ? 'day' : 'night';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('soul.theme', next); } catch { /* private window */ }
    show();
}

let timer;
async function dashboard() {
    clearInterval(timer);
    const message = el('p', { className: 'msg', role: 'status' });
    const say = (text, cls = '') => { message.textContent = text; message.className = `msg ${cls}`; };
    const input = el('input', { placeholder: 'Steam profile link, name, Steam64 id or account id', 'aria-label': 'Steam profile to add' });
    const add = el('form', { className: 'row' }, input, el('button', { type: 'submit', textContent: 'Add friend' }));
    add.onsubmit = async event => {
        event.preventDefault();
        say('Looking up the profile');
        try { const found = await api('players', 'POST', { input: input.value }); input.value = ''; say(`Added ${found.name} (${found.accountId}). Their matches join the queue now.`, 'good'); refresh(); }
        catch (error) { say(error.message, 'bad'); }
    };
    // made once, so the half-typed address survives the page refreshing itself
    const discordInput = el('input', { type: 'password', placeholder: 'https://discord.com/api/webhooks/...', autocomplete: 'off', ariaLabel: 'Discord webhook address' });
    const body = el('div', { style: 'display:grid;gap:16px' });
    root.replaceChildren(el('div', { className: 'row' }, el('h1', { textContent: 'Soul Ledger control room' }), el('button', { className: 'ghost', textContent: document.documentElement.dataset.theme === 'night' ? 'Day edition' : 'Night edition', onclick: toggleTheme }), el('button', { className: 'ghost', textContent: 'Sign out', onclick: async () => { await api('logout', 'POST'); show(); } })), body,
        el('section', { className: 'panel' }, el('h2', { textContent: 'Add a friend' }), add, message));

    async function refresh() {
        let s, l;
        try { [s, l] = await Promise.all([api('status'), api('logs?lines=150')]); } catch (error) { if (error.status === 401) return show(); throw error; }
        const q = s.fetcher.queue, f = s.fetcher;
        const act = (label, path, payload) => el('button', { textContent: label, onclick: async () => { try { await api(path, 'POST', payload); say(`${label}: done`, 'good'); refresh(); } catch (e) { say(e.message, 'bad'); } } });
        body.replaceChildren(
            el('section', { className: 'panel' }, el('h2', { textContent: 'Health' }), el('div', { className: 'grid' },
                stat(`${Math.round(s.uptime / 60)} min`, 'site uptime'),
                s.supervisor.tunnel ? stat(s.supervisor.tunnel.running ? 'up' : 'down', `tunnel (restarts: ${s.supervisor.tunnel.restarts})`, s.supervisor.tunnel.running ? 'good' : 'bad') : stat('off', 'tunnel (test copy)', 'warn'),
                s.bot ? stat(s.bot.state === 'ready' ? 'ready' : s.bot.state, s.bot.account ? `Steam bot (${s.bot.account})` : 'Steam bot (not set up)', s.bot.state === 'ready' ? 'good' : 'warn') : null, stat(`${s.freeGb} GB`, 'disk free', s.freeGb < 20 ? 'warn' : ''), stat(s.backup ? (s.backup.ok ? `${ago(s.backup.at)} ago` : 'FAILED') : 'not yet', s.backup && !s.backup.ok ? `last backup: ${s.backup.error}` : 'last backup', s.backup && !s.backup.ok ? 'bad' : ''), stat(`${s.memoryMb} MB`, 'server memory'))),
            el('section', { className: 'panel' }, el('h2', { textContent: 'Downloader' }),
                el('p', { textContent: `${f.paused ? 'Paused' : f.phase}${f.job ? `, match ${f.job.id}` : ''} ${f.since ? `(${ago(f.since)} ago)` : ''}. ${f.lastError ? 'Last error: ' + f.lastError : ''}` }),
                el('div', { className: 'grid' }, stat(q.read ?? 0, 'read'), stat(q.upgrade ?? 0, 'to refresh with new data'), stat(q.keyQueue ?? 0, 'in the key queue'), stat(q.downloadQueue ?? 0, 'in the download queue'), stat(q.gone ?? 0, 'expired'), stat(q.failed ?? 0, 'failed')),
                el('p', {}), el('div', { className: 'row' }, act(f.paused ? 'Resume' : 'Pause', 'fetch', { action: f.paused ? 'resume' : 'pause' }), act('Check histories now', 'fetch', { action: 'refresh' }), act('Restart tunnel', 'tunnel/restart'))),
            el('section', { className: 'panel' }, el('h2', { textContent: `Discord alerts: ${s.discord ? 'on' : 'off'}` }),
                el('p', { textContent: 'A short post for each new match. Paste a channel webhook address: it is stored on this PC and never shown again.' }),
                el('div', { className: 'row' }, discordInput,
                    el('button', { textContent: 'Save', onclick: async () => { try { await api('discord', 'POST', { url: discordInput.value }); discordInput.value = ''; say('Discord webhook saved', 'good'); refresh(); } catch (e) { say(e.message, 'bad'); } } }),
                    s.discord ? act('Send a test', 'discord', { test: true }) : null, s.discord ? act('Turn off', 'discord', { url: '' }) : null)),
            el('section', { className: 'panel' }, el('h2', { textContent: 'Full match data' }),
                el('div', { className: 'grid' }, stat(s.data.full, 'matches have it'), stat(s.data.waiting, 'still to re-read'), stat(s.data.deprecated, 'deprecated, replay gone'), stat(`${s.data.gb.toFixed(1)} GB`, 'on this disk')),
                el('p', { textContent: `Replay keys saved: ${s.data.keys.map(k => `${k.n} from ${k.source}`).join(', ') || 'none yet'}` })),
            el('section', { className: 'panel' }, el('h2', { textContent: `Friends (${s.players.length})` }), el('table', {}, ...s.players.map(p => el('tr', {},
                el('td', { textContent: p.name }), el('td', { textContent: String(p.account_id) }), el('td', { textContent: p.source }),
                el('td', {}, el('button', { className: 'ghost', textContent: 'Remove', onclick: async () => { if (confirm(`Remove ${p.name}? Their matches stay, but no new ones are fetched.`)) { await api(`players/${p.account_id}`, 'DELETE'); refresh(); } } })))))),
            el('section', { className: 'panel' }, el('h2', { textContent: 'Log' }), el('pre', { textContent: l.log || '(empty)' })));
    }
    await refresh();
    timer = setInterval(() => refresh().catch(() => {}), 30000);
}
show().catch(error => root.replaceChildren(el('p', { textContent: `Could not load: ${error.message}` })));
