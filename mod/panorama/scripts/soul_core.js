// Shared by the match HUD and the post-match tab: bag-owner guess, totals, tables.
var SoulCore = (function () {
    "use strict";
    var BAG_MEMORY_SECONDS = 120;     // assumption: an older bag is no longer lying around
    var OTHER_SIDE = { friendly: "enemy", enemy: "friendly", team_1: "team_2", team_2: "team_1" };

    // ---- pure logic (mirrors ledger.py, tested by test.js) ----

    function kindOf(e) {
        var label = (e.victim || "").toUpperCase();
        if (e.pickup || label === "SOUL BAG") return "bag";
        if (label.charAt(label.length - 1) === "!" || e.special) return "other";
        return e.killer && label ? "kill" : "other";
    }

    // The game never exposes whose bag it was: prefer a death the picker caused, else the latest one.
    function guessOwner(bag, deaths) {
        var stolen = bag.stolen || bag.side === "enemy";
        var open = deaths.filter(function (d) {
            return !d.claimed && bag.t - d.t <= BAG_MEMORY_SECONDS &&
                (!d.side || !bag.side || (d.side === bag.side) === stolen);
        });
        if (!open.length) return "?";
        var own = open.filter(function (d) { return d.killer === bag.killer || d.assists.indexOf(bag.killer) >= 0; });
        var death = (own.length ? own : open).pop();
        death.claimed = true;
        return death.victim;
    }

    // players = { byName: {UPPER NAME: hero}, byId: {heroid: hero} }
    function compute(entries, players) {
        var heroes = {}, seen = {}, deaths = [], events = [], teams = {};
        Object.keys(players.byId).forEach(function (id) { heroes[players.byId[id]] = true; });
        var anyHeroes = Object.keys(heroes).length > 0;
        function named(name) { return players.byName[(name || "").toUpperCase()] || name; }
        entries.forEach(function (raw) {
            // rewinding a replay shows the same entry again
            var key = [raw.killer, raw.victim, raw.souls, raw.assists.join(",")].join("|");
            if (raw.souls && seen[key]) return;
            seen[key] = true;
            var e = {
                killer: named(raw.killer), victim: named(raw.victim), souls: raw.souls, side: raw.side,
                pickup: raw.pickup, stolen: raw.stolen, special: raw.special, t: raw.t,
                assists: raw.assists.map(function (id) { return players.byId[id] || "hero " + id; })
            };
            var what = kindOf(e);
            if (what === "kill" && anyHeroes && !heroes[e.victim]) what = "other";
            var from;
            if (what === "kill") {
                deaths.push(e);
                if (e.side) {
                    teams[e.victim] = OTHER_SIDE[e.side];
                    if (heroes[e.killer]) teams[e.killer] = e.side;
                }
                from = e.victim;
            } else if (what === "bag") {
                from = guessOwner(e, deaths);
            } else return;
            events.push({ type: what, from: from, to: anyHeroes && !heroes[e.killer] ? "Not a hero" : e.killer, souls: e.souls });
        });
        return { heroes: Object.keys(heroes).sort(), teams: teams, events: events };
    }

    function sum(events, from, to, type) {
        return events.reduce(function (n, e) {
            return (!from || e.from === from) && (!to || e.to === to) && (!type || e.type === type) &&
                (from && to ? true : e.from !== e.to) ? n + e.souls : n;
        }, 0);
    }

    function label(row, text, cls) {
        var l = $.CreatePanel("Label", row, "");
        l.text = String(text);
        l.AddClass("cell");
        if (cls) cls.split(" ").forEach(function (c) { if (c) l.AddClass(c); });
        return l;
    }

    function tableRow(table, cells) {
        var row = $.CreatePanel("Panel", table, "");
        row.AddClass("row");
        cells.forEach(function (c) { label(row, c[0], c[1]); });
    }

    function render(panel, data, filter) {
        var ev = data.events;
        var color = function (h) { var s = data.teams[h]; return s === "friendly" || s === "team_1" ? "us" : s ? "them" : ""; };
        var order = data.heroes.slice().sort(function (a, b) { return color(b).localeCompare(color(a)) || a.localeCompare(b); });
        var short = function (h) { return h.slice(0, 6); };

        var matrix = panel.FindChildTraverse("Matrix");
        matrix.RemoveAndDeleteChildren();
        tableRow(matrix, [["got / from", "name"]].concat(order.map(function (h) { return [short(h), color(h)]; }), [["Total", "total"]]));
        order.forEach(function (to) {
            tableRow(matrix, [[to, "name " + color(to)]].concat(
                order.map(function (from) { return [sum(ev, from, to, filter) || "", from === to ? "dim" : ""]; }),
                [[sum(ev, null, to, filter), "total"]]));
        });

        var table = panel.FindChildTraverse("Totals");
        table.RemoveAndDeleteChildren();
        tableRow(table, [["Hero", "name"], ["Got kill", ""], ["Got bag", ""], ["Gave kill", ""], ["Gave bag", ""], ["Net", "total"]]);
        order.map(function (h) {
            var v = [sum(ev, null, h, "kill"), sum(ev, null, h, "bag"), sum(ev, h, null, "kill"), sum(ev, h, null, "bag")];
            return { h: h, v: v, net: v[0] + v[1] - v[2] - v[3] };
        }).sort(function (a, b) { return b.net - a.net; }).forEach(function (s) {
            tableRow(table, [[s.h, "name " + color(s.h)], [s.v[0], ""], [s.v[1], ""], [s.v[2], ""], [s.v[3], ""], [(s.net > 0 ? "+" : "") + s.net, "total"]]);
        });
    }

    return { compute: compute, sum: sum, render: render };
})();
if (typeof module !== "undefined") module.exports = SoulCore;
