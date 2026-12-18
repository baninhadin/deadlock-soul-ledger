// What a list or a search result needs to show about a match without opening it. Made once when the match is stored.
//   dur: length in seconds     win: 1 or 2 (0 if unknown)     k: kills of each side     h: the heroes of each side
//   p: every account in the match -> [hero, side, kills, deaths, assists, name]
export function makeCard(d) {
    const heroes = d.heroes || Object.keys(d.teams || {});
    const k = [0, 0], h = [[], []], p = {};
    for (const hero of heroes) {
        const side = d.teams?.[hero] === 'team_1' ? 0 : 1, s = d.summary?.[hero] || {};
        k[side] += s.kills || 0;
        h[side].push(hero);
        const account = d.accounts?.[hero];
        if (account) p[account] = [hero, side + 1, s.kills || 0, s.deaths || 0, s.assists || 0, d.players?.[hero] || ''];
    }
    return { dur: d.duration || 0, win: d.winner === 'team_1' ? 1 : d.winner === 'team_2' ? 2 : 0, k, h, p };
}
