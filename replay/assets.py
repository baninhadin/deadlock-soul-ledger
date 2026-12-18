"""Builds app/img from images extracted out of your own game install (out/game/raw), for local viewing only.

Rerun after a game patch adds heroes or items.
"""
import json
import re
import shutil
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
GAME = HERE.parent / "out" / "game"
RAW = GAME / "raw" / "panorama" / "images"
OUT = HERE / "app" / "img"
HEROES = json.loads((HERE / "heroes.json").read_text(encoding="utf-8"))
NAMES = json.loads((HERE / "names.json").read_text(encoding="utf-8"))


def blocks(path):
    """Top-level entries of a .vdata file as (key, body)."""
    key, body = None, []
    for line in path.read_text(encoding="utf-8", errors="replace").split("\n"):
        start = re.match(r"^\t(\w+) =\s*$", line)
        if start:
            if key:
                yield key, "\n".join(body)
            key, body = start.group(1), []
        else:
            body.append(line)
    if key:
        yield key, "\n".join(body)


def source(reference):
    """'file://{images}/heroes/x_card.psd' -> the extracted file."""
    name = reference.split("{images}/", 1)[1]
    stem, ext = name.rsplit(".", 1)
    path = RAW / (name if ext == "svg" else f"{stem}_{ext}.png")
    return path if path.exists() else None


def publish(reference, target, width=None):
    path = source(reference)
    if not path:
        return None
    name = target + path.suffix
    if path.suffix == ".png" and width:
        image = Image.open(path)
        if image.width > width:
            image = image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)
        image.save(OUT / name)
    else:
        shutil.copyfile(path, OUT / name)
    return "img/" + name


def field(body, key):
    match = re.search(rf'{key} = panorama:"([^"]+)"', body)
    return match.group(1) if match else None


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    heroes, icons, kinds, painted = {}, {}, {}, set()
    for key, body in blocks(GAME / "heroes.vdata"):
        hero_id = re.search(r"m_HeroID = (\d+)", body)
        name = hero_id and HEROES.get(hero_id.group(1))
        if not name or not field(body, "m_strIconImageSmall"):
            continue
        color = re.search(r"m_colorUI = \[\s*(\d+), (\d+), (\d+)", body)
        entry = {"color": "rgb({}, {}, {})".format(*color.groups()) if color else None}
        for slot, vdata_key, width in (("face", "m_strIconImageSmall", 96), ("card", "m_strIconHeroCard", 280),
                                       ("tall", "m_strTopBarVertical", 120), ("logo", "m_strLogoImageEnglish", None),
                                       ("gloat", "m_strIconHeroCardGloat", 280)):
            reference = field(body, vdata_key)
            entry[slot] = publish(reference, f"{key}_{slot}", width) if reference else None
        heroes[name] = entry

    for key, body in blocks(GAME / "abilities.vdata"):
        label = NAMES["classes"].get(key) or re.sub(r"^(citadel_|upgrade_|ability_)+", "", key).replace("_", " ")
        slot = re.search(r"EItemSlotType_(WeaponMod|Armor|Tech)", body)
        if slot and key.startswith("upgrade_"):
            kinds[label] = {"WeaponMod": "weapon", "Armor": "vitality", "Tech": "spirit"}[slot.group(1)]
        # shop items have painted art; abilities only have the flat icon
        art = field(body, "m_strShopIconLarge") if key.startswith("upgrade_") else None
        reference = art or field(body, "m_strAbilityImage")
        if art:
            icons.pop(label, None)
        if reference and label not in icons:
            published = publish(reference, "i_" + key.lower(), 96 if art else 64)
            if published and art:
                painted.add(label)
            if published:
                icons[label] = published

    (HERE / "app" / "img" / "assets.json").write_text(json.dumps({"heroes": heroes, "icons": icons, "kinds": kinds, "painted": sorted(painted)}), encoding="utf-8")
    print(f"{len(heroes)} heroes, {len(icons)} icons")


if __name__ == "__main__":
    main()
