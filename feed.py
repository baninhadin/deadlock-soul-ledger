import re
F = r"C:\Program Files (x86)\Steam\steamapps\common\Deadlock\game\citadel\console.log"
lines = [l.rstrip("\n").split("[SOUL] ",1) for l in open(F, encoding="utf-8", errors="replace") if "[SOUL] " in l]
entries, cur = [], None
for stamp, body in lines:
    m = re.match(r"FEED t=\S+ u\d+ EventFeed/\d+(/\S+)? (.*)", body)
    if not m: continue
    time, rest = stamp.split()[1], m.group(2)
    if m.group(1) is None:
        if rest.startswith("CitadelHudInfoFeed") and "fade" not in rest:
            cur = [time]; entries.append(cur)
        continue
    if cur and cur[0] == time:
        side = {"/0/0": "K", "/0/2": "V"}.get(m.group(1)[:4], "")
        if "text=" in rest: cur.append(side + " '" + rest.split("text=",1)[1] + "'")
        elif "HeroImage#" in rest: cur.append(side + " " + rest.split("#",1)[1])
        elif re.search(r"Container.*\.(friendly|enemy)", rest): cur.append(side + " " + rest.split(".")[-1])
        elif "heroid=" in rest: cur.append(side + " " + rest)
print(len(entries), "entries")
for e in entries[-10:]: print(" | ".join(e))


