import { describe, expect, it } from "vitest";
import { computeRankings, type EngineAction } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/반딧불정원/반딧불정원.md §6
 * (the full tables came from scratch runs of the same playOut).
 */
describe("반딧불 정원 self-play balance", () => {
  it("Lv.8 mirror (4p): all three card uses get played, no seat dominates, scores land in range", () => {
    const G = 120;
    const wins = [0, 0, 0, 0];
    const acts = { PLANT: 0, STROLL: 0, COMPOST: 0 };
    let total = 0;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([8, 8, 8, 8], 4000 + g, undefined, (_s, m: EngineAction) => {
        if (m.type in acts) acts[m.type as keyof typeof acts]++;
      });
      const first = (((state.roundStart - (state.options.rounds - 1)) % 4) + 4) % 4;
      for (const r of computeRankings(state)) if (r.rank === 1) wins[(r.seat - first + 4) % 4]++;
      total += state.outcome!.scores.reduce((a, s) => a + s.total, 0);
    }
    const per = G * 4;
    expect(acts.PLANT / per).toBeGreaterThan(4);
    expect(acts.STROLL / per).toBeGreaterThan(1.5);
    expect(acts.COMPOST / per).toBeGreaterThan(0.8);
    for (const w of wins) expect(w / G).toBeGreaterThan(0.14);
    expect(total / per).toBeGreaterThan(28);
    expect(total / per).toBeLessThan(60);
  }, 120_000);

  it("Lv.10 beats Lv.1 in most 2-player games", () => {
    let wins = 0;
    const G = 80;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [1, 10] : [10, 1], 8000 + g);
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.8);
  }, 120_000);
});
