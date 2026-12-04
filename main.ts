// Undervisited Radar: rank the next Roblox breakout.
//
// Reads every snapshot in /input/*.in (one JSON object per file:
// {"snapshot_date", "games": [...]}), writes /output/<id>.out with
// {"ranked": [game ids]} — at most 10 eligible games (under 25,000
// total visits) ranked by breakout confidence, or an empty list when
// the week looks like a no-breakout week.
//
// Method, calibrated on the kit's 12 public practice snapshots:
//  1. Week type from the platform drift: the median last-7-days /
//     first-7-days daily-visits ratio over the established games
//     (25,000+ visits). A ratio under ~0.89 means a week where
//     nothing broke out (practice: 0.84-0.87); 0.90-0.99 is quiet,
//     0.99-1.10 normal, above 1.10 viral. In a dead week we answer
//     with an empty list, which is the only passing answer there.
//  2. Per game, a robust log-linear fit of daily visits over its
//     active window (days with visits > 0), with one spike-removal
//     pass so a single viral day cannot fake sustained growth.
//     The fitted level at the snapshot and the slope (capped at
//     15%/day) project the next 30 days with the growth decaying
//     6% a day, scaled by a staying-power factor from the
//     favorites ratio and the average session length. Games with
//     one or two days of history get a modest prior growth rate
//     instead of a fitted slope, and need a much higher projected
//     total to be picked — a single day of data is a lottery ticket.
//  3. A game is picked only when its projected 30-day total clears
//     a bar that depends on the week type (quiet weeks need a
//     higher bar and a shorter list, because listing extra wrong
//     picks dilutes the score; viral weeks take up to 10 picks at
//     a lower bar). Picks are ranked by projected total.
//
// Pure Node.js, no dependencies, deterministic: same input bytes
// always produce the same output bytes.

import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, basename } from "node:path";

const INPUT_DIR = "/input";
const OUTPUT_DIR = "/output";

const SLOPE_CAP = 0.15; // max daily growth rate we trust, per day
const SLOPE_FLOOR = -0.05; // a fading game still counts a little
const DECAY = 0.94; // fitted growth decays 6% a day into the future
const NEW_GAME_PRIOR = 0.1; // assumed daily growth for 1-2 days of data
const NEW_GAME_BAR = 3.0; // multiplier on the bar for 1-2 days of data
const DEAD_RATIO = 0.89; // platform ratio below this: no-breakout week

// [bar, max picks] per week type: quiet, normal, viral.
const QUIET = [150000, 3];
const NORMAL = [180000, 6];
const VIRAL = [100000, 10];

type Game = {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
};

// Robust log-linear fit of daily visits over the active window.
// Returns the per-day log slope, the smoothed level at the last day,
// and how many days of history the game has.
function fitGrowth(daily: number[]): { slope: number; level: number; days: number } {
  const n = daily.length;
  let first = -1;
  for (let i = 0; i < n; i++) {
    if (daily[i] > 0) {
      first = i;
      break;
    }
  }
  if (first < 0) return { slope: 0, level: 0, days: 0 };
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = first; i < n; i++) {
    xs.push(i);
    ys.push(Math.log(daily[i] + 1));
  }
  const m = xs.length;
  if (m === 1) return { slope: 0, level: daily[n - 1], days: 1 };

  const fit = (xs: number[], ys: number[]): [number, number] => {
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < xs.length; i++) {
      sxx += (xs[i] - mx) * (xs[i] - mx);
      sxy += (xs[i] - mx) * (ys[i] - my);
    }
    if (sxx === 0) return [0, my];
    const s = sxy / sxx;
    return [s, my - s * mx];
  };

  let [slope, intercept] = fit(xs, ys);
  // One spike-removal pass: drop points far above the fitted line
  // (a single viral day) and refit, so spikes cannot fake growth.
  if (m >= 5) {
    let ss = 0;
    for (let i = 0; i < m; i++) ss += (ys[i] - (intercept + slope * xs[i])) ** 2;
    const sd = Math.sqrt(ss / m);
    const kx: number[] = [];
    const ky: number[] = [];
    for (let i = 0; i < m; i++) {
      if (Math.abs(ys[i] - (intercept + slope * xs[i])) <= Math.max(1.0, 2.0 * sd)) {
        kx.push(xs[i]);
        ky.push(ys[i]);
      }
    }
    if (kx.length >= 4 && kx.length < m) {
      [slope, intercept] = fit(kx, ky);
    }
  }
  const level = Math.max(0, Math.exp(intercept + slope * (n - 1)) - 1);
  return { slope, level, days: m };
}

// Projected total visits 30 days after the snapshot, with the
// number of days of history behind the projection.
function projectedTotal(g: Game): { total: number; days: number } {
  const { slope, level, days } = fitGrowth(g.daily_visits);
  const favRatio = g.favorites / Math.max(1, g.visits);
  const session = g.avg_session_min || 0;
  // Staying power: favorites share and session length scale growth.
  const quality = Math.min(
    1.6,
    (0.55 + 0.9 * Math.min(favRatio / 0.08, 1)) * (0.75 + 0.5 * Math.min(session / 20, 1)),
  );
  if (days <= 1) {
    // One day of data: no slope to fit. Assume the prior growth rate.
    const rate = NEW_GAME_PRIOR * quality;
    let future = 0;
    for (let k = 0; k < 30; k++) future += g.daily_visits[g.daily_visits.length - 1] * (1 + rate) ** k;
    return { total: g.visits + future, days };
  }
  let s = slope;
  if (days <= 3) {
    // Few days: shrink the fitted slope toward the prior.
    s = s * (days / 4) + NEW_GAME_PRIOR * (1 - days / 4);
  }
  s = Math.max(SLOPE_FLOOR, Math.min(s, SLOPE_CAP));
  const effective = s > 0 ? s * quality : s;
  let future = 0;
  let current = level;
  for (let k = 0; k < 30; k++) {
    current = current * (1 + effective * DECAY ** k);
    future += current;
  }
  return { total: g.visits + future, days };
}

// Median last-7 / first-7 daily-visits ratio over the established
// games (25,000+ visits): the platform's drift for this week.
function platformRatio(games: Game[]): number {
  const ratios: number[] = [];
  for (const g of games) {
    if (g.visits < 25000) continue;
    const d = g.daily_visits;
    if (d.length < 2) continue;
    const half = Math.min(7, Math.floor(d.length / 2));
    const first = d.slice(0, half).reduce((a, b) => a + b, 0);
    const last = d.slice(d.length - half).reduce((a, b) => a + b, 0);
    ratios.push(last / Math.max(1, first));
  }
  if (ratios.length === 0) return 1;
  ratios.sort((a, b) => a - b);
  const mid = Math.floor(ratios.length / 2);
  return ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2;
}

function rankSnapshot(snap: { games: Game[] }): string[] {
  const ratio = platformRatio(snap.games);
  if (ratio < DEAD_RATIO) return [];
  const [bar, maxPicks] = ratio < 0.99 ? QUIET : ratio < 1.1 ? NORMAL : VIRAL;
  const scored: { id: string; total: number }[] = [];
  for (const g of snap.games) {
    if (g.visits >= 25000) continue;
    const { total, days } = projectedTotal(g);
    const need = bar * (days <= 2 ? NEW_GAME_BAR : 1);
    if (total >= need) scored.push({ id: g.id, total });
  }
  scored.sort((a, b) => b.total - a.total || (a.id < b.id ? -1 : 1));
  return scored.slice(0, maxPicks).map((s) => s.id);
}

function main(): void {
  // Also honour an explicit input path for local testing.
  const explicit = process.argv[2];
  const files = explicit
    ? [explicit]
    : readdirSync(INPUT_DIR)
        .filter((f) => f.endsWith(".in"))
        .map((f) => join(INPUT_DIR, f));
  if (!existsSync(OUTPUT_DIR)) mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const file of files) {
    const stem = basename(file).replace(/\.in$/, "");
    const snap = JSON.parse(readFileSync(file, "utf8"));
    const ranked = rankSnapshot(snap);
    writeFileSync(join(OUTPUT_DIR, `${stem}.out`), JSON.stringify({ ranked }) + "\n", "utf8");
  }
}

main();
