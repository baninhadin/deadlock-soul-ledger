import boon, collections, sys
import ledger
names = boon.hero_names()
lines = open(ledger.LOG, encoding="utf-8", errors="replace").read().split("[SOUL] armed")
for session in reversed(lines[1:]):
    L = session.split("\n"); E = ledger.read_entries(L)
    if any(ledger.kind(e) == "kill" for e in E): break
by_name, by_id = ledger.read_players(L)
mine = []
for e in ledger.drop_replayed(E):
    if ledger.kind(e) == "kill":
        mine.append((by_name.get(e["killer"].upper(), e["killer"]), by_name.get(e["victim"].upper(), e["victim"])))
for m in ("150757070", "150746399"):
    d = boon.Demo(rf"C:\Program Files (x86)\Steam\steamapps\common\Deadlock\game\citadel\replays\{m}.dem")
    heroes = set(d.players["hero_id"].to_list())
    if len(heroes & set(by_id)) >= 11:
        truth = [(names.get(k["attacker_hero_id"], "?"), names.get(k["victim_hero_id"], "?")) for k in d.kills.iter_rows(named=True)]
        a, b = collections.Counter(truth), collections.Counter(mine)
        print("match", m, "length", d.total_clock_time, "| replay kills", len(truth), "| logged", len(mine), "| matched", sum((a & b).values()))
        print("missed:", sum((a - b).values()), " extra:", dict(b - a))
        print("first replay kill", d.tick_to_clock_time(d.kills["tick"][0]), "last", d.tick_to_clock_time(d.kills["tick"][-1]))
        print("missed first 15:", [(d.tick_to_clock_time(k["tick"]), names.get(k["attacker_hero_id"]), names.get(k["victim_hero_id"])) for k in d.kills.iter_rows(named=True) if (names.get(k["attacker_hero_id"],"?"), names.get(k["victim_hero_id"],"?")) in (a-b)][:15])

import difflib
sm = difflib.SequenceMatcher(a=truth, b=mine, autojunk=False)
got = set()
for blk in sm.get_matching_blocks(): got.update(range(blk.a, blk.a+blk.size))
ticks = d.kills["tick"].to_list()
print("pattern (x=missed):", "".join("." if i in got else "x" for i in range(len(truth))))
print("missed at:", [d.tick_to_clock_time(ticks[i]) for i in range(len(truth)) if i not in got])
print("incomplete entries:", sum(1 for e in E if "hasGold" in e["classes"] and not (e["killer"] and e["victim"])), "of", len(E))
kc = [e["clock"] for e in E]
gaps = [(x, y) for x, y in zip(kc, kc[1:]) if ledger.seconds(y) - ledger.seconds(x) > 40]
print("PC window", kc[0], kc[-1], "quiet gaps >40s:", gaps[:8])
