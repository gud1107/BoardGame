import { describe, expect, it } from "vitest";
import { computeRankings } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/공포의엘리베이터/공포의엘리베이터.md §9
 * (the full tables came from a scratch run of the same playOut).
 */
describe("공포의 엘리베이터 self-play balance", () => {
  it("Lv.8 beats Lv.2 in most 2-player games", () => {
    let wins = 0;
    const G = 30;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [2, 8] : [8, 2], 8000 + g);
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.85);
  });

  it("accuracy climbs with level and stays human-like", () => {
    const acc = (lv: number) => {
      let right = 0;
      let all = 0;
      for (let g = 0; g < 30; g++) {
        const { state } = playOut([lv], 6000 + g);
        for (const h of state.history) {
          right += h.rows[0].correct;
          all += h.passengers.length;
        }
      }
      return right / all;
    };
    const [a1, a5, a10] = [acc(1), acc(5), acc(10)];
    expect(a1).toBeGreaterThan(0.55);
    expect(a5).toBeGreaterThan(a1 + 0.05);
    expect(a10).toBeGreaterThan(a5 + 0.08);
    expect(a10).toBeLessThan(0.96);
  });
});
