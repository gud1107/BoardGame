import { describe, expect, it } from "vitest";
import { computeRankings } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for boardGameRule/마음주파수/마음주파수.md §13 (the full
 * tables came from a scratch run of the same playOut).
 */
function avgScore(levels: number[], seat: number, G = 40, seed = 5000): number {
  let sum = 0;
  for (let g = 0; g < G; g++) sum += playOut(levels, seed + g, { laps: 2 }).state.scores[seat];
  return sum / G;
}

describe("마음 주파수 self-play balance", () => {
  it("a sharper bot outscores a weak one at the same table", () => {
    const strong = avgScore([10, 1, 5, 5], 0);
    const weak = avgScore([10, 1, 5, 5], 1);
    expect(strong).toBeGreaterThan(weak * 1.25);
  }, 120_000);

  it("the first DJ seat has no big edge among equal bots", () => {
    const wins = [0, 0, 0, 0];
    const G = 120;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([7, 7, 7, 7], 7000 + g, { laps: 2 });
      const first = state.firstDj;
      for (const r of computeRankings(state)) if (r.rank === 1) wins[(r.seat - first + 4) % 4]++;
    }
    for (const w of wins) expect(w / G).toBeLessThan(0.45);
  }, 120_000);
});
