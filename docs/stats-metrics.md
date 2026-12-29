# Player stats: metric definitions

Made by `node build.js` from `src/assets/stats-engine.js`. Every metric uses only matches that have all of its inputs, and the page shows how many that was. A missing input is never counted as zero. If the sum cannot be worked out, the page says Unavailable. Zero deaths with at least one kill shows as Deathless with the kill count.

## Match totals

| Metric | Formula | Needs | Unit |
|---|---|---|---|
| Matches with a result | Wins, losses and draws | result | count |
| Win rate | Wins ÷ (wins + losses). Draws are left out. | result | percent |
| Win streak now | Wins in a row up to the newest match | result | count |
| Best win streak | Most wins in a row | result | count |
| Kills | Sum of kills | kills | count |
| Deaths | Sum of deaths | deaths | count |
| Assists | Sum of assists | assists | count |
| K/D | Total kills ÷ total deaths over the same matches, never an average of match K/Ds | kills, deaths | ratio |
| Eliminations per death | Total eliminations ÷ total deaths. Eliminations include shared kills, so they are kept apart from kills. | eliminations, deaths | ratio |
| Kills per match | Total kills ÷ matches | kills | number |
| Score per minute | Total score ÷ minutes of those matches | score, match length | count |
| Damage per minute | Total damage ÷ minutes of those matches | damage dealt, match length | count |
| Kills per minute | Total kills ÷ minutes of those matches | kills, match length | ratio |
| Damage dealt ÷ taken | Total damage dealt ÷ total damage taken | damage dealt, damage taken | ratio |
| Accuracy | Total hits ÷ total shots | shots hit, shots fired | percent |
| Headshot kills | Total headshots ÷ total kills | headshots, kills | percent |
| Longest kill streak | Highest single-match streak | longest kill streak | count |
| Time moving | Average across matches of Activision’s own figure | time moving | percent |
| Activision skill value | The value on the newest match. Activision uses it for matchmaking and does not explain the scale. | activision skill value | count |

## Objective results

| Metric | Formula | Needs | Unit |
|---|---|---|---|
| Hill time | Sum of hill time | hill time | minutes and seconds |
| Hill time per match | Total hill time ÷ matches | hill time | minutes and seconds |
| Objective kills | Sum of objective kills | objective kills | count |
| Defends | Sum of defends | defends | count |
| Captures | Sum of captures | captures | count |
| Plants | Sum of plants | plants | count |
| Defuses | Sum of defuses | defuses | count |

## Rounds

| Metric | Formula | Needs | Unit |
|---|---|---|---|
| Opening duel win rate | Opening duels won ÷ (won + lost). An opening duel is the first kill of a round, counted by you or read from the scoreboard. | opening duels won, opening duels lost | percent |
| First deaths | Sum of opening duels lost | opening duels lost | count |
| Kills per round | S&D kills ÷ rounds played (both scores added) | kills, S&D score | ratio |
| Deaths per round | S&D deaths ÷ rounds played | deaths, S&D score | ratio |

## Where the inputs come from

Activision download: result, length, kills, deaths, assists, score, damage dealt and taken, headshots, shots, hits, longest streak, speed, time moving, skill value. Scoreboard picture, CSV, JSON or typed: whatever is on the scoreboard, including hill time, objective numbers and team score. Each number remembers its source.

## Not available from any source yet

- **Points by hill, opening holds, breaks and rotation outcomes** (hardpoint timeline). Needs the score at each hill change.
- **Trades and untraded deaths** (round and event logs). Needs a kill feed with times. A trade will be: a teammate kills your killer within 5 seconds of your death. Each enemy death can trade only the latest untraded death it follows, so overlapping fights are not counted twice.
- **Multi-kills, survival time and clutches** (round and event logs). Needs a kill feed with times and who was alive.
- **Arrival before the hill opens, respawn to objective, routes and role play** (positions and timestamps). Needs reviewed game footage with times.
