import { describe, expect, it } from "vitest";
import { computeRankings, fromX, kindAt, questionAt, type GameState } from "./engine";
import { gutX } from "./bot";
import { playOut, type Override } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/닻내리기/닻내리기.md §10
 * (the full table came from a scratch run of the same playOut, 30–80 games per cell).
 */

function pullAverage(games: GameState[]): number {
  let sum = 0,
    n = 0;
  for (const g of games)
    for (const h of g.history)
      for (const r of h.rows)
        if (r.pull !== null) {
          sum += Math.max(0, Math.min(1, r.pull));
          n++;
        }
  return sum / n;
}

/** Believe every anchor: copy it with 🎯 and guess 🙂. */
const trust: Override = (s, seat) => {
  if (s.phase !== "estimate" || kindAt(s) === "roulette" || s.anchors[s.round] === seat || s.submitted[seat]) return null;
  return { type: "ESTIMATE", seat, stage: s.stage, est: { value: s.anchor!.value, width: 0, guess: "honest" } };
};
/** Ignore every anchor: own gut (Lv.8 knowledge) with 📐. */
const ignore: Override = (s, seat) => {
  if (s.phase !== "estimate" || s.anchors[s.round] === seat || s.submitted[seat]) return null;
  const q = questionAt(s)!;
  const v = Math.min(q.max, Math.max(q.min, fromX(q, gutX(q, s.questions[s.round], seat, s.round, 8))));
  return { type: "ESTIMATE", seat, stage: s.stage, est: { value: v, width: 1, guess: kindAt(s) === "roulette" ? null : "up" } };
};

function winShare(override: Override, games: number): number {
  let wins = 0;
  for (let g = 0; g < games; g++) {
    const seat = g % 5;
    const st = playOut([8, 8, 8, 8, 8], 7000 + g, { [seat]: override }).state;
    if (computeRankings(st).find((r) => r.seat === seat)!.rank === 1) wins++;
  }
  return wins / games;
}

describe("닻 내리기 self-play balance", () => {
  it("low-level bots are anchored much more than Bayesian ones", () => {
    const low = pullAverage(Array.from({ length: 20 }, (_, g) => playOut([1, 1, 1, 1, 1], 100 + g).state));
    const high = pullAverage(Array.from({ length: 20 }, (_, g) => playOut([10, 10, 10, 10, 10], 100 + g).state));
    expect(low).toBeGreaterThan(high + 0.05);
  }, 120_000);

  it("neither blind trust nor ignoring the anchor beats a Lv.8 table (fair share 20%)", () => {
    expect(winShare(trust, 60)).toBeLessThan(0.3);
    expect(winShare(ignore, 60)).toBeLessThan(0.3);
  }, 120_000);

  it("Lv.10 beats a table of Lv.1 bots most of the time", () => {
    let wins = 0;
    const G = 40;
    for (let g = 0; g < G; g++) {
      const seat = g % 5;
      const lv = [1, 1, 1, 1, 1];
      lv[seat] = 10;
      if (computeRankings(playOut(lv, 9000 + g).state).find((r) => r.seat === seat)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThan(0.6);
  }, 120_000);
});
