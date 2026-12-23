# What the numbers mean

Checked against real replays, not guessed. When a stat is unclear, look here first. If it is not here, find out from a replay with the tool below and add it, so the same question is never "dunno" twice

## How it was checked
The game sends a message for every soul payment (a "currency change") with a source code, an amount, the player and what the souls came from. `replay/tools/currency.mjs` reads a replay, groups those payments by source code, and lines the codes up with the match's own post-match soul sources (the figures behind the Finance tab):

```
node replay/tools/currency.mjs <replay.dem> <matchId>      the match must already be stored
```

To get a replay of a recent match to look at: `node replay/tools/download.mjs <matchId>` (it uses the key the site already saved, and writes under `out/tmp`)

Matches checked: 158922153 (Rem, 2026-12-23), 141671187 and 143473738. A "lobby total" is the sum over all 12 heroes. Where a line says exact, the whole-lobby total of the codes equals the game's figure to the soul in all three matches

## Soul sources (Finance tab, "Where souls came from")
| Site label | Game's name | Made of (currency source codes) | How sure |
|---|---|---|---|
| Kills (players) | Players | 11 (souls for killing a hero) + 38 (a small extra, 1 to 363, paid on a kill) | lobby exact in all 3 |
| Assists | Assists | 12 | exact per hero and per lobby |
| Lane creeps | LaneCreeps | 14 (lane creep souls picked up) + 24 (the rest of the troopers' souls) | close, within 1 percent, not exact. Something small is missing |
| Neutrals | Neutrals | 15 (neutral camp kills, **and the orbs of Sinner's Sacrifice**), 16 Mid Boss reward, 31 other neutral creatures (summoned skeletons, sentries), 36 ground gold you pick up (soul bags and punchable neutral gold) | lobby exact in all 3 |
| Buildings | Bosses | 13: Guardians, Walkers, Base Guardians, the Patron | lobby exact in all 3 |
| Treasure | Treasure | 3 a Rift taken (the cash-in) + 33 the Soul Urn (only the carriers get it) | lobby exact in all 3 |
| Denies | Denies | 23 | exact |
| Boxes | Breakable | 37 (gold picked up from breakable things) | exact |
| Team bonus | TeamBonus | 39: thousands of tiny payments (1 to 73 souls) every few seconds, a steady trickle everyone on the team gets | lobby exact in all 3 |
| Trophy Collector | ItemTrophyCollector | 19: one soul at a time, caused by the item's ability (3074274290) | close: 4,421 paid vs 4,134 credited in 158922153, some payments carry no player |
| Cultist Sacrifice | ItemCultistSacrifice | 20 (ability 709540378) | lobby exact |

What is not income: no code (about 170 to 210 negative payments of 800 to 6,400) is buying items, and code 9 (negative) is the souls you drop when you die. Those dropped souls become a soul bag that anyone can pick up, which is code 36 and counts under Neutrals

Not identified yet (none of these is Sinner's Sacrifice): code 2 (4 to 9 payments of 400 to 3,200 per match, a few players), code 18 (4 payments of 200 with ability 1426567660), code 35 (hundreds of 2 to 10 soul payments from orbs). They are not in any post-match source, so they show in net worth but in no bar

## Things that were wrong or misleading before this was checked
- "Neutrals" is not only the jungle. The game files three more things under it: the Mid Boss reward, other neutral-type creatures, and soul bags you pick up. A hero who picks up many bags has a big Neutrals number without farming a single camp. Match 158922153, Rem: Neutrals 12,796 = 7,907 camps and their orbs + 689 Mid Boss + 4,200 from picking up soul bags
- "Bosses" is buildings. The Mid Boss is not in it, it is in Neutrals
- Treasure is mostly Rifts, not the Soul Urn. A Rift paid each hero of the team that took it 268 to 1,024 souls in the three matches, the urn pays only its carrier
- The Mid Boss reward is paid to all six heroes of the killing team (for Rem's team in 158922153: 341 + 116 + 116 + 116 = 689 each, 22:43 to 22:51)

## Sinner's Sacrifice
**What it is:** 15 destructible objects that stand at the same 15 spots on the map in every match checked (2752,-1888 / 3440,-1739 / 3440,-2048 / -3138,-1524 / -3424,-1728 / 4320,3008 / 4000,3008 / 2320,-904 / -2348,1024 / 5760,-1136 / -5728,1088 / -6016,-1184 / 6008,1348 / -2176,3136 / -2176,1984). They appear at 8:01 with 500 health, lose 100 health per hit (five hits), and come back at full health a few minutes later. They also show up as a damage source in death timelines

**What it pays:** when one is destroyed, soul orbs drop at its spot and whoever picks them up is paid under source code 15, the same code as neutral camps, which the game files under **Neutrals**. Evidence from three replays: 40 of 40, 30 of 30 and 59 of 59 destructions were followed within 8 seconds by a soul payment from that very spot, and every code-15 orb payment that came from a "CItemXP" pickup (211, 172 and 290 of them) lay within 150 map units of one of the 15 spots, while camp kills (class `CNPC_TrooperNeutral`) lay mostly more than 900 units away. A destruction paid about 255 souls in 158922153. Occasionally a gold pickup (code 37, Boxes) dropped there too

**How big it is:** in 158922153 Rem got 6,873 souls from Sinner's Sacrifice (more than half of his Neutrals), against 1,034 from camps. Across the 384 stored matches it is 21 percent of everything the game files under Neutrals

**How the site splits Neutrals:** `replay/slices.mjs` builds an `income` slice from the stored soul payments: code 15 within 150 units of a spot is Sinner's Sacrifice, other code 15 is camps, 16 is the Mid Boss, 31 other creatures, 36 soul bags. A payment's player is the controller index minus one (a missing userid means 0). For 86 percent of hero-matches the parts add up to the game's Neutrals figure exactly, the rest differ by a few hundred souls and the Finance tab shows the difference as "Neutrals, not itemised". Rebuild it for old matches with `node replay/backfill_income.mjs --again`

## Other stats (taken from the game's own post-match fields)
Not independently verified unless marked. The scope tag under a Box score column says what it counts

| Stat | Meaning |
|---|---|
| Souls (net worth) | all souls earned from every source, less the souls lost on death. Spending on items does not lower it (our numbers audit agrees in 4,561 of 4,572 hero-matches) |
| Kills, Assists | players only |
| Deaths | from any cause |
| Hero dmg | damage to players |
| Obj dmg | damage to buildings and objectives |
| Healing | healing of players. Checked hit by hit |
| Taken | damage taken from players only. Checked hit by hit |
| Mitigated, Absorbed | blocked or absorbed damage from everything, players and creeps. Checked hit by hit |
| Accuracy, Shots hit | over every target, not only heroes |
| Headshot, Gun, Melee, Ability, Headshot kills | players only |
| Last hits, Denies | not players |
| Lane creeps | troopers killed (a count) |
| Neutral camps | neutral creatures killed (a count, not the souls: the souls are in Neutrals above) |
| Lost on death | souls dropped when the hero died |

## Map events
- Mid Boss: killed by a team, which gets the Rejuvenator buff and the Neutrals reward above
- Rift: opens after a warning, the team that holds it takes it and its heroes get the Treasure reward above
- Soul Urn: carried to a drop point, the carrier gets the other part of Treasure
