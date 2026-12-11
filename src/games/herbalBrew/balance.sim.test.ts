import { describe, expect, it } from "vitest";
import { computeRankings } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/탕약달이기/탕약달이기.md §7
 * (the full tables came from a scratch run of the same playOut).
 */
describe("탕약 달이기 self-play balance", () => {
  it("Lv.8 mirror (4p): pots often but not always boil over, everyone shops, seats are even", () => {
    let days = 0,
      overs = 0,
      bought = 0;
    const wins = [0, 0, 0, 0];
    const G = 120;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([8, 8, 8, 8], 4000 + g);
      for (const h of state.history)
        for (const x of h.seats) {
          days++;
          if (x.over) overs++;
        }
      bought += state.boughtLog.flat().reduce((a, items) => a + items.length, 0);
      for (const r of computeRankings(state)) if (r.rank === 1) wins[r.seat]++;
    }
    expect(overs / days).toBeGreaterThan(0.15);
    expect(overs / days).toBeLessThan(0.5);
    expect(bought / G / 4).toBeGreaterThan(5);
    for (const w of wins) expect(w / G).toBeGreaterThan(0.15);
  }, 120_000);

  it("Lv.10 beats Lv.1 in most 2-player games", () => {
    let wins = 0;
    const G = 80;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [1, 10] : [10, 1], 8000 + g);
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.65);
  }, 120_000);
});
