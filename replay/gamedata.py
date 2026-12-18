"""Builds app/img/gamedata.json: what each item and ability does, for the hover cards.

Reads the game's own files (never shipped in the repo, like the other art): out/game/abilities.vdata,
generic_data.vdata (tier prices) and the English localization text. Run after extracting those with Source2Viewer.
    python replay/gamedata.py
"""
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import kv3  # noqa: E402
import loc  # noqa: E402

ROOT = HERE.parent
OUT = HERE / "app" / "img" / "gamedata.json"
SLOT = {"EItemSlotType_WeaponMod": "weapon", "EItemSlotType_Armor": "vitality", "EItemSlotType_Tech": "spirit"}
SECTION = {"EArea_Innate": "innate", "EArea_Passive": "passive", "EArea_Active": "active"}

raw = kv3.parse((ROOT / "out/game/abilities.vdata").read_text(encoding="utf-8"))
generic = kv3.parse((ROOT / "out/game/extra/scripts/generic_data.vdata").read_text(encoding="utf-8"))
PRICES = generic["m_nItemPricePerTier"]
names = json.loads((HERE / "names.json").read_text(encoding="utf-8"))["classes"]
class Lookup(dict):
    """The game spells the same key with different capitals in different files, so look keys up without regard to case."""
    def __init__(self, data):
        super().__init__(data)
        self._lower = {k.lower(): v for k, v in data.items()}

    def __contains__(self, key):
        return str(key).lower() in self._lower

    def __getitem__(self, key):
        return self._lower[str(key).lower()]

    def get(self, key, default=None):
        return self._lower.get(str(key).lower(), default)


attrs = Lookup(loc.load("citadel_attributes"))
text = Lookup({**loc.load("citadel_main"), **loc.load("citadel_heroes"), **loc.load("citadel_mods")})


def resolve(key, seen=()):
    """An entry with everything it inherits from _multibase folded in."""
    entry = raw.get(key)
    if not isinstance(entry, dict) or key in seen:
        return {}
    merged = {}
    for base in entry.get("_multibase", []):
        for k, v in resolve(base, seen + (key,)).items():
            merged[k] = {**merged[k], **v} if isinstance(v, dict) and isinstance(merged.get(k), dict) else v
    for k, v in entry.items():
        merged[k] = {**merged[k], **v} if isinstance(v, dict) and isinstance(merged.get(k), dict) else v
    return merged


def number(value):
    # some upgrade bonuses carry their unit ("4m"), so read the leading number only
    m = re.match(r"\s*(-?\d+(?:\.\d+)?)", str(value)) if value is not None else None
    if not m:
        return None
    f = float(m.group(1))
    return int(f) if f == int(f) else round(f, 2)


def tidy(value):
    return re.sub(r"(?<=\d) (m|s|%)(?=\W|$)", r"\1", value)


def words(camel):
    return re.sub(r"(?<=[A-Za-z])(?=\d)", " ", re.sub(r"(?<=[a-z])(?=[A-Z])", " ", camel)).replace("_", " ").strip()


def inline_label(name):
    for key in (f"citadel_inline_attribute_{name}", f"InlineAttribute_{name}", f"{name}_label"):
        if key in attrs:
            return attrs[key]
    return words(name)


def fill(html, values, strict=False):
    """Replaces {s:Property} and {g:...} tokens; returns [[text, style]] with style '', 'h' (highlight) or 'd' (dim)."""
    def token(m):
        body = m.group(1)
        if body == "s:sign":
            return "+"
        if body.startswith("s:"):
            v = number(values.get(body[2:]))
            if v is None and strict:
                raise KeyError(body)          # the game text names a number we cannot find
            return "" if v is None else str(v)
        g = re.match(r"g:citadel_inline_attribute:'([^']+)'", body)
        if g:
            return inline_label(g.group(1))
        b = re.match(r"g:citadel_binding:'([^']+)'", body)
        return words(b.group(1)) if b else ""
    html = re.sub(r"\{([^}]*)\}", token, html)
    parts, style = [], ""
    for piece in re.split(r"(<[^>]+>)", html):
        if not piece:
            continue
        if piece.startswith("<"):
            if piece.startswith("<span"):
                style = "h" if "highlight" in piece else "d" if "diminish" in piece else ""
            elif piece.startswith("</span"):
                style = ""
            elif piece.startswith("<br"):
                parts.append(["\n", ""])
            continue
        parts.append([tidy(piece), style])
    return parts


def values_of(entry):
    return {k: (v or {}).get("m_strValue") for k, v in (entry.get("m_mapAbilityProperties") or {}).items() if isinstance(v, dict)}


def unit_of(raw):
    m = re.search(r"([A-Za-z%]+)\s*$", str(raw)) if raw is not None else None
    return m.group(1) if m else ""


def stat_row(prop, definition):
    value = number(definition.get("m_strValue"))
    if not value:
        return None
    label = attrs.get(f"{prop}_label")
    if not label:
        kind = definition.get("m_eDisplayType") or ""
        label = attrs.get(f"StatDesc_{kind[1:]}_label") or attrs.get(f"{kind[1:]}_label")
    label = label or words(prop)
    post = attrs.get(f"{prop}_postfix", "")
    if not post:
        post = attrs.get(f"StatDesc_{(definition.get('m_eDisplayType') or 'x')[1:]}_postfix", "")
    # only stats the game itself marks as bonuses get a plus sign; cooldowns and durations stay plain
    post = (post or unit_of(definition.get("m_strValue"))).strip()
    if not post and re.search(r"(Percent|Pct|Factor|Chance|Resist)", prop):
        post = "%"
    pre = "+" if value > 0 and "sign" in attrs.get(f"{prop}_prefix", "") else ""
    # the third entry says what kind of stat it is, so the page can colour it and pick an icon
    return [label, f"{pre}{value}{post}", definition.get("m_strCSSClass") or (definition.get("m_eDisplayType") or "")[1:].lower()]


def pretty_of(cls):
    return names.get(cls)


BUILDS_INTO = {}
for _cls, _entry in raw.items():
    if isinstance(_entry, dict):
        for _part in resolve(_cls).get("m_vecComponentItems", []) if _entry.get("_class") == "citadel_item" or "m_iItemTier" in resolve(_cls) else []:
            BUILDS_INTO.setdefault(_part, []).append(_cls)


def item_card(cls):
    e = resolve(cls)
    tier = int(re.sub(r"\D", "", str(e.get("m_iItemTier", "0"))) or 0)
    props = e.get("m_mapAbilityProperties") or {}
    sections = []
    for sec in e.get("m_vecTooltipSectionInfo") or []:
        kind = SECTION.get(sec.get("m_eAbilitySectionType"), "passive")
        for attr in sec.get("m_vecSectionAttributes") or []:
            rows = [r for p in (attr.get("m_vecAbilityProperties") or []) + (attr.get("m_vecElevatedAbilityProperties") or [])
                    if isinstance(p, str) and p in props and p not in ("AbilityCooldown", "AbilityDuration") for r in [stat_row(p, props[p])] if r]
            important = [r for i in attr.get("m_vecImportantAbilityProperties") or [] for r in [stat_row(i.get("m_strImportantProperty", ""), props.get(i.get("m_strImportantProperty"), {}))] if r]
            desc_key = (attr.get("m_strLocString") or "").lstrip("#")
            body = fill(text[desc_key], values_of(e)) if desc_key in text else []
            cooldown = number((props.get("AbilityCooldown") or {}).get("m_strValue"))
            if rows or body or important:
                section = {"t": kind, "rows": rows}
                if body:
                    section["text"] = body
                if important:
                    section["key"] = important
                if kind != "innate" and cooldown:
                    section["cd"] = cooldown
                sections.append(section)
    return {"kind": "item", "slot": SLOT.get(e.get("m_eItemSlotType"), ""), "tier": tier, "cost": PRICES[tier] if tier < len(PRICES) else 0, "sections": sections,
            "from": [n for n in (pretty_of(c) for c in e.get("m_vecComponentItems", [])) if n],
            "into": sorted({n for n in (pretty_of(c) for c in BUILDS_INTO.get(cls, [])) if n})}


def flat_bonuses(changes):
    """Property -> bonus. An upgrade can list one property twice (a flat amount and a scaling share); the flat amount is what the text means."""
    out = {}
    for u in changes:
        name = u.get("m_strPropertyName")
        if name not in out or not u.get("m_eUpgradeType"):
            out[name] = u.get("m_strBonus")
    return out


def upgrade_lines(changes):
    """What the game itself prints for an upgrade that has no hand-written text: one line per changed property."""
    parts = []
    for c in changes:
        prop = c.get("m_strPropertyName", "")
        v = number(c.get("m_strBonus"))
        if v is None:
            continue
        label = attrs.get(f"{prop}_label") or words(prop)
        post = attrs.get(f"{prop}_postfix", "").strip()
        if c.get("m_eUpgradeType") == "EAddToScale":
            stat = (c.get("m_eScaleStatFilter") or "").replace("E", "", 1)
            what = {"TechPower": "Spirit Power", "WeaponPower": "Weapon Power"}.get(stat, words(stat) or "scaling")
            parts += [["\n", ""]] if parts else []
            parts += [[f"+{v}", "h"], [f" {what} scaling on {label}", ""]]
        else:
            parts += [["\n", ""]] if parts else []
            parts += [[f"{'+' if v > 0 else ''}{v}{post}", "h"], [f" {label}", ""]]
    return parts


def ability_card(cls):
    e = resolve(cls)
    props = e.get("m_mapAbilityProperties") or {}

    def prop_row(name):
        d = props.get(name)
        return stat_row(name, d) if isinstance(d, dict) else None

    facts = []
    cooldown = number((props.get("AbilityCooldown") or {}).get("m_strValue"))
    if cooldown:
        facts.append(["cooldown", f"{cooldown}s"])
    charges = number((props.get("AbilityCharges") or {}).get("m_strValue"))
    if charges and charges > 1:
        facts.append(["charges", f"{charges}"])
    reach = next((v for v in (prop_row("AbilityCastRange"), prop_row("Radius")) if v), None)
    blocks, basic, desc_key = [], [], None
    for sec in (e.get("m_AbilityTooltipDetails") or {}).get("m_vecAbilityInfoSections", []):
        desc_key = desc_key or (sec.get("m_strLocString") or "").lstrip("#")
        for block in sec.get("m_vecAbilityPropertiesBlock", []):
            tiles = [r for p in block.get("m_vecAbilityProperties", []) for r in [prop_row(p.get("m_strImportantProperty", ""))] if r]
            title_key = (block.get("m_strPropertiesTitleLocString") or "").lstrip("#")
            if tiles:
                blocks.append({"title": attrs.get(title_key) or text.get(title_key) or (words(title_key.replace("ability_header_", "")).title() if title_key else ""), "tiles": tiles})
        basic += [r for p in sec.get("m_vecBasicProperties", []) for r in [prop_row(p)] if r]
    upgrades = []
    for n, up in enumerate(e.get("m_vecAbilityUpgrades") or [], 1):
        changes = up.get("m_vecPropertyUpgrades") or []
        bonus = flat_bonuses(changes)
        body = text.get(f"{cls}_t{n}_desc") or text.get(f"{e.get('_class', cls)}_t{n}_desc")
        try:
            if body:
                upgrades.append(fill(body, {**values_of(e), **bonus}, strict=True))
                continue
        except KeyError:
            pass                                # fall back to the plain list of changed stats
        if changes:
            upgrades.append(upgrade_lines(changes))
    keys = [cls, e.get("_class", cls)]
    desc_key = desc_key if desc_key in text else next((f"{k}_desc" for k in keys if f"{k}_desc" in text), None)
    quip = next((text[f"{k}_quip"] for k in keys if f"{k}_quip" in text), "")
    return {"kind": "ability", "facts": facts, "reach": reach, "text": fill(text[desc_key], values_of(e)) if desc_key else [], "quip": quip,
            "blocks": blocks, "basic": basic, "upgrades": upgrades}


def weight(card):
    return (card["kind"] == "item") * 1000 + len(card.get("upgrades", [])) * 10 + len(card.get("text", [])) + len(card.get("sections", [])) * 5


cards = {}
for cls, pretty in names.items():
    entry = raw.get(cls)
    if not isinstance(entry, dict):
        continue
    try:
        full = resolve(cls)
        if full.get("m_iItemTier") is not None or entry.get("_class") == "citadel_item":
            card = item_card(cls)
        elif full.get("m_vecAbilityUpgrades") is not None or f"{cls}_desc" in text or f"{entry.get('_class')}_desc" in text:
            card = ability_card(cls)
        else:
            continue
    except Exception as error:            # one odd entry must not lose the other 300
        print(f"skipped {cls}: {error!r}", file=sys.stderr)
        continue
    if card["kind"] == "item" and not card["sections"]:
        continue
    if pretty not in cards or weight(card) > weight(cards[pretty]):
        cards[pretty] = card

OUT.write_text(json.dumps(cards, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
items = sum(1 for c in cards.values() if c["kind"] == "item")
print(f"{items} items and {len(cards) - items} abilities -> {OUT.name} ({OUT.stat().st_size / 1024:.0f} KB)")
