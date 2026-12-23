# Contributing

Small, focused pull requests are easiest to review.

1. `cd replay && npm install`
2. `node replay/demo.mjs` opens a private copy of the site with an anonymised sample match, so you can see your change without any replays or keys.
3. Make the change. The viewer is plain JavaScript in `replay/app/`, the reader and server are in `replay/`.
4. `node replay/check.mjs` must pass. It checks every script parses, the Python compiles, the offline tests, and that the production bundle builds.
5. For anything visual, look at it at desktop width and at phone width (390 px). `replay/smoke.mjs` and `replay/audit_layout.mjs` open every tab in a headless browser if you have `puppeteer-core` and a Chrome headless shell. `replay/ux_crawl.mjs` also clicks every sub-tab control and reports anything that jumps, overflows or errors.

Conventions
- Commit messages: Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`), one logical change each.
- A number shown in two places must agree. `replay/audit_numbers.mjs` checks this across stored matches.
- Say what a number counts (players only, or everything on the map). The viewer tags the box score columns for this reason.

Never commit
- a player list (`players.json`), a Steam token (`out/gcbot.json`), a Discord webhook, a replay (`.dem`), or any of Valve's game art. They are all in `.gitignore`.
- real player names in tests, screenshots or examples. Use `Player 1`.

You do not need a Deadlock install to run the check or the tests, only to build the art for a full local site.
- A number you do not understand? Look it up in `docs/STATS.md`. If it is not there, find out from a replay with `replay/tools/download.mjs` and `replay/tools/currency.mjs`, and add what you found there
