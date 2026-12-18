// Soul Ledger: who collected souls from whom, read from the kill feed, shown while the scoreboard is open.
(function () {
    "use strict";
    var DEBUG = true;                 // one console.log line per feed entry, to check numbers offline
    // ---- reading the HUD ----

    var self = $.GetContextPanel();
    var entries = [], players = { byName: {}, byId: {} }, slots = {};
    var ticks = 0, errors = 0, dirty = true, filter = "", pinned = false, panel = null;

    function log(line) { if (DEBUG) $.Msg("[SOUL] " + line); }

    function ancestor(id) {
        for (var p = self; p; p = p.GetParent()) if (p.id === id) return p;
        return null;
    }

    function labelText(parent, cls) {
        var found = parent.FindChildrenWithClassTraverse(cls);
        for (var i = 0; i < found.length; i++) if (found[i].paneltype === "Label") return found[i].text || "";
        return "";
    }

    function readEntry(p) {
        var killerBox = p.FindChildTraverse("KillerContainer");
        if (!killerBox) return null;
        var killer = labelText(killerBox, "killerInfo");
        if (!killer) return null;   // not filled in yet, try again next tick
        var assists = [], box = p.FindChildTraverse("AssistsContainer");
        for (var i = 0; box && i < box.GetChildCount(); i++) {
            var m = /^PlayerAssist(\d+)$/.exec(box.GetChild(i).id);
            if (m) assists.push(Number(m[1]));
        }
        var side = ["friendly", "enemy", "team_1", "team_2"].filter(function (c) { return killerBox.BHasClass(c); })[0] || "";
        return {
            killer: killer,
            victim: labelText(p, "victimInfo"),
            souls: Number(labelText(killerBox, "gold").replace(/\D/g, "")) || 0,
            assists: assists,
            side: side,
            pickup: p.BHasClass("SoulBagPickup"),
            stolen: p.BHasClass("SoulBagStolen"),
            special: p.BHasClass("IdolPickedUp") || p.BHasClass("IdolReturned") || p.BHasClass("KothCompleted"),
            t: ticks / 5
        };
    }

    function readFeed() {
        var feed = self.FindChildTraverse("EventFeed");
        for (var i = 0; feed && i < feed.GetChildCount(); i++) {
            var p = feed.GetChild(i);
            if (p.paneltype !== "CitadelHudInfoFeed" || p.GetAttributeInt("soulread", 0)) continue;
            var entry = readEntry(p);
            if (!entry) continue;
            p.SetAttributeInt("soulread", 1);
            entries.push(entry);
            dirty = true;
            log("ENTRY " + JSON.stringify(entry));
        }
    }

    function readTopBar(hud) {
        for (var n = 0; n < 12; n++) {
            var slot = hud.FindChildTraverse("TopBarPlayer" + n);
            var badge = slot && slot.FindChildTraverse("HeroBadge");
            if (!badge || !badge.heroid) continue;
            var name = labelText(slot, "PlayerName"), hero = labelText(slot, "HeroName");
            if (!name || !hero) continue;
            hero = hero.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); });
            var line = badge.heroid + "|" + name + "|" + hero;
            if (slots[n] === line) continue;
            slots[n] = line;
            dirty = true;
            log("SLOTMAP " + n + " " + line);
        }
        players = { byName: {}, byId: {} };
        Object.keys(slots).forEach(function (n) {
            var part = slots[n].split("|");
            players.byId[part[0]] = players.byName[part[1].toUpperCase()] = part[2];
        });
    }

    function button(id, action) {
        var b = panel.FindChildTraverse(id);
        b.SetPanelEvent("onactivate", function () { log("CLICK " + id); action(); dirty = true; });
    }

    function build(hud) {
        panel = $.CreatePanel("Panel", hud, "SoulLedger");
        panel.BLoadLayout("s2r://panorama/layout/soul_ledger.vxml_c", false, false);
        button("ShowAll", function () { filter = ""; });
        button("ShowKills", function () { filter = "kill"; });
        button("ShowBags", function () { filter = "bag"; });
        button("Pin", function () { pinned = !pinned; panel.FindChildTraverse("Pin").SetHasClass("on", pinned); });
    }

    function tick() {
        try {
            ticks++;
            var hud = ancestor("Hud");
            if (hud) {
                readFeed();
                if (ticks % 25 === 1) readTopBar(hud);
                if (!panel || !panel.IsValid()) build(hud);
                var open = hud.BHasClass("gScoreboardOpen") || self.BAscendantHasClass("gScoreboardOpen");
                var minimap = !open && hud.FindChildTraverse("minimap_persp");
                panel.visible = pinned || open || !!(minimap && minimap.BHasClass("gScoreboardOpen"));
                if (panel.visible && dirty) { dirty = false; SoulCore.render(panel, SoulCore.compute(entries, players), filter); }
            }
        } catch (error) {
            if (++errors <= 5) $.Msg("[SOUL] ERROR " + error + " " + (error.stack || ""));
        }
        $.Schedule(0.2, tick);
    }

    log("armed ledger");
    $.Schedule(0.2, tick);
})();
