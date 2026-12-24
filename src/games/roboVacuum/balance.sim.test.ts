import { describe, expect, it } from "vitest";
import { computeRankings } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/로봇청소기대소동/로봇청소기대소동.md §9
 * (the full tables came from a scratch run of the same playOut).
 */
describe("로봇청소기 대소동 self-play balance", () => {
  it("Lv.7 mirror (4p): robots bank a fair amount and every seat wins sometimes", () => {
    const wins = [0, 0, 0, 0];
    let banked = 0;
    const G = 12;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([7, 7, 7, 7], 3000 + g, { rounds: 7, map: (["living", "kitchen", "kids"] as const)[g % 3] });
      banked += state.board.robots.reduce((a, r) => a + r.banked, 0);
      for (const r of computeRankings(state)) if (r.rank === 1) wins[r.seat]++;
    }
    expect(banked / G / 4).toBeGreaterThan(9);
    for (const w of wins) expect(w / G).toBeGreaterThan(0.05);
  }, 180_000);

  it("Lv.8 beats Lv.2 in most 2-player games", () => {
    let wins = 0;
    const G = 10;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [2, 8] : [8, 2], 7000 + g, { rounds: 7 });
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.7);
  }, 180_000);
});
