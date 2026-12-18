"""Reads fixed map positions (lanes, camps, shops, spots) from the game's own map file into app/img/map.json.

Needs out/game/ents.txt, decompiled from maps/dl_midtown/entities/default_ents.vents_c. Rerun after a map change.
"""
import json
import re
import shutil
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
ENTS = HERE.parent / "out" / "game" / "ents.txt"
ICONS = HERE.parent / "out" / "game" / "raw" / "panorama" / "images" / "minimap"
IMG = HERE / "app" / "img"


def vector(text):
    return [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", text)][:3]


def entities():
    for block in re.split(r"\n====\d+====\n", ENTS.read_text(encoding="utf-8", errors="replace")):
        fields = dict(re.findall(r"^(\S+)[ \t]+(.*)$", block, re.M))
        yield {k: v.strip().strip('"') for k, v in fields.items()}


def main():
    all_entities = list(entities())
    of = lambda name: [e for e in all_entities if e.get("classname") == name]
    spot = lambda e: [round(v) for v in vector(e["origin"])[:2]]

    lanes = {}
    for node in of("citadel_zipline_path_node"):
        lanes.setdefault(node["path_uniqueid"], []).append(node)
    paths = []
    for nodes in lanes.values():
        nodes.sort(key=lambda n: int(n["path_index"]))
        for a, b in zip(nodes, nodes[1:]):
            start, end = vector(a["origin"]), vector(b["origin"])
            out, into = vector(a["out_tangent_local"]), vector(b["in_tangent_local"])
            # one cubic curve per stretch, tagged with the side of the map it belongs to
            paths.append({
                "side": "team_1" if (start[1] + end[1]) < 0 else "team_2",
                "x": round((start[0] + end[0]) / 2),
                "p": [round(v) for v in (start[0], start[1], start[0] + out[0], start[1] + out[1],
                                         end[0] + into[0], end[1] + into[1], end[0], end[1])],
            })

    size = {"neutral_camp_weak": "small", "neutral_camp_medium": "medium", "neutral_camp_strong": "large",
            "neutral_camp_vaults": "vault"}
    camps = [{"kind": size[c["subclass_name"]], "pos": spot(c)} for c in of("info_neutral_trooper_camp") if c["subclass_name"] in size]
    data = {
        "paths": paths,
        "camps": camps,
        "shops": [spot(e) for e in of("citadel_shop_prop_dynamic")],
        "buffs": [spot(e) for e in of("citadel_item_powerup_spawner")],
        "rift": [spot(e) for e in of("info_koth_spawn_location")],
        "urn": [spot(e) for e in of("citadel_trigger_idol_return")],
        "midboss": [spot(e) for e in of("info_neutral_trooper_camp") if e["subclass_name"] == "neutral_camp_midboss"],
    }
    (IMG / "map.json").write_text(json.dumps(data), encoding="utf-8")

    for source, name in (("neutral_small_psd", "small"), ("neutral_medium_psd", "medium"), ("neutral_large_psd", "large"),
                         ("neutral_vault_psd", "vault"), ("minimap_shop_psd", "shop"), ("super_neutral_marker_psd", "midboss")):
        image = Image.open(ICONS / f"{source}.png").convert("RGBA")
        box = image.getbbox()
        image.crop(box).save(IMG / f"map_{name}.png")
    for source, name in (("powerup_weapon", "buff"), ("minimap_icon_koth", "rift")):
        shutil.copyfile(ICONS / f"{source}.svg", IMG / f"map_{name}.svg")
    print({k: len(v) for k, v in data.items()})


if __name__ == "__main__":
    main()
