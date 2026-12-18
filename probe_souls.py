import boon, sys, polars as pl
from boon import hero_names
NAMES = hero_names()
hero_name = lambda h: NAMES.get(h, h)
d = boon.Demo(sys.argv[1])
kills = d.kills; hz = d.tick_rate
t = d.player_ticks.select("tick","hero_id","gold_net_worth","souls")
rows = {(a,h):(n,s) for a,h,n,s in t.iter_rows()}
heroes = d.players["hero_id"].to_list()
for k in kills.head(60).iter_rows(named=True):
    if k["tick"] < 20000: pass
    a, b = k["tick"]-hz//2, k["tick"]+hz
    gain = {h: rows[(b,h)][0]-rows[(a,h)][0] for h in heroes if (a,h) in rows and (b,h) in rows}
    v = k["victim_hero_id"]
    who = {k["attacker_hero_id"]:"killer", **{x:"assist" for x in k["assister_hero_ids"]}, v:"VICTIM"}
    print(d.tick_to_clock_time(k["tick"]), hero_name(v), "| souls", rows[(a,v)][1], "->", rows[(b,v)][1], "|",
          ", ".join(f"{hero_name(h)}({who.get(h,'-')}) {g:+}" for h,g in gain.items() if g or h in who))

