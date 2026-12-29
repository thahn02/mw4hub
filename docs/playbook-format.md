# Playbook format

A plan is a JSON file for one map. `Save as file` and `Open file` in the Playbook tab read and write it.

```json
{ "v": 1, "map": "lotus", "name": "Team plan", "entries": {
  "2.a.ar.rotate": { "say": "ROTATE NOW · BROKEN", "sub": "Outer lane, watch Docks", "from": "Residential", "to": "Broken", "alt": "Street",
    "at": [0.83, 0.52], "face": [0.72, 0.46], "path": [[0.2, 0.42], [0.55, 0.78], [0.83, 0.52]], "travel": 14, "setup": 6 } } }
```

The key is `hill.side.role.phase`.

- hill: 1 up. `2.*.*.rotate` is leaving P2 for the next hill; the last hill leads back to P1.
- side: `a` or `b`, the two starting spawns as listed on the live setup screen (a is blue).
- role: `ar` spawn control, `flex`, `entry`, `sub` hill.
- phase: `hold`, `rotate`, `break`, and `open` (hill 1 only, before P1 opens).

| Field | Meaning |
|---|---|
| say | The bold line: a verb and a callout, 48 characters |
| sub | The smaller line, 80 characters |
| hint | Shown under the hold line in its last 15 seconds, in place of "Leave at..." |
| at, face | Where to be and what to look at, 0 to 1 from the top-left of the map picture |
| path | The route, up to 24 points. Sides are never mirrored: draw each one |
| from, to, alt | Starting landmark, destination, backup |
| travel, setup | Seconds. The alert goes out with travel + setup seconds left |
| leave | Seconds left to leave at. Overrides travel + setup |
| after | The role this one waits for |

Steps a team has not written use the suggested plan. If there is none, the live screen shows timing and general duties.
