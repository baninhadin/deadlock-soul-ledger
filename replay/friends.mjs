// The Friends tab: every listed player's record over all the matches on file, and how each pair of them does together and against each other.
// Only listed friends appear in the result; strangers in the same lobby are never named or counted.
import { breakdown } from './app/mark.js';

/** One read match down to what the totals need, for the listed accounts only. */
export function digestMatch(d, friendAccounts, combat = null) {
    const accountOf = hero => String(d.accounts?.[hero] ?? '');
    const isFriend = hero => friendAccounts.has(accountOf(hero));
    // placement among the whole lobby by our own mark (1 = best); strangers are ranked but not reported
    const place = Object.fromEntries(breakdown(d).map((row, i) => [row.x, { place: i + 1, given: row.given }]));
    const rows = d.heroes.filter(isFriend).map(hero => {
        const s = d.summary[hero];
        // aim and parries come from the full extract; a match without it simply does not count towards them
        const own = combat?.custom?.[hero], seat = combat?.heroes?.indexOf(hero);
        const aim = own ? {
            shots: own['Enemy Hero Accuracy##Shots'] || 0, hits: own['Enemy Hero Accuracy##Hits'] || 0, heads: own['Enemy Hero Accuracy##Headshots'] || 0,
            parries: own['Parry Success'] || 0, gotParried: (combat.parries || []).filter(p => p[2] === seat).length,
        } : null;
        return {
            aim, items: (d.builds?.[hero] || []).filter(i => i.kind === 'item' && !i.sold).map(i => i.name), soulsAt10: soulsAt(d, hero, 600),
            account: accountOf(hero), hero, team: d.teams[hero], won: d.teams[hero] === d.winner,
            kills: s.kills, deaths: s.deaths, assists: s.assists, damage: s.playerDamage, netWorth: s.netWorth,
            heroHits: s.heroBulletsHit || 0, heroCrits: s.heroBulletsHitCrit || 0, shotsHit: s.shotsHit || 0, shotsMissed: s.shotsMissed || 0,
            place: place[hero].place, given: place[hero].given, mvp: s.mvpRank || 0, lobby: d.heroes.length,
        };
    });
    // souls that changed hands between two listed players: [victim, taker, as enemies or as teammates]
    const flows = {};
    for (const e of d.events || []) {
        if (e.from === e.to || !isFriend(e.from) || !isFriend(e.to)) continue;
        const key = `${accountOf(e.from)}>${accountOf(e.to)}>${d.teams[e.from] === d.teams[e.to] ? 'ally' : 'enemy'}`;
        flows[key] = (flows[key] || 0) + e.souls;
    }
    return { id: String(d.id), started: d.started, minutes: d.duration / 60, winner: d.winner, rows, flows };
}

/** Net worth at a second, between the 3-minute snapshots; null when the match was shorter or has no record. */
function soulsAt(d, hero, second) {
    const times = [0, ...(d.times || [])], values = [0, ...(d.series?.[hero]?.netWorth || [])];
    const i = times.findIndex(t => t >= second);
    if (i < 1 || values[i] === undefined) return null;
    return Math.round(values[i - 1] + (values[i] - values[i - 1]) * (second - times[i - 1]) / Math.max(1, times[i] - times[i - 1]));
}

/** One person's usual game on one hero, and the items they finished with most, with how often those games were won. */
function usual(games) {
    const n = games.length, early = games.filter(g => g.soulsAt10 != null);
    const items = new Map();
    for (const g of games) for (const name of new Set(g.items || [])) {
        const e = items.get(name) || { name, games: 0, wins: 0 };
        e.games++;
        e.wins += g.won ? 1 : 0;
        items.set(name, e);
    }
    const enough = Math.max(3, Math.ceil(n * .2));
    return {
        hero: games[0].hero, games: n, wins: sum(games, g => g.won ? 1 : 0),
        average: {
            kills: ratio(sum(games, g => g.kills), n), deaths: ratio(sum(games, g => g.deaths), n), assists: ratio(sum(games, g => g.assists), n),
            damage: ratio(sum(games, g => g.damage), n), netWorth: ratio(sum(games, g => g.netWorth), n),
            soulsAt10: early.length ? ratio(sum(early, g => g.soulsAt10), early.length) : null,
            damagePerMin: ratio(sum(games, g => g.damage), sum(games, g => g.minutes)),
        },
        items: [...items.values()].filter(e => e.games >= enough).sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games).slice(0, 10),
    };
}

const sum = (list, pick) => list.reduce((n, x) => n + pick(x), 0);
const ratio = (a, b) => b ? a / b : 0;

function person(account, name, games) {
    const n = games.length;
    const byHero = new Map();
    for (const g of games) {
        const e = byHero.get(g.hero) || { hero: g.hero, games: 0, wins: 0, kills: 0, deaths: 0, assists: 0 };
        e.games++; e.wins += g.won ? 1 : 0; e.kills += g.kills; e.deaths += g.deaths; e.assists += g.assists;
        byHero.set(g.hero, e);
    }
    const minutes = sum(games, g => g.minutes);
    const results = games.map(g => g.won);                          // newest first
    let streak = 0;
    for (const won of results) { if (won === results[0]) streak++; else break; }
    let best = 0, run = 0;
    for (const won of results) { run = won ? run + 1 : 0; best = Math.max(best, run); }
    const aimed = games.filter(g => g.aim);
    const perHero = [...byHero.keys()].map(hero => games.filter(g => g.hero === hero)).filter(list => list.length >= 3).sort((a, b) => b.length - a.length).map(usual);
    return {
        perHero,
        aim: aimed.length ? {
            games: aimed.length, hitRate: ratio(sum(aimed, g => g.aim.hits), sum(aimed, g => g.aim.shots)), headRate: ratio(sum(aimed, g => g.aim.heads), sum(aimed, g => g.aim.hits)),
            parries: ratio(sum(aimed, g => g.aim.parries), aimed.length), gotParried: ratio(sum(aimed, g => g.aim.gotParried), aimed.length),
        } : null,
        account, name, games: n, wins: sum(games, g => g.won ? 1 : 0),
        winRate: ratio(sum(games, g => g.won ? 1 : 0), n),
        kills: ratio(sum(games, g => g.kills), n), deaths: ratio(sum(games, g => g.deaths), n), assists: ratio(sum(games, g => g.assists), n),
        kda: ratio(sum(games, g => g.kills + g.assists), Math.max(1, sum(games, g => g.deaths))),
        damagePerMin: ratio(sum(games, g => g.damage), minutes), soulsPerMin: ratio(sum(games, g => g.netWorth), minutes),
        headshot: ratio(sum(games, g => g.heroCrits), sum(games, g => g.heroHits)),
        accuracy: ratio(sum(games, g => g.shotsHit), sum(games, g => g.shotsHit + g.shotsMissed)),
        place: ratio(sum(games, g => g.place), n), firsts: sum(games, g => g.place === 1 ? 1 : 0), topThree: sum(games, g => g.place <= 3 ? 1 : 0),
        mvps: sum(games, g => g.mvp === 1 ? 1 : 0), keyPlayer: sum(games, g => g.mvp > 1 ? 1 : 0),
        gaveAway: ratio(sum(games, g => g.given), n), minutesPerGame: ratio(minutes, n),
        streak: { won: results[0] ?? false, length: streak }, bestStreak: best,
        recentWinRate: ratio(results.slice(0, 10).filter(Boolean).length, Math.min(10, n)),
        heroes: [...byHero.values()].sort((a, b) => b.games - a.games || b.wins - a.wins).slice(0, 6)
            .map(e => ({ hero: e.hero, games: e.games, wins: e.wins, kda: ratio(e.kills + e.assists, Math.max(1, e.deaths)) })),
        recent: games.slice(0, 12).map(g => ({ id: g.id, started: g.started, hero: g.hero, won: g.won, kills: g.kills, deaths: g.deaths, assists: g.assists, place: g.place })),
    };
}

/** digests: newest first. people: [{ account_id, name }]. */
export function buildFriends(digests, people) {
    const perPerson = new Map(people.map(p => [String(p.account_id), []]));
    const pairs = new Map();
    const ids = people.map(p => String(p.account_id));
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        pairs.set(`${ids[i]}|${ids[j]}`, { a: ids[i], b: ids[j], together: 0, togetherWins: 0, against: 0, aWins: 0, aLostToB: 0, bLostToA: 0, aLostToBAlly: 0, bLostToAAlly: 0 });
    }
    for (const d of digests) {
        for (const r of d.rows) perPerson.get(r.account)?.push({ ...r, id: d.id, started: d.started, minutes: d.minutes });
        for (const pair of pairs.values()) {
            const a = d.rows.find(r => r.account === pair.a), b = d.rows.find(r => r.account === pair.b);
            if (!a || !b) continue;
            if (a.team === b.team) { pair.together++; pair.togetherWins += a.won ? 1 : 0; } else { pair.against++; pair.aWins += a.won ? 1 : 0; }
            pair.aLostToB += d.flows[`${pair.a}>${pair.b}>enemy`] || 0;
            pair.bLostToA += d.flows[`${pair.b}>${pair.a}>enemy`] || 0;
            pair.aLostToBAlly += d.flows[`${pair.a}>${pair.b}>ally`] || 0;
            pair.bLostToAAlly += d.flows[`${pair.b}>${pair.a}>ally`] || 0;
        }
    }
    const names = new Map(people.map(p => [String(p.account_id), p.name]));
    return {
        matches: digests.length,
        first: digests.at(-1)?.started ?? 0, last: digests[0]?.started ?? 0,
        people: people.map(p => person(String(p.account_id), p.name, perPerson.get(String(p.account_id)))).filter(p => p.games),
        pairs: [...pairs.values()].filter(p => p.together + p.against).map(p => ({ ...p, aName: names.get(p.a), bName: names.get(p.b) })),
    };
}
