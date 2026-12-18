"""Checks every hero's four signature abilities against the generated hover-card data. Prints only problems."""
import json, re, sys
sys.path.insert(0, "replay")
import kv3, loc

heroes = kv3.parse(open("out/game/heroes.vdata", encoding="utf-8").read())
raw = kv3.parse(open("out/game/abilities.vdata", encoding="utf-8").read())
names = json.load(open("replay/names.json", encoding="utf-8"))["classes"]
cards = json.load(open("replay/app/img/gamedata.json", encoding="utf-8"))
text = {**loc.load("citadel_heroes"), **loc.load("citadel_main"), **loc.load("citadel_mods")}
hero_names = loc.load("citadel_gc_hero_names")
shown = {c for c in json.load(open("replay/heroes.json", encoding="utf-8"))} if False else None

problems, checked = [], 0
for key, hero in heroes.items():
    if not (key.startswith("hero_") and isinstance(hero, dict)) or key in ("hero_base", "hero_targetdummy", "hero_genericperson"):
        continue
    if hero.get("m_bDisabled") or hero.get("m_bPlayerSelectable") is False or hero.get("m_bInDevelopment"):
        continue
    slots = {s: c for s, c in (hero.get("m_mapBoundAbilities") or {}).items() if s.startswith("ESlot_Signature")}
    if not slots:
        continue
    who = hero_names.get(key, key)
    for slot, cls in sorted(slots.items()):
        checked += 1
        pretty = names.get(cls)
        card = cards.get(pretty) if pretty else None
        label = f"{who} / {slot[-1]} / {pretty or cls}"
        if not pretty:
            problems.append(f"{label}: no display name"); continue
        if not card or card["kind"] != "ability":
            problems.append(f"{label}: no ability card"); continue
        e = raw.get(cls, {})
        want = len(e.get("m_vecAbilityUpgrades") or [])
        if len(card["upgrades"]) != 3:
            problems.append(f"{label}: {len(card['upgrades'])} upgrade tiers shown (game has {want})")
        if not card["text"]:
            problems.append(f"{label}: no description")
        for i, up in enumerate(card["upgrades"], 1):
            flat = "".join(p[0] for p in up)
            if not flat.strip() or re.search(r"(^|[ +-])(%|m|s)( |$)|\+ |\{|\}", flat):
                problems.append(f"{label}: T{i} reads oddly: {flat!r}")
        for block in card["blocks"]:
            for tile in block["tiles"]:
                if not tile[1] or not tile[0]:
                    problems.append(f"{label}: empty tile {tile}")
print(f"checked {checked} signature abilities across heroes")
print(f"{len(problems)} problems")
for p in problems:
    print(" -", p)
