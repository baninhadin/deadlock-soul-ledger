# Changelog

## [1.2.1] - 2026-12-29
- Fixed: on the Pi nothing was downloaded, because free space was measured on the database's disk instead of the disk the replays go to

## [1.2.0] - 2026-12-26
- The owner can reach the control room and the Friends page on a second hostname behind Cloudflare Access

## [1.1.1] - 2026-12-25
- `GAME_LOG` points the game log follower at another file, so a PC can send its log to the machine running the site

## [1.1.0] - 2026-12-25
Runs on a Raspberry Pi.

- A Docker image for arm64, a compose file, a deploy workflow (checks on an arm64 runner, image to GHCR, then the Pi) and a nightly snapshot hook for the database. See "Running it on a Raspberry Pi" in the README
- The reader compresses the full extract in its own process, so the website is no longer frozen for seconds while a match is saved; the reader and slicer have lower memory caps and longer time limits for a slow machine
- An empty `backupDir` setting switches the file backup off
- Limits: 60 unlocked matches a day per address and 100 a day in all (was 150 and 400)
- `replay/tools/parity.mjs` checks that two machines read a replay the same way
- The server shuts its children down on Linux too

## [1.0.0] - 2026-12-24
First public release.

- A final pass before sharing: the public address was checked from outside (pages, API, blocked admin and friends list, headers, write protection), the interactive crawler was run on the real site and the anonymised demo at four window sizes in both themes, and the README was brought up to date (key order, features, new screenshots taken from the anonymised demo match)
- An example id in one test was replaced with a neutral number

## [0.9.10] - 2026-12-23
- **Your own matches get their replay key within minutes of ending, from the ingest tool's own file.** The tool reads the key out of the running game and writes it to `%APPDATA%\deadlock-api-ingest\fetched-salts.jsonl`; the site now reads that file first. A 43-minute match had waited over 30 minutes because deadlock-api returned only its metadata key, while the replay had been on Valve's server since two minutes after the end. In the last 39 matches you played, the key arrived within 20 minutes every time (median 8); friends' matches without a game on this PC took a median 11 hours, from the database
- A test for reading that file

## [0.9.9] - 2026-12-23
- **Replay keys for your own matches:** the Steam lookups (3 an hour) can no longer be used up by an old match that Steam cannot find: one of the three is always kept for a match from the last four hours, and a match Steam has just failed to find is not asked again for two hours. This happened to a 43-minute match that waited for a key because a 17-hour-old match with no key had used all three while it was being played
- The Steam bot is the fallback again for the owner's own matches (three tries each, as before), because the ingest tool often delivers only the metadata key, not the replay key. `botKeys` set to false switches it off
- A match whose replay key exists nowhere yet is shown as waiting for a key until deadlock-api or the game provides one: opening the match in the game's own match history makes the game request it

## [0.9.8] - 2026-12-23
A full pass with the mouse and keyboard over every tab, sub-tab and page, in two browsers, at six window sizes, in both themes.

- **Choosing a tab no longer reloads the match.** The address hash used to fire a popstate that fetched the whole match again and flashed the "setting the type" screen on every click: the jump up and down you saw. Tabs now use the history without it, so Back steps through tabs and a tab opens with no fetch
- **Back and Forward** return to where you were on the front desk and a player's file, and a player's filters, sort and shown count survive the page refreshing itself
- **Nothing jumps while a page loads:** the front desk and player page know their layout from the first paint, the Friends tab keeps its room for the hero row, the Finance chart reserves its space, and the other tabs' code is fetched in the background
- **Search:** results are dimmed while a new answer is on its way and Enter ignores them; a known player's Steam id is no longer also offered as a match; "Find a stat" is named
- **Smaller things:** a hover card taller than the window is scaled to fit; a time followed by a full stop no longer wraps the full stop onto its own line; the tab groups sit centred when they need two rows; the focused hero chip also shows on phones; the front desk and hero table fit a phone; night theme stamps are readable; the missing-match page has a way back instead of "Try again"; hours are labelled under the play-time heatmap; the replay caption no longer says "press play" while it is playing
- `replay/ux_crawl.mjs`: the interactive crawler used for this pass

## [0.9.7] - 2026-12-23
- **Sinner's Sacrifice is solved.** It is 15 destructible objects at fixed spots on the map, and destroying one drops soul orbs that the game files under Neutrals. In the match that raised the question, Rem got 6,873 souls from it and only 1,034 from camps. Across all stored matches it is 21 percent of everything under Neutrals
- The Finance tab now splits the Neutrals bar into **Neutral camps, Sinner's Sacrifice, Mid Boss, other neutral creatures and soul bags picked up**, from the soul payments in the replay (a new `income` slice, rebuilt for the 384 stored matches with `node replay/backfill_income.mjs`). Souls the payments do not explain show as "Neutrals, not itemised"
- `docs/STATS.md` has the evidence and the 15 spots
- Long hero names (The Doorman, Deadman Danny) wrap in the hero tiles and the replay scoreboard instead of being cut off

## [0.9.6] - 2026-12-23
- `docs/STATS.md`: what the soul sources really are, worked out from the game's own soul payments in three replays. Neutrals is the game's bucket for neutral camps, the Mid Boss reward, other neutral creatures and **soul bags you pick up**, not only the jungle. Treasure is Rifts and the Soul Urn. Buildings (the game's "Bosses") is buildings only. Sinner's Sacrifice is not a soul source in any match checked
- The Finance legend says the same, and links to the guide
- Tools for finding out what a number means: `replay/tools/download.mjs` gets a recent match's replay with the key the site saved, `replay/tools/currency.mjs` groups its soul payments by source and lines them up with the game's own totals

## [0.9.5] - 2026-12-23
- Soul sources: "Bosses" is now **Buildings** (that is what it is: Guardians, Walkers, Base Guardians and the Patron), and "Neutrals" and "neutral camps" are one name, **Neutral camps**, everywhere
- The legend says what moves each source, measured over the stored matches with game length held fixed: the Mid Boss counts under Neutral camps, and Treasure is mostly Rifts plus the Soul Urn (it was described as mostly the urn)

## [0.9.4] - 2026-12-23
- Changing tabs no longer jumps up and then back down: every tab on a match page is at least a screen tall, so a short tab (or a tab still loading) cannot shrink the page under the scroll position, and the tab bar lands in the same place on all of them
- Obituaries: for a hero who never died, the message now offers the heroes who did, right there, instead of "pick another hero above"
- Ballistics: the block above the sub-tab bar (trading with each enemy, the gun, spirit and melee split, the stacks) stays on every sub-tab, so the bar no longer moves when you open Damage taken

## [0.9.3] - 2026-12-22
- **Short windows zoom the whole match page out** (down to about 80 percent, like the browser's own zoom) instead of squeezing each box, so portraits, maps and charts keep their proportions and nothing is cut. Windows taller than about 900 px are untouched. Everything sized by the window height now follows the page's real height
- Opening a match by a link, or with Newer and Older, lands with the tab bar at the top and the content in view, without gliding
- Choosing a tab no longer fades the content in each time. The glide only happens when the masthead is in view

## [0.9.2] - 2026-12-22
- The focused hero shows in the tab bar with a small menu to change it, so the hero faces in the masthead need not be scrolled back to
- Portraits are never cut: they are scaled down to the room instead. The hero tiles in the masthead are squarer so a face is not cropped at the forehead

## [0.9.1] - 2026-12-22
One screen per tab.

- Every tab now sizes its main picture, table or chart to the window, and what cannot fit gets its own scroll box instead of running off the bottom: portraits, maps, the soul web, charts, the box score, the shopping lists. Lanes sit side by side, and so do the two Underworld tables on a wide window
- The section title, subtitle and hint are one tight block
- Choosing a tab now glides (slow start, slow finish) to the content, and the new tab fades and slides in; grabbing the page stops the glide, and reduced-motion settings skip both
- Fix: the play-time heatmap on a player's page reused a class name and broke the Underworld tables in 0.9.0

## [0.9.0] - 2026-12-22
Easier to read, easier to add.

- **Match pages fit the screen:** a slimmer masthead, smaller hero faces and section titles, the stat box beside the match line, and choosing a tab scrolls so the tabs sit at the top with the content right under them. Every tab's first screen is a full view instead of a poster that runs off the bottom
- **Add a match by its number:** search a match id the site does not have and choose "Add this match". Its page waits and opens by itself when the replay has been read. A number that could be a match or a player (for example 158544856) now offers both
- **Unlocking:** no cap per player, a limit of 150 matches a day per address instead of 10 clicks, "Unlock all", and the first batch is 10 instead of 12. A big request is cut down to what is left of the daily limits
- **Steam key lookups** go to matches visitors asked for first, in the order they asked, then the newest
- **Polling:** followed players every 5 minutes; a visitor someone is looking at every 10 minutes, otherwise daily. New matches show up as locked cards
- **Expiry:** matches only visitors asked for and nobody opened for 14 days lose their data while Valve still has the replay; asking again queues them afresh
- **Player page:** records (most kills, assists, best KDA, most souls, best souls a minute, longest match), streaks, sessions and a when-they-play heatmap, all from the match history. The page and the Friends tab now say which figures need a replay
- Fixes: wording said "three weeks" where it is 30 days; history older than 30 days no longer shows as locked; a busy match service says so

## [0.8.0] - 2026-12-22
Try it without any data.

- `node replay/demo.mjs` opens a private copy of the site with one anonymised 24-minute match, so anyone can see every tab without replays, keys or a Steam account. A test keeps the sample anonymous
- A copy without Valve's art no longer shows broken-image icons

## [0.7.0] - 2026-12-21
Easier to find things.

- **Player page:** a form strip (last 10 results), a table per hero (games, win rate, average K/D/A, KDA, souls a minute) counted from the whole 30-day history, sorting (newest, most kills, most souls, longest) and "show more" paging instead of one long grid. The queue panel shrinks to one line when nothing is waiting
- **Search:** answers are cached on the server for 15 seconds and in the browser for 30; the box remembers the last 8 players and matches picked and shows them as Recent
- **Finding a stat:** the tabs are grouped under Overview, Fights, Money and Map, each tab has a one-line hint, and a "Looking for a stat?" box jumps to the right tab, switches on the right choice inside it and highlights the heading

## [0.6.0] - 2026-12-21
Locked matches and two queues.

- **A player's file** opens at once for anyone added: every normal-mode match of the last 30 days from their own history, with hero, K/D/A, result and length. Matches are **locked** until unlocked (the newest 12 are unlocked when the player is added). Unlock one, or the next 12, up to 60 per player
- **Two queues, side by side:** the key queue (finding the replay key, on its own timer so it keeps going while a replay downloads) and the download queue (key known, waiting its turn). Both are counted on the player's page, on the front desk and in the control room. Each card says where its match is: locked, just ended, looking for a key, in the download queue, working on it now, ready, archive copy or expired
- **Priority in three tiers:** the PC's own matches from the last 24 hours, then what visitors unlocked, then the PC's older matches, then upgrades. Old matches past 33 days are now set aside as expired the moment they are seen
- **The Steam bot no longer asks for keys** for the PC's own matches. They come through deadlock-api's database, fed by the ingest tool. Set `botKeys` to `true` to bring it back
- Visitors' history is kept for 30 days; the history is refreshed once a day for players someone looked at
- Limits for unlocking, tested; a test for the queues, the download order, history and unlocking (`test_queue.mjs`)
- Fix: a wake-up right after an unlock could leave the key step asleep for five minutes

## [0.5.0] - 2026-12-19
From a round of feedback.

- **Finance:** pick which heroes the charts show (all 12, one team, only the focus hero, or any mix). A new panel says what each soul source is: kills, assists, lane creeps, neutrals, bosses (the enemy's buildings), treasure (mostly the Soul Urn), denies, team bonus, boxes and the item sources
- **Less repeating:** damage, damage taken, healing and blocked damage keep their lobby chart in Finance, and their breakdown by source now lives only in Ballistics, which gains a Damage taken tab. Finance links across
- **Follow the souls:** rings on the heroes while they are stunned, slowed, silenced, rooted or disarmed, with a key. Cut from the full extract into a new `status` slice (`replay/backfill_status.mjs` made it for stored matches)
- **Playback speed:** 0.25x to 8x. 1x is the pace the map always had (20 match seconds per second)
- **Box score:** a line under the count switch says what In game, Players, Others and Everything mean
- **Search:** just the custom name of a Steam profile works, so `Puppil` finds steamcommunity.com/id/Puppil. Results say which Steam profile name they came from

## [0.4.1] - 2026-12-18
- Custom Steam profile links (steamcommunity.com/id/name) work in the search and when adding a player. The name is looked up on the public profile page, so no key is needed
- Messages say what happened and what to do, with a title and a sentence, and a calmer look: a small marker for tips and warnings, a spinner while Steam is asked
- Problems when adding a player stay on screen longer, can be dismissed, and explain the reason
- The header search box opens up when you click into it, so a pasted link can be read (the full row on a phone)

## [0.4.0] - 2026-12-18
Any player can be added.

- Search a Steam id the site does not have and it offers to add them. Their matches from the last three weeks are queued and the player's file fills in as each replay is read, with a progress page that checks again by itself
- Added players always come after the players this PC follows, a few per round, so they cannot starve your own matches
- Limits: 3 added players a day per address, 40 a day in all, 300 in all, and none when the drive has under 30 GB free. The request must come from the site itself
- Added players stay off the friends page
- A match that is only queued is labelled "In the queue", not "Waiting for a key"
- Tests for the limits (`test_track.mjs`)

## [0.3.0] - 2026-12-18
A real front door.

### Landing and search
- No more match dropdown. The site opens on a front desk: a search box, the latest matches as cards, how matches get in and what each label means
- The search takes a match id (or its first digits), a Steam id, a Steam profile link or an account id. Names are not searched
- Results are informative: a match shows date, length, result and both teams, a player shows their record, last game and favourite heroes
- Clear labels for a match that is ready, an archive copy (replay deleted), waiting for a key, or expired
- Player files list every match a player is in, filterable by result and hero, with newer and older links when a match is opened from one
- Pages have their own addresses (`?match=`, `?player=`) and work with the back button

### Under the hood
- Each match keeps a small card (teams, kills, who played what) made when it is stored, so lists and search never open a full match. `replay/backfill_cards.mjs` made them for older matches
- `/api/search`, `/api/recent` and `/api/player/<id>` replace the list of players and the list of matches
- The sitemap and the text prepared for search engines list the newest matches and name nobody

## [0.2.0] - 2026-12-18
Made for a public site.

### Privacy
- The Player dropdown is a search box: a name from its first letters, an account id or a Steam profile link. The server answers searches only and never sends the list of players
- The friends page is served only to the PC running the site
- Pages prepared for search engines no longer name players
- `node replay/hide.mjs` leaves a player out: no search hit, name masked inside every match, matches no longer listed for them
- A "Remove my data" issue template, linked from the site footer

### Viewer
- A footer with the Valve disclaimer, deadlock-api credit, the source link and the removal link
- Trading lists in Ballistics are each sorted by their own damage
- Stack names sit apart from hero names in the stacks table

### Tooling
- Offline test for the player search, included in `node replay/check.mjs`
- The layout audit no longer flags a map that has nothing to scroll along with

## [0.1.0] - 2026-12-18
First public release.

### Viewer
- Newspaper-style match viewer with 13 tabs: front page, your story, follow the souls (a live map with the scoreboard at any moment), money trail (who fed whom, kills and soul bags), obituaries, war report, box score, ballistics, underworld, finance, streets, shopping and crime map
- Box score with a count switch (in game, players, others, everything) so every number says what it counts
- Ballistics: damage, healing, mitigation, crowd control, heal prevention and killing damage by source, plus a stacks panel (Bebop's bomb, Vindicta's ult, Drifter, Trophy Collector and more)
- Friends view with win rates, item results and pair records
- Clickable match times that open the map at that moment
- Works on desktop, a monitor turned on its side and phones

### Reading replays
- One pass through the `.dem` keeps a small summary and a full extract with every message at its tick and every hero field once a second
- Replay keys from deadlock-api's database, deadlock-api asking Steam, an optional Steam bot, or a replay file saved in the game folder
- Game clock and replay clock are reconciled, so pauses do not shift times

### Running it
- One hidden app that serves the site, collects replays and supervises a Cloudflare tunnel, with a local control room
- Daily backup to a local folder with an optional mirror folder (for example Google Drive)
- Discord posting of each new match (optional)

### Tooling
- `node replay/check.mjs`, a numbers audit across stored matches, and headless smoke and layout tests
