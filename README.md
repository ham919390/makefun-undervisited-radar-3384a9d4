# Undervisited Radar: Rank the Next Roblox Breakout

[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/ham919390/makefun-undervisited-radar-3384a9d4/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/ham919390/makefun-undervisited-radar-3384a9d4/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

An offline forecaster for the [make.fun](https://make.fun) bounty
"Undervisited Radar: Rank the Next Roblox Breakout". It reads one
snapshot of Roblox game records from `/input/<id>.in` and writes a
ranked shortlist of the games under 25,000 total visits most likely
to pass 100,000 visits within the next 30 days to `/output/<id>.out`.

## How it works

1. **Week type from the platform drift.** The median last-7-days /
   first-7-days daily-visits ratio over the established games
   (25,000+ visits) tells the week apart: under ~0.89 nothing broke
   out (practice weeks: 0.84–0.87), 0.90–0.99 is quiet, 0.99–1.10
   normal, above 1.10 viral. In a dead week the answer is an empty
   list — the only passing answer there.
2. **Per-game projection.** A robust log-linear fit of daily visits
   over the game's active window, with one spike-removal pass so a
   single viral day cannot fake sustained growth. The fitted level
   and slope (capped at 15%/day) project the next 30 days with the
   growth decaying 6% a day, scaled by a staying-power factor from
   the favorites ratio and the average session length. Games with
   one or two days of history get a modest prior growth rate and
   need a much higher projected total to be picked.
3. **Week-dependent bar and list length.** Quiet weeks need a higher
   bar and a shorter list (extra wrong picks dilute the score);
   viral weeks take up to 10 picks at a lower bar. Picks are ranked
   by projected 30-day total.

## Practice results (kit's official checker, bar 0.4)

| case | score | | case | score |
| ---- | ----- | --- | ---- | ----- |
| ex1  | 1.000 pass | | p07 | 0.515 pass |
| p01  | 0.000 fail | | p08 | 0.839 pass |
| p02  | 1.000 pass | | p09 | 0.750 pass |
| p03  | 0.531 pass | | p10 | 1.000 pass |
| p04  | 0.339 fail | | p11 | 1.000 pass |
| p05  | 0.420 pass | | p12 | 1.000 pass |
| p06  | 0.448 pass | | | |

11 of 13 pass. The two misses are honest ones: p01's breakouts are
a high-visits slow grower just under the bar and a 3-day launch whose
daily visits were already declining; p04's breakouts are low-level
growers whose projected totals fall below the bar. Runs in ~0.2s
per case (cap is 2s) and is fully deterministic.

## Run locally

```sh
node main.ts            # reads /input/*.in, writes /output/*.out
node main.ts <file.in>  # one snapshot (still writes to /output)
```

Pure Node.js 22, no dependencies.
