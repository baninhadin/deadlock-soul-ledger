# Soul Ledger

[![CI](https://github.com/baninhadin/deadlock-soul-ledger/actions/workflows/ci.yml/badge.svg)](https://github.com/baninhadin/deadlock-soul-ledger/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Deadlock match analysis built from the replay itself: who gave souls to whom, every fight, every ability and item, damage by source, stacks, and a 1920s-newspaper viewer for it all. Statlocker-style stats, but focused on one match at a time and read from the full replay rather than the post-match summary. What every number means, checked against real replays, is in [docs/STATS.md](docs/STATS.md).

**Live site:** https://deadlock.tole.lol

Not affiliated with or endorsed by Valve. Deadlock and its art belong to Valve. This repo contains none of it, the screenshots below show it only as the game's own portraits and icons inside the viewer.

![The front desk: search by match id or Steam id, with results that show the match](docs/screenshots/landing.webp)

![A match's front page: headline, MVP, highlights and the MVP count](docs/screenshots/front-page.webp)

## What it shows
- **Follow the souls:** a map you can scrub, with every hero's items, abilities and net worth at that second
- **Money trail:** who fed whom, kills and soul bags, as a web and a table
- **Ballistics:** damage, healing, blocked damage and crowd control by source, and the stacks that build up all match (Bebop's bomb, Vindicta's ult, Trophy Collector)
- **Box score:** the game's own numbers, with a switch for players only, everything else, or both, so you can see what each one counts
- **Finance:** net worth and other stats over time, and where every soul came from. The game files four different things under "Neutrals" (jungle camps, the Mid Boss, soul bags you pick up, and the orbs of Sinner's Sacrifice); Soul Ledger splits them
- **Obituaries, war report, streets, shopping, crime map** and a friends view
- **Player files** for anyone: add a Steam id and their last 30 days appear from their match history (record, heroes, streaks, when they play); you unlock the matches whose replays you want read
- **A "find a stat" box** that jumps to the tab holding any number you are looking for

<table>
  <tr>
    <td><img src="docs/screenshots/follow-the-souls.webp" alt="Follow the souls"></td>
    <td><img src="docs/screenshots/money-trail.webp" alt="Money trail"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/ballistics-stacks.webp" alt="Ballistics and stacks"></td>
    <td><img src="docs/screenshots/finance.webp" alt="Finance"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/obituaries.webp" alt="Obituaries"></td>
    <td><img src="docs/screenshots/box-score.webp" alt="Box score"></td>
  </tr>
</table>

A player's file, and the same on a phone:

<img src="docs/screenshots/player-file.webp" alt="A player's file" width="520"> <img src="docs/screenshots/phone-landing.webp" alt="The front desk on a phone" width="220"> <img src="docs/screenshots/phone-ballistics.webp" alt="Ballistics on a phone" width="220">

Screenshots use a real match with every player name replaced.

## How a match gets in
A match needs its replay, and a replay needs a key (a "salt") from Valve. Soul Ledger asks for keys in this order and stops at the first that answers:

1. **The ingest tool on the same PC** (see below). It reads the key out of the running game a couple of minutes after a match ends and saves it in a file; Soul Ledger reads that file. This is why your own matches are ready in about 10 minutes.
2. **deadlock-api's key database.** Community tools collect salts into a shared database; we ask it for each match. Free, no meaningful limit. Keys for matches nobody's game saw arrive late, often hours.
3. **deadlock-api asking Steam for us.** Capped at 3 lookups an hour, spent on matches people asked for first, then the newest.
4. **A Steam bot of your own** (optional): for your matches only, three tries each.
5. **A `.dem` file you already have.** Watch the match in Deadlock and the file lands in `Deadlock/game/citadel/replays`. Soul Ledger notices it and reads it.

With a key, the replay downloads from Valve's CDN (300 to 600 MB), is read once, and is deleted. Valve removes replays after about 30 days, so a match with no key by then is marked expired and cannot be recovered.

## Help the key pool (ingest tutorial)
Everyone's matches resolve faster when more people feed deadlock-api's database. These are their tools, not ours, so check their README for the current steps. Both are MIT licensed.

**deadlock-api-ingest** runs on your PC next to the game and passes salts it sees to the database.
- Windows installer, or in PowerShell: `irm https://raw.githubusercontent.com/deadlock-api/deadlock-api-ingest/master/install-windows.ps1 | iex`
- Linux: `curl -fsSL https://raw.githubusercontent.com/deadlock-api/deadlock-api-ingest/master/install-linux.sh | bash`
- macOS: `curl -fsSL https://raw.githubusercontent.com/deadlock-api/deadlock-api-ingest/master/install-macos.sh | bash`
- It starts at login. `deadlock-api-ingest --gui` shows its status.
- What it reads: Steam's local HTTP cache and, while the game runs, the game's memory (not on macOS). `--no-memory` and `--no-gc` turn those off.
- What it sends: match ids and salts, plus your Steam account id so your uploads are credited. If Steam game-server requests are on, it also uses your friends' account ids to find their new matches. Your Steam session goes only to Steam.

**public-ingest** is for fetching salts for a list of matches you choose, from your own Steam account.
- Needs a Steam account that owns Deadlock, and Docker or Rust.
- `docker run --rm -it --pull always ghcr.io/deadlock-api/public-ingest:latest public-ingest --username STEAM_USERNAME --password STEAM_PASSWORD --match-ids 12345 12346`
- Per their README, only salts leave your PC. Use a spare account if you are unsure.

Never paste a Steam password into any website, ours included. Neither tool needs one on a web page.

## Try it with no data
```
cd replay && npm ci && cd ..
node replay/demo.mjs
```
Open http://127.0.0.1:8127/?match=154545384. It is a private copy of the site (in `out/demo`) with one anonymised 24-minute match: every tab works, with no replay, key or Steam account needed. Hero portraits are Valve's and are not in the repo, so you see names instead. `node replay/demo.mjs --reset` starts over.

## Running it yourself
Needs Node 22+, Python 3, and a Deadlock install (for the art).

1. `cd replay && npm install`
2. Build the art from your own game files (Valve's, never committed): `python replay/assets.py`, `python replay/mapdata.py`, then `python replay/optimize.py`
3. `npm run build` inside `replay/`
4. Optional, to put it on the internet: copy `tunnel.example.yml` to `tunnel.yml` and fill it in for your own Cloudflare tunnel (`NO_TUNNEL=1` skips it)
5. `ledger start` (Windows: `ledger.bat start`), then `ledger install` to start at logon

Other commands: `ledger stop | restart | status | logs [-f] | admin | uninstall`.

Open `/admin` on the same PC, choose a password the first time, and add players with a Steam profile link. Data lives in `out/ledger.db` (SQLite) and `out/matches/`, logs in `out/logs/`.

Check everything with `node replay/check.mjs`.

## Running it on a Raspberry Pi
The public site can run in Docker on a Raspberry Pi 4 (arm64) instead of a PC: `Dockerfile`, `docker-compose.yml` and `.github/workflows/deploy.yml` do it, and a push to `main` updates it. The Pi side (a limited `deploy` user, the health wait and the automatic rollback) belongs to the owner's home server and is not part of this repo; the compose file, the image and the backup hook are.

How a push gets there: the workflow runs the checks on a free GitHub arm64 runner, builds a `linux/arm64` image, pushes it to `ghcr.io/baninhadin/deadlock-soul-ledger:latest`, then sends `docker-compose.yml` and `deploy/pi-backup-hook.sh` to the Pi over ssh, which pulls the image, restarts the container, waits for its healthcheck and goes back to the old image by itself if it does not come up. Pull requests only run the checks and a test start of the image.

Where things live (see the volumes in `docker-compose.yml`):
- `/opt/soul-ledger/out` on the SD card: `ledger.db` and small state (never put SQLite on the hard disk)
- the hard disk: `rich/` (the full extracts, 12.8 MB a match, cannot be rebuilt once Valve deletes the replay), `matches/`, `downloads/`, `logs/`
- `/opt/soul-ledger/img` (Valve's art, read-only) and `players.json` (seeds an empty database only), copied from the PC once
- `/opt/soul-ledger/.env`, created by hand and never in git: `PORT=8126` and the switches `NO_FETCH`, `NO_BOT`, `NO_TUNNEL`, `NO_EXPIRE`, `NO_BACKUP`, `NO_GAMELOG`. All six switched on is a read-only staging copy that fetches nothing; going live means removing `NO_FETCH`, `NO_EXPIRE` and `NO_BACKUP` (and `NO_BOT` if the Steam bot should run there), then `docker compose up -d`. Only one machine may fetch and run the bot at a time.

What a Pi has no use for: the game folder watcher, the game log follower and `pauseWhilePlaying` do nothing without the game, and the ingest tool's key file lives on the PC, so matches get their key from deadlock-api's database, Steam and (optionally) the bot. Run the ingest tool on the PC next to the game and the keys still arrive that way.

The control room and the Friends page only answer on the machine itself. To reach them from elsewhere, point a second hostname at the same port, put a Cloudflare Access application in front of it that allows only your email, and set in `.env`: `ADMIN_HOST` (that hostname), `ACCESS_TEAM` (your Access team name) and `ACCESS_AUD` (the application's audience tag). A request is let in only with a token signed by your team for that application, and the admin password is still asked. Leave `ADMIN_REMOTE` unset. The first admin password can only be set on the machine itself, so bring over a database that already has one.

The PC can also send both files to the Pi, for keys and match detection as fast as before. Copy each one to a temporary name and rename it (a half-copied log makes the follower start over), only when it changed, then set in `.env`:
- `INGEST_SALTS`: the copy of the ingest tool's `fetched-salts.jsonl`
- `GAME_LOG`: the copy of the game's `console.log`, with `NO_GAMELOG` removed
- `TZ`: the PC's time zone, such as `Asia/Jakarta` (the log has local times with no zone, so without it own matches are fetched hours late)

Settings for a Pi, in the database `meta` table: `backupDir` and `backupMirror` set to an empty string switch the file backup off (the Pi's nightly job takes a snapshot of the database with `deploy/pi-backup-hook.sh`, and `rich/` and `matches/` are mirrored from outside). The reader and slicer are capped at 1.5 GB and 2 GB of heap and a parse of a big replay can take ten minutes, so run one at a time (the fetcher already does) and keep the unlock limits in `replay/track.mjs` low.

Check that the Pi reads a replay exactly like the PC: on the PC `node replay/tools/download.mjs <matchId>` then `node replay/tools/parity.mjs <matchId> --write reference.json`; on the Pi, in the container, the same download and `node replay/tools/parity.mjs <matchId> --against reference.json`. It prints SAME, or the parts that differ, and exits 1 on a difference. It writes nothing to the database.

Restore: put `ledger.db` (a snapshot from `pi-backups/soul-ledger/` in Google Drive, or from `/opt/soul-ledger/out/snapshots`) back in `/opt/soul-ledger/out/`, make sure `rich/` and `matches/` are on the hard disk (or restore them from the Drive mirror), and start the container. Matches whose `rich/` file is lost can only be read again while Valve still has the replay.

## Privacy
The site has a front desk with one search box. It takes a match id (or its first digits), a Steam id, a Steam profile link or an account id. Names are not searched, so nobody can be found by guessing. A match result shows its date, length, result and both teams, with a label for matches that are still waiting for a key or have expired. A player result shows their record and favourite heroes and opens their file, where every match they are in is listed and can be filtered by result or hero.

Visitors never receive a list of players, the friends page is only served to the PC running the site, and the text search engines see names nobody.

### Followed players, visitors, locked matches and the two queues
There are two kinds of player. **Followed** players are the ones listed in `players.json` or added in the control room (you and your friends): their new matches are found every 5 minutes and collected automatically, first in line, never expired. **Visitors** are anyone who searched a Steam id (or the custom name of a Steam profile) the site did not have and pressed Add.

Adding a visitor checks there is a Deadlock match from the last 30 days, saves their history, and their player's file opens at once with every normal-mode match from those 30 days: hero, K/D/A, result, length. The newest 10 are collected; the rest are **locked** until someone presses Unlock (one match, the next 10, or all of them). A visitor's history is refreshed every 10 minutes while someone has their page open or looked at it in the last day, otherwise once a day, and new matches appear as locked cards.

A match can also be added by its number: search a match id the site does not have and choose "Add this match". The site checks it exists at deadlock-api, queues it, and its page opens by itself when the replay has been read.

An unlocked match goes through two queues that run side by side and are both counted on the page and in the control room:
1. **Key queue** (looked at every 20 seconds): the match needs a replay key. It asks deadlock-api's database (no real limit) and keeps deadlock-api's Steam lookups (3 an hour) for matches visitors asked for, in the order they asked, then the newest. A key usually appears within minutes of a match ending.
2. **Download queue:** the key is known; replays are downloaded and read one at a time.

Priority in the download queue, highest first: the PC's own matches from the last 24 hours, then matches visitors unlocked, then the PC's older ones, then upgrades. Added players never delay the PC's own matches.

The PC's own matches ask for their replay key in this order: first the file the ingest tool writes on this PC (`%APPDATA%\deadlock-api-ingest\fetched-salts.jsonl`, or the path in `INGEST_SALTS`), which has the key about two minutes after the match ends, then deadlock-api's database (fed by [deadlock-api-ingest](https://github.com/deadlock-api/deadlock-api-ingest) on the PC, which often has only the metadata key and not the replay key), then deadlock-api's Steam lookup (3 an hour, one of them kept for a match from the last four hours, and a match Steam could not find is not asked again for two hours), then the Steam bot, which only ever asks for the owner's matches, three tries each. Set the `botKeys` setting to `false` to switch the bot off

A match that only visitors asked for (no followed player in it) and nobody has opened for 14 days loses its data, as long as Valve still has the replay (28 days), and asking for it again queues it afresh. The `expireDays` setting changes the 14, and 0 turns this off.

Limits are in `replay/track.mjs`: 3 added players a day per address, 40 a day in all, 300 in all; 60 unlocked matches a day per address and 100 a day in all (a big request is cut down to what is left, not refused); nothing new when the data drive has under 30 GB free. The `Origin` of the request must be the site itself.

The player's file and its records (form, hero table, bests, streaks, when they play) come from the player's match history, which covers every match of the last 30 days. They do not need a replay. Damage, items, parries and the map need the replay, so they exist only for matches marked Ready.

To leave someone out of the site: `node replay/hide.mjs <account id or Steam profile link>` (add `--undo` to show them again, `--list` to see who is hidden). They disappear from the search, their name is masked inside every match, and matches are no longer listed for them. The site notices within about 15 seconds. The footer links to a "Remove my data" issue for anyone who asks.

## Parts
- `replay/replay.mjs` reads one `.dem` into JSON (deademx parser)
- `replay/ledger.mjs` is the app: `web.mjs` site, `admin.mjs` control room, `fetcher.mjs` replay collector, `store.mjs` SQLite, `slices.mjs` per-tab data
- `replay/app/` the viewer (plain JS, built with esbuild)
- `replay/assets.py`, `mapdata.py`, `optimize.py` build portraits, icons and map art (WebP) from your own install
- `mod/` an in-game live panel (Panorama)

## Steam bot (optional)
A spare Steam account asks Deadlock's game server for a player's match list, so new matches show within minutes with their mode (bot and side-mode games are skipped). The bot asks for a replay key only as a last resort, for the owner's matches only, because Steam blocks accounts that ask often.
- One-time login, in your own terminal: `node replay\gcbot.mjs login` (the token is saved to `out\gcbot.json`, keep it private)
- Try one match: `node replay\gcbot.mjs ask <matchId>`

## The full extract
Every replay is read once. The site keeps a small summary plus a full extract in `out/rich/<id>.v4.json.br` (about 5 to 25 MB a match): every useful message at its exact tick (damage, kills, bullets, souls, abilities, items), every field of every hero, player, team and boss once a second, every buff and debuff, and the post-match details. Other people's names and Steam ids are left out. `slices.mjs` cuts small per-tab files from it, served at `/api/match/<id>/<slice>`. The replay itself is deleted after reading, so anything not in the extract is gone.

A match whose replay has expired keeps its old data and is marked deprecated on the site.

## Not in the repo
`out/` (database, matches, logs), `replay/app/img/` (game art), `csdk/` (modding SDK), `players.json` (your player list, see `players.example.json`), `tunnel.yml` (see `tunnel.example.yml`), `out/gcbot.json` (Steam token).

## Contributing and security
Run `node replay/check.mjs` before a pull request. Never commit a player list, a Steam token, a Discord webhook or a replay. If you find a way to read another player's private data, open a private security advisory instead of a public issue.

## License
MIT, see `LICENSE`. Thanks to the deadlock-api project, whose key database makes this practical.
