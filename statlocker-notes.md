# Statlocker match page vs what we can build

Checked 2026-12-08 on match 150269474. Profile pages and site-wide tools were not opened.

Doable key: **Yes** = the data is in a replay file or its end-of-match summary · **Own formula** = data is there, their scoring is theirs · **No** = needs their data or models

The end-of-match summary block is present in replays but not unpacked yet, so scoreboard-type "Yes" items depend on that step.

## Player Stats

| Feature | Doable |
|---|---|
| Highlights: focus-fire target, damage dealt vs taken, died to / killed most | Yes |
| Highlights: top stats and ranks in lobby (denies, healing, Sinner's jackpot) | Yes |
| Highlights: souls collected and farm share, damage per minute, damage type, fighting distance | Yes |
| Highlights: playstyle title | Own formula |
| Showcase: build and ability order with times, sold items | Yes |
| Showcase: awards | Own formula |
| Showcase: stats breakdown (farm vs fight, sustain, kill types, early vs late, kill participation) | Yes |
| Showcase: hero stat sheet (weapon, vitality, spirit values) | Partly, needs game item data |
| Showcase: one-click build export, similar builds | No |
| vs Community: percentiles by hero and rank | No (not wanted) |
| Timeline: kills, deaths, items, abilities on one time axis | Yes |

## Match Summary (normal and compact)

| Columns | Doable |
|---|---|
| Souls, K/D/A, player and objective damage, healing, last hits, denies | Yes |
| KDA, kill participation, damage and souls per minute | Yes |
| Accuracy, headshot accuracy, damage per life, main range | Yes |
| Early / late and lane / post-lane K/D/A | Yes |
| Damage absorbed, taken, resisted | Yes |
| Self and ally healing, barriers, heal prevented, CC | Yes |
| Kills and damage by gun, melee, ability, headshot, close, long range | Yes |
| Stacks, pickups, statue and bridge buffs, breakable and urn souls | Partly, some not checked |
| Valve rank, MMR | No |

## MVP

| Feature | Doable |
|---|---|
| MVP breakdown, comparison with written summary, team MVP | Own formula |
| Kill and death score (weighted by time and respawn length) | Own formula |
| Farm impact bonus | Own formula |

## Lanes

| Feature | Doable |
|---|---|
| Lane matchups, lane net worth, KDA, tower damage, creeps, denies, damage, lane winner | Yes |

## Replays

| Feature | Doable |
|---|---|
| 2D map playback with speed, events, live stats, net worth ranking | Yes, positions are in the file |
| 3D replay (not available for this match) | Hard |

## Graphs

| Feature | Doable |
|---|---|
| Damage dealt, received, healing, souls by source, mitigated, heal prevented, lethal damage, regeneration, CC dealt and received | Yes |
| Per-minute stats | Yes |
| Impact over time | Own formula |
| Win % over time | No (their model) |

## Ideas not seen on their match pages

1. Soul flow: who gave souls to whom, kills vs bags (built)
2. Soul bag log: stolen vs recovered by own team (data confirmed)
3. Death recap: every hit in the 10 s before each death
4. Alone or together: allies and enemies nearby at each death
5. Gank network: who kills with whom, and who they target
6. Teamfight report: who showed up, damage, deaths, souls swing
7. Death map of this match, filtered by hero and time
8. Turning points: moments the net worth lead moved most, and what happened
9. Per-ability report: hits, damage, kills
