import { describe, expect, it } from "vitest";
import { computeRankings, scoreOf } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/골목지도그리기/골목지도그리기.md §7
 * (the full tables came from a scratch run of the same playOut).
 */
describe("골목 지도 그리기 self-play balance", () => {
  it("Lv.8 mirror (4p): maps link most landmarks, keep dead ends low, seats are even", () => {
    let total = 0,
      dead = 0;
    const wins = [0, 0, 0, 0];
    const G = 16;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([8, 8, 8, 8], 4000 + g, { rounds: 9 });
      for (let s = 0; s < 4; s++) {
        const sc = scoreOf(state, s);
        total += sc.total;
        dead += sc.dead;
      }
      for (const r of computeRankings(state)) if (r.rank === 1) wins[r.seat]++;
    }
    expect(total / G / 4).toBeGreaterThan(18);
    expect(dead / G / 4).toBeLessThan(6);
    for (const w of wins) expect(w / G).toBeGreaterThan(0.05);
  }, 180_000);

  it("Lv.8 beats Lv.2 in most 2-player games", () => {
    let wins = 0;
    const G = 16;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [2, 8] : [8, 2], 8000 + g, { rounds: 9 });
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.7);
  }, 180_000);
});
