# Changelog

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
