import { describe, expect, it } from "vitest";
import { computeRankings } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/한양성곽잇기/한양성곽잇기.md §7
 * (the full tables came from a scratch run of the same playOut).
 */
describe("한양 성곽 잇기 self-play balance", () => {
  it("Lv.8 mirror (4p): every tile gets laid, scores land in range, no seat is shut out", () => {
    let total = 0;
    const wins = [0, 0, 0, 0];
    const G = 16;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([8, 8, 8, 8], 4000 + g);
      expect(state.phase).toBe("gameOver");
      total += state.scores.reduce((a, b) => a + b, 0);
      for (const r of computeRankings(state)) if (r.rank === 1) wins[(r.seat - state.firstSeat + 4) % 4]++;
    }
    expect(total / G / 4).toBeGreaterThan(40);
    expect(total / G / 4).toBeLessThan(110);
    for (const w of wins) expect(w / G).toBeGreaterThan(0.05);
  }, 180_000);

  it("Lv.8 beats Lv.2 in most 2-player games", () => {
    let wins = 0;
    const G = 16;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [2, 8] : [8, 2], 8000 + g);
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.65);
  }, 180_000);
});
