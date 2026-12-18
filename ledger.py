"""Turns the [SOUL] lines in console.log into a match event list and a who-gave-souls-to-whom table.

    python ledger.py            latest match as text, once
    python ledger.py --serve    live page on http://127.0.0.1:8124
"""
import json
import os
import re
import sys
import threading
import webbrowser
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOG = r"C:\Program Files (x86)\Steam\steamapps\common\Deadlock\game\citadel\console.log"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "last_match.txt")
BAG_MEMORY_SECONDS = 120  # assumption: a bag older than this is no longer lying around

ENTRY = re.compile(r"(\d\d:\d\d:\d\d) .*\[SOUL\] FEED t=\S+ u(\d+) EventFeed/\d+(/\S+)? (.*)")


def seconds(clock):
    hours, minutes, secs = map(int, clock.split(":"))
    return hours * 3600 + minutes * 60 + secs


def read_entries(lines):
    """One dict per feed entry, in order. The logger walks depth-first, so an entry's lines follow it."""
    entries, current, seen = [], None, set()
    for line in lines:
        match = ENTRY.search(line)
        if not match:
            continue
        clock, uid, path, rest = match.groups()
        if path is None:
            if rest.startswith("CitadelHudInfoFeed") and uid not in seen:
                seen.add(uid)
                current = {"clock": clock, "classes": rest, "killer": "", "victim": "", "souls": 0,
                           "assists": [], "side": ""}
                entries.append(current)
            continue
        if current is None or current["clock"] != clock or rest.endswith(" hidden"):
            continue
        text = rest.split(" text=", 1)[1] if " text=" in rest else None
        if path.startswith("/0/0"):
            if "Container#KillerContainer" in rest or "#KillerContainer" in rest:
                found = re.search(r"\.(friendly|enemy|team_1|team_2)\b", rest)
                current["side"] = found.group(1) if found else ""
            elif "#PlayerAssist" in rest:
                current["assists"].append(int(re.search(r"#PlayerAssist(\d+)", rest).group(1)))
            elif text and text.replace(",", "").isdigit():
                current["souls"] = int(text.replace(",", ""))
            elif text:
                current["killer"] = text
        elif path.startswith("/0/2/2/0/2") and text:
            current["victim"] = text
    return entries


PLAYER = re.compile(r"\[SOUL\] PLAYER (\d+) heroid=(\d+) PlayerName=(.*?) HeroNameHidden=.*? HeroName=(.*)$")


def read_players(lines):
    """Top bar rows: hero by player name (the feed shows names upper-cased) and by hero ID (assists)."""
    slots = {}  # latest row per top bar slot, so loading-screen placeholders get overwritten
    for line in lines:
        match = PLAYER.search(line.rstrip())
        if match:
            slot, hero_id, name, hero = match.groups()
            slots[slot] = (int(hero_id), name.upper(), hero.title())
    return {name: hero for _, name, hero in slots.values()}, {hero_id: hero for hero_id, _, hero in slots.values()}


def kind(entry):
    label = entry["victim"].upper()
    if "SoulBagPickup" in entry["classes"] or label == "SOUL BAG":
        return "bag"
    if label.endswith("!") or "Idol" in entry["classes"] or "Koth" in entry["classes"]:
        return "other"
    return "kill" if entry["killer"] and label else "other"


def guess_owner(bag, deaths):
    """The game never exposes whose bag it was: prefer a death the picker caused, else the latest one."""
    stolen = "SoulBagStolen" in bag["classes"] or bag["side"] == "enemy"
    candidates = [
        d for d in deaths
        if not d.get("claimed")
        and seconds(bag["clock"]) - seconds(d["clock"]) <= BAG_MEMORY_SECONDS
        # d["side"] is the killer's side, so the dead player is on the other one
        and (not d["side"] or not bag["side"] or (d["side"] == bag["side"]) == stolen)
    ]
    if not candidates:
        return "?"
    own_kills = [d for d in candidates if bag["killer"] in (d["killer"], *d["assists"])]
    death = (own_kills or candidates)[-1]
    death["claimed"] = True
    return death["victim"]


def drop_replayed(entries):
    """Rewinding a replay shows the same entry again. ponytail: a truly identical repeat is dropped too."""
    seen, kept = set(), []
    for entry in entries:
        key = (entry["killer"], entry["victim"], entry["souls"], tuple(entry["assists"]))
        if not entry["souls"] or key not in seen:
            seen.add(key)
            kept.append(entry)
    return kept


OTHER_SIDE = {"friendly": "enemy", "enemy": "friendly", "team_1": "team_2", "team_2": "team_1"}


def collect(entries, by_name, by_id):
    """Feed entries -> soul events with hero names, plus which heroes are on your side."""
    heroes = set(by_id.values())
    events, deaths, teams = [], [], {}
    for entry in drop_replayed(entries):
        killer = by_name.get(entry["killer"].upper(), entry["killer"])
        victim = by_name.get(entry["victim"].upper(), entry["victim"])
        entry = dict(entry, killer=killer, victim=victim,
                     assists=[by_id.get(hero_id, f"hero {hero_id}") for hero_id in entry["assists"]])
        what = kind(entry)
        if what == "kill" and heroes and victim not in heroes:
            what = "other"  # towers and shrines show up as victims; only a hero can donate
        if what == "kill":
            deaths.append(entry)
            if entry["side"]:
                teams[victim] = OTHER_SIDE[entry["side"]]
                if killer in heroes:
                    teams[killer] = entry["side"]
            source = victim
        elif what == "bag":
            source = guess_owner(entry, deaths)
        elif killer:
            source = victim or "urn"
        else:
            continue
        if heroes and killer not in heroes:
            killer = "Not a hero"
        events.append({"time": entry["clock"], "type": what, "from": source, "to": killer,
                       "souls": entry["souls"], "assists": entry["assists"]})
    return {"heroes": sorted(heroes), "teams": teams, "events": events}


def as_text(data):
    lines = []
    totals = defaultdict(lambda: [0, 0])  # (from, to) -> [by kill, by bag]
    for event in data["events"]:
        source, target, souls = event["from"], event["to"], event["souls"]
        if event["type"] == "kill":
            helped = f"  (assist: {', '.join(event['assists'])})" if event["assists"] else ""
            lines.append(f"{event['time']}  KILL  {target} killed {source}  {souls}{helped}")
            totals[(source, target)][0] += souls
        elif event["type"] == "bag":
            lines.append(f"{event['time']}  BAG   {target} took {source}'s bag (owner guessed)  {souls}")
            totals[(source, target)][1] += souls
        else:
            lines.append(f"{event['time']}  OTHER {target}: {source}  {souls}")
    lines += ["", f"{'FROM':<22}{'TO':<22}{'KILL':>7}{'BAG':>7}{'TOTAL':>7}"]
    for (source, target), (by_kill, by_bag) in sorted(totals.items(), key=lambda row: -sum(row[1])):
        lines.append(f"{source:<22}{target:<22}{by_kill:>7}{by_bag:>7}{by_kill + by_bag:>7}")
    return "\n".join(lines)


def latest_match():
    with open(LOG, encoding="utf-8", errors="replace") as handle:
        sessions = handle.read().split("[SOUL] armed")[1:]
    for session in reversed(sessions):  # newest HUD load that had a fight in it, so the hideout is skipped
        lines = session.split("\n")
        entries = read_entries(lines)
        if any(kind(e) == "kill" for e in entries):
            return collect(entries, *read_players(lines))
    return {"heroes": [], "teams": {}, "events": []}


cache = {"stamp": None, "body": b""}
cache_lock = threading.Lock()


def latest_json():
    with cache_lock:
        stamp = os.stat(LOG).st_mtime_ns
        if stamp != cache["stamp"]:
            data = latest_match()
            cache.update(stamp=stamp, body=json.dumps(data).encode())
            with open(OUT, "w", encoding="utf-8") as handle:
                handle.write(as_text(data) + "\n")
        return cache["body"]


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/data.json":
            body, kind_of = latest_json(), "application/json"
        elif self.path == "/":
            with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "page.html"), "rb") as handle:
                body, kind_of = handle.read(), "text/html; charset=utf-8"
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", kind_of)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if "--serve" in sys.argv:
        server = ThreadingHTTPServer(("127.0.0.1", 8124), Page)
        print("Soul ledger on http://127.0.0.1:8124  (close this window to stop)", flush=True)
        if "--open" in sys.argv:
            webbrowser.open("http://127.0.0.1:8124")
        server.serve_forever()
    else:
        text = as_text(latest_match())
        with open(OUT, "w", encoding="utf-8") as handle:
            handle.write(text + "\n")
        print(text)
