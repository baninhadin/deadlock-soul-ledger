"""Reads Valve's localization .txt files (UTF-16 or UTF-8) into a dict of key -> text."""
import re
from pathlib import Path

LOC = Path(r"C:\Program Files (x86)\Steam\steamapps\common\Deadlock\game\citadel\resource\localization")


def read_file(path):
    raw = Path(path).read_bytes()
    text = raw.decode("utf-16") if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else raw.decode("utf-8-sig")
    out = {}
    # one entry per line: "key"<tab>"value". Matching line by line keeps one oddly quoted value from shifting every pair after it.
    line = re.compile(r'^\s*"([^"]+)"\s+"(.*)"\s*$')
    for row in text.splitlines():
        m = line.match(row)
        if m:
            out[m.group(1)] = m.group(2).replace('\\"', '"').replace("\\n", "\n")
    return out


def load(*names):
    merged = {}
    for name in names:
        merged.update(read_file(LOC / name / f"{name}_english.txt"))
    return merged


if __name__ == "__main__":
    mods = load("citadel_mods")
    attrs = load("citadel_attributes")
    heroes = load("citadel_heroes")
    print(len(mods), "mods,", len(attrs), "attributes,", len(heroes), "hero strings")
    for key in ("upgrade_melee_charge", "upgrade_melee_charge_desc"):
        print(key, "->", mods.get(key))
    for key in ("BonusMeleeDamagePercent", "BulletResist", "MeleeDistanceScale", "AbilityCooldown", "BonusHeavyMeleeDamage"):
        print(key, "->", [(k, v) for k, v in attrs.items() if key in k][:4])
    print("attr sample:", list(attrs.items())[:6])
    print("hero sample:", [(k, v[:50]) for k, v in heroes.items() if "yamato" in k.lower()][:6])
