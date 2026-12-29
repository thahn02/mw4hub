# Player stats: sources, data, sharing and tests

Page: `/stats/` (Log > My stats). Demo with a made-up player and test provider: `/stats/?demo=1`.

## Provider capability report (checked 2026-12-29)

| Source | Status | What it gives | What it does not |
|---|---|---|---|
| Activision data download, [privacy portal](https://support.activision.com/privacy) | **Working import.** Tested on made-up files with the MW4 table layout, not yet on a real player's file | Every MW4 multiplayer match: match ID, start, end, map, mode, result, score, kills, deaths, assists, damage, headshots, shots, hits, streak, speed, time moving, skill value | Team score, hill time, objective numbers, playlist, live data |
| Scoreboard picture | **Working import.** Tested on drawn scoreboards, not yet on a real MW4 one | Whatever columns are in the picture, once the player has checked them | Anything not on the scoreboard |
| Typed in, CSV, JSON | **Working import** | Anything the player enters | |
| Live connection to Activision | **Awaiting authorized access** | Nothing today | |

**Live connection.** Activision says its stats APIs are for its own tools and for approved partners and licensees ([Managing Your Activision Account](https://support.activision.com/articles/managing-your-activision-profile)). We found no public documentation, sign-up page, field list, update delay, polling limit or rule on team sharing. Libraries and sites that work without that approval use private endpoints with a player's login or session token, so none is used here. In-progress match data: no authorized source found.

**Data download.** The player signs in at Activision, never here. Players report a ZIP by email in about a day. Activision states no fixed limit but may refuse excessive or repetitive requests. It is a copy of the past, not a feed, so it cannot be checked every five minutes. The layout comes from the MIT-licensed [skill_report](https://github.com/hillpd/skill_report) project, including which two maps the file names wrongly (Multiplayer is Cachette, Campaign is Canyon). Rows with cells missing are left out and counted, not guessed.

**If access is ever granted.** A provider is `{ id, name, minSeconds, fetch({ since }) }` returning `{ matches, asOf }`, or throwing `{ code: 'rate', retry }`, `{ code: 'revoked' }` or any error for an outage. The poller in `stats-engine.js` already does the rest: a check at the start, every 300 seconds or slower if the provider asks, one check however many tabs are open, 30 minutes of overlap for late corrections, back-off, and a stop on revoke, on 90 idle minutes and at session end. A real provider needs its secret on a server, which this site does not have, so that has to come first. One check across a player's several devices also needs that server; today the sharing is per browser.

## Setting up (for a player)

1. Open Log > My stats. Type a match in, read a picture, or follow "Bring your full history".
2. My profile: add the Activision ID as `PlayerName#1234567`. It is a label and finds your row in pictures. It always shows as self-reported.
3. Team: start a team, send the link, approve each person, tick what they may see.

## Data

`localStorage` `mw4hub:stats`: `{ v, pid, me: { id, was[] }, matches[], ses[{ id, s, e }], set }`. `pid` stays the same through renames. Up to 4,000 matches.

A match: `id`, `src` (act, shot, csv, json, hand), `ext` (Activision match ID), `t` and `e` (start, end), `ap` (time is approximate), `m`, `k`, `r` (w, l, d), `us`, `them`, `role`, `pl`, `sn`, `n` (private note), `sid` (session), `sh` (picture fingerprint), `fin` (final or provisional), `f` (numbers) and `fs` (the source of each number). A number nobody gave is absent, never zero.

One match, once: same `ext` is the same match. A later official result joins a typed match when map, mode, time, kills and deaths agree and only one fits; it keeps the numbers only the player knew. Anything less certain is put to the player. Official numbers beat imported ones, then pictures, then typed.

Import templates: `/assets/stats-template.csv` and `.json`, made by the build. Metric definitions: `stats-metrics.md`.

## Sharing

There is no account system and no server with anyone's stats, so the player's own device decides. Each browser makes a key it cannot give away. A teammate's request is signed with that key and tied to that one connection; the player's device checks it, then reads this player's ticks from storage before every answer and every update. A code or link only helps people find each other. Removing or unticking cuts access at once and clears it from the other screen. Shared stats are kept in memory only and dropped after 15 minutes without a link.

- Stored in `mw4hub:team-stats`: `{ code, tag, name, people[{ fp, name, ok, off, g: { summary, log, session } }] }`.
- Never sent: notes, picture fingerprints, session ids, Activision ID, skill value.
- Both people need the page open. Clearing browser data makes a new identity that must be approved again.
- It cannot take back what somebody already saw, and someone could alter their own copy of the page to keep what they were shown.
- Names in a team are typed by their owner. The six-character check code is how to be sure who is asking.

## Tests

`node tools/test-stats.js` (numbers, files, duplicates, five-minute checks on a fake clock, sharing rules) and `node tools/check-stats.js` (the page in a browser: import-only session, ZIP, picture, two tabs from 12:00 to 12:16, every view at four sizes, and four devices sharing: allowed, removed with the old link, another team, impostor).
