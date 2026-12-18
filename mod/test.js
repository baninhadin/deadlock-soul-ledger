// node test.js parity.json   (parity.json comes from ../parity.py: real log entries + Python's totals)
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const read = name => fs.readFileSync(path.join(__dirname, "panorama/scripts", name + ".js"), "utf8");
const source = read("soul_core") + read("soul_ledger");

// 1. the JS logic gives the same events as ledger.py on real match data
const logic = require("./panorama/scripts/soul_core.js");
const { entries, players, expected } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const got = logic.compute(entries, players).events;
assert.deepStrictEqual(got, expected);
console.log("parity ok:", got.length, "events");

// 2. the HUD half runs against a fake panel tree without throwing, and draws
class P {
    constructor(paneltype, id = "", parent = null, classes = []) {
        Object.assign(this, { paneltype, id, parent, kids: [], classes: new Set(classes), attrs: {}, text: "", visible: true, events: {} });
        if (parent) parent.kids.push(this);
    }
    GetParent() { return this.parent; }
    GetChildCount() { return this.kids.length; }
    GetChild(i) { return this.kids[i]; }
    all() { return this.kids.flatMap(k => [k, ...k.all()]); }
    FindChildTraverse(id) { return this.all().find(k => k.id === id) || null; }
    FindChildrenWithClassTraverse(c) { return this.all().filter(k => k.classes.has(c)); }
    BHasClass(c) { return this.classes.has(c); }
    BAscendantHasClass(c) { return !!this.parent && (this.parent.classes.has(c) || this.parent.BAscendantHasClass(c)); }
    AddClass(c) { assert(!c.includes(" "), "one class at a time"); this.classes.add(c); }
    SetHasClass(c, on) { on ? this.classes.add(c) : this.classes.delete(c); }
    GetAttributeInt(k, d) { return k in this.attrs ? this.attrs[k] : d; }
    SetAttributeInt(k, v) { this.attrs[k] = v; }
    IsValid() { return true; }
    GetAttributeString(k, d) { return k in this.attrs ? this.attrs[k] : d; }
    SetAttributeString(k, v) { this.attrs[k] = v; }
    RemoveAndDeleteChildren() { this.kids = []; }
    SetPanelEvent(name, fn) { this.events[name] = fn; }
    BLoadLayout() { ["ShowAll", "ShowKills", "ShowBags", "Pin"].forEach(i => new P("Button", i, this)); new P("Panel", "Matrix", this); new P("Panel", "Totals", this); }
}
const label = (parent, cls, text) => { const l = new P("Label", "", parent, [cls]); l.text = text; };

const hud = new P("CitadelHud", "Hud", null, ["gScoreboardOpen"]);
const self = new P("HudDataFeed", "DataFeed", hud);
const feed = new P("Panel", "EventFeed", self);
[["1", 13, "alice", "HAZE"], ["2", 27, "bob", "YAMATO"]].forEach(([n, heroid, name, hero]) => {
    const slot = new P("Panel", "TopBarPlayer" + n, hud);
    new P("CitadelHeroBadge", "HeroBadge", slot).heroid = heroid;
    label(slot, "PlayerName", name);
    label(slot, "HeroName", hero);
});
const entry = new P("CitadelHudInfoFeed", "", feed, ["hasGold"]);
const killer = new P("Panel", "KillerContainer", entry, ["friendly"]);
label(killer, "killerInfo", "BOB");
label(killer, "gold", "1,234");
new P("Panel", "AssistsContainer", killer);
label(new P("Panel", "VictimContainer", entry), "victimInfo", "ALICE");

const queue = [], messages = [], bus = {};
global.$ = {
    GetContextPanel: () => self,
    CreatePanel: (type, parent, id) => new P(type, id, parent),
    Schedule: (_, fn) => queue.push(fn),
    Msg: m => messages.push(m),
    DispatchEvent: (name, arg) => (bus[name] || []).forEach(fn => fn(arg)),
    RegisterForUnhandledEvent: (name, fn) => (bus[name] = bus[name] || []).push(fn),
};
new Function(source)();   // no `module` in scope, same as in the game
for (let i = 0; i < 30; i++) queue.shift()();

assert(!messages.some(m => m.includes("ERROR")), messages.join("\n"));
const panel = hud.FindChildTraverse("SoulLedger");
const rows = id => panel.FindChildTraverse(id).kids.map(r => r.kids.map(c => c.text).join(","));
assert.strictEqual(panel.visible, true);
assert(rows("Matrix").includes("Yamato,,1234,1234"), rows("Matrix").join(" / "));
assert(rows("Totals").includes("Yamato,1234,0,0,0,+1234"), rows("Totals").join(" / "));
panel.FindChildTraverse("ShowBags").events.onactivate();
queue.shift()();
assert(rows("Matrix").includes("Yamato,,,0"), rows("Matrix").join(" / "));
hud.classes.delete("gScoreboardOpen");
queue.shift()();
assert.strictEqual(panel.visible, false);
console.log("hud ok: panel draws, filters and hides");

