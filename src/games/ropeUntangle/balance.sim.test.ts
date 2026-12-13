import { describe, expect, it } from "vitest";
import { computeRankings } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/엉킨줄풀기/엉킨줄풀기.md §8
 * (the full tables came from a scratch run of the same playOut).
 */
describe("엉킨 줄 풀기 self-play balance", () => {
  it("Lv.8 beats Lv.2 in most 2-player games", () => {
    let wins = 0;
    const G = 12;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [2, 8] : [8, 2], 8000 + g, { rounds: 3 });
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.8);
  }, 120_000);

  it("Lv.5 solves most rounds within the default 90 s", () => {
    let solved = 0;
    let rounds = 0;
    for (let g = 0; g < 8; g++) {
      const { state } = playOut([5], 6000 + g);
      for (const h of state.history) {
        rounds++;
        if (h.rows[0].solved) solved++;
      }
    }
    expect(solved / rounds).toBeGreaterThan(0.7);
  }, 120_000);
});
