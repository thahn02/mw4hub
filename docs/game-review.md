# Game review: what it does, what it reads, and what is proven

Page: `/review/` (Log > Game review). Demo, a made-up match on a made-up map: `/review/?demo=1`.

## What the game offers (checked 2026-12-29)

Modern Warfare 4 has Theater: recorded matches can be replayed with a free camera or in first or third person, with screenshots and clips. We found no documented file export, replay data format or way to drive Theater from outside the game. So this site does not open the game, does not read replay files and does not watch anything by itself. A person records each view from Theater and adds the files.

## Capture guide

1. In Modern Warfare 4, open Theater and pick the finished match.
2. For each player Theater lets you watch, switch to their first-person view and play the match from the very start.
3. Record the screen while it plays: the Create or Capture button on a console, or OBS or the GPU recorder on PC. One file per player, named after the player.
4. Keep the HUD on, with the minimap and kill feed in view. Use the same HUD layout for every recording.
5. Let it run to the end without pausing, rewinding or changing speed. If you have to, mark it as a cut in Set up.
6. Optional: one more pass with the free camera from above, to check positions against.
7. In Game review: New review, fill in the match and roster, add the files, set up the first one, press Read.

MP4 and WebM work if the browser can play them. Files are read on the device and never uploaded or stored.

## How a recording is read

- **Position:** the minimap is slid over the site's own top-down map picture until the walls line up (`review-vision.js`). Every wall in view is a landmark. The analyst boxes the minimap and sets how far it is zoomed, with a live preview and a Find the best fit button.
- **Facing:** if the minimap turns with the player, the turn that lines the walls up. If it is north-up, the shape of the arrow in the middle; when that is unclear the facing is unknown and no arrow is drawn. Facing is never taken from the direction of travel.
- **Kills:** the kill feed box is read as text whenever it changes, and names are matched to the roster. Team comes from the roster, never from colour.
- **Time:** one recording has its match start marked by hand. The others line up from the kills they share with it. Time is elapsed milliseconds; the on-screen clock is never used, because it pauses and repeats. Resolution is the reading rate, 4 frames a second.
- **Deaths and respawns:** a death is the kill-feed line. A respawn read from video is the first confident position at least 1.5 s later; it is marked estimated and keeps the review Partial until someone confirms it.

Not read from video: other players' minimap dots, the score, the HUD clock, the player's name, floors. Those come from a track file or from fixes by hand.

## Conventions

- `t`: whole milliseconds since the match started.
- `x`, `y`: 0 to 1 from the top-left corner of the square map picture in `src/images/maps/`.
- `facing_deg`: clockwise from the top of the map. 0 up, 90 right. Empty means unknown.
- A sample: `[t, x, y, floor, facing, status, source, frame, confidence, sighting]`. Status `o` observed, `c` corrected. Estimated stretches are drawn, not stored.

Tolerances (`TOL` in `review-engine.js`, each tested): readings 0.6 s apart or less are one observation; a hole up to 1.5 s is bridged as estimated if the speed is under 0.12 map widths a second; anything longer, a jump, an unseen floor change, a cut, a wall (where wall data exists) or a death breaks the line. The same kill within 1.5 s in two recordings is one kill. Two views of one player more than 6% of the map apart is a conflict.

## Storage and files

- IndexedDB `mw4hub-review`, store `reviews`: one object per review (`meta`, `players`, `rounds`, `sources`, `tracks`, `events`, `edits`, `comments`, `step`, `shared`, `from`). Each recording keeps its raw readings in its own time (`sources[].raw`), so re-syncing or re-reading one never touches fixes or notes.
- Fixes are a list laid over the readings (`edits`), each with what the recording showed (`was`). Undo removes the last one.
- Track file template: `/assets/review-template.csv`. Columns: `row` (sample, kill, death, respawn, hill, obj, score, round, result), `t_ms`, `player` (roster name, or us1..us4, them1..them4), `x`, `y`, `floor`, `facing_deg`, `state`, `confidence`, `seen_by`, `target`, `value`, `note`. JSON: `{ "rows": [ ... ] }` with the same names.
- Review file (Share > Save as a file): the replay and notes, no raw readings, never video.

## Sharing

Same model as My stats (`docs/player-stats.md`): device to device, each person approved and ticked by the owner, checked on every answer. A review is sent only if it is also marked shared. A link holds ids and a time, never match data. Notes merge by newest edit and travel both ways once each side has ticked the other. Removing a tick stops everything from then on; it cannot take back a copy someone already has.

## Tests and measured results (2026-12-29)

`node tools/test-review.js`: 105 checks on the rules. `node tools/check-review.js`: 95 checks on the page in a browser.

Covered: 4v4 with eight views; a partial import; a recording starting a minute late and running slightly fast; turning and north-up minimaps; 24 kill-feed readings becoming 3 kills; two killers for one death flagged; a side switch; stacked floors; unknown facing; a death at 42.000 and respawn at 45.000 (route present at 41.999, gone at 42.000, one new point at 45.000, identical after repeated seeks, other players unbroken); a file that is not a video; pause and continue; a link opened without access, by an approved teammate, by an approved one not ticked, by another team, and by someone posing as a teammate.

**Every number below is from made-up footage: scoreboards and minimaps drawn by the test over the real Lotus map picture, encoded as video, then read by the page. Tolerances: position 3% of the map width, facing 20 degrees, time 0.4 s.**

| Measure | Result |
|---|---|
| Frames checked, located | 215 of 215 |
| Position error | mean 0.16% of map width, 95th percentile 0.27%, worst 0.33% |
| Facing error | mean 1.9 degrees (turning minimap 0.3, arrow 3.3); read on 215 of 215 |
| Kills | 3 of 3, none extra, each seen by both recordings and counted once |
| Kill timing | within one reading step (0.25 s) |
| Second recording's offset | found exactly (7.5 s) from shared kills |
| Reading speed | about 10 times faster than the recording plays, on the test machine |
| Unresolved conflicts | 0; 1 respawn time estimated and flagged |

## Not verified, and what is needed

Nothing has been checked against real Modern Warfare 4 footage. Needed: one real recording of a known match, plus a handful of frames where someone marks by hand where the player stood and looked.

- Whether the in-game minimap looks enough like the site's map pictures for the walls to line up. This is the main unknown. If it does not, positions come from a track file or are placed by hand in Fix.
- The arrow's shape and colour, the kill feed's layout and fonts, and what the screen shows during a killcam.
- Whether Theater lets you watch enemy players, and whether it keeps the HUD.
- Fast real play: the test covers a half turn between two frames, not sustained flicks.
- Wall data: no map has any, so routes are never checked against walls on real maps.
- Sharing between separate phones over the public relay.
