"""Shrinks the generated art for the web: every PNG in app/img gets a WebP twin, and the
lookup tables and code point at the WebP files. Run after assets.py and mapdata.py."""
import json, pathlib, sys
from PIL import Image

IMG = pathlib.Path(__file__).parent / "app" / "img"

before = after = 0
for png in IMG.glob("*.png"):
    webp = png.with_suffix(".webp")
    if "--force" not in sys.argv and webp.exists() and webp.stat().st_mtime >= png.stat().st_mtime:
        after += webp.stat().st_size; before += png.stat().st_size
        continue
    # flat illustration shown small: 68 is indistinguishable at this size and about a third smaller than 88
    Image.open(png).save(webp, "WEBP", quality=68, alpha_quality=90, method=6)
    before += png.stat().st_size; after += webp.stat().st_size

for name in ("assets.json", "map.json"):
    path = IMG / name
    text = path.read_text(encoding="utf-8")
    path.write_text(text.replace(".png", ".webp"), encoding="utf-8")

print(f"{before / 1e6:.1f} MB of PNG -> {after / 1e6:.1f} MB of WebP")
