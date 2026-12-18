"""Writes real feed entries from console.log plus ledger.py's events, for mod/test.js to compare against."""
import json
import sys

import ledger

sessions = open(ledger.LOG, encoding="utf-8", errors="replace").read().split("[SOUL] armed")[1:]
for session in reversed(sessions):
    lines = session.split("\n")
    entries = ledger.read_entries(lines)
    if any(ledger.kind(e) == "kill" for e in entries):
        break
by_name, by_id = ledger.read_players(lines)
raw = [{"killer": e["killer"], "victim": e["victim"], "souls": e["souls"], "assists": e["assists"],
        "side": e["side"], "pickup": "SoulBagPickup" in e["classes"], "stolen": "SoulBagStolen" in e["classes"],
        "special": "Idol" in e["classes"] or "Koth" in e["classes"], "t": ledger.seconds(e["clock"])}
       for e in entries if e["killer"]]
expected = [{k: event[k] for k in ("type", "from", "to", "souls")}
            for event in ledger.collect(entries, by_name, by_id)["events"] if event["type"] != "other"]
json.dump({"entries": raw, "players": {"byName": by_name, "byId": by_id}, "expected": expected},
          open(sys.argv[1], "w", encoding="utf-8"))
