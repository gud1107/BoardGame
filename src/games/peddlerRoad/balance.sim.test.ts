import { describe, expect, it } from "vitest";
import { computeRankings, scores } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/보부상장돌림/보부상장돌림.md §7
 * (the full tables came from a scratch run of the same playOut).
 */
describe("보부상 장돌림 self-play balance", () => {
  it("Lv.8 mirror (3p): games end by the target in a sane number of rounds, no seat is shut out", () => {
    const wins = [0, 0, 0];
    let rounds = 0;
    const G = 24;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([8, 8, 8], 6000 + g);
      expect(state.phase).toBe("gameOver");
      expect(state.lastRound).toBe(true);
      rounds += state.round;
      for (const r of computeRankings(state)) if (r.rank === 1) wins[(r.seat - state.firstSeat + 3) % 3]++;
      expect(Math.max(...scores(state))).toBeGreaterThanOrEqual(30);
    }
    expect(rounds / G).toBeGreaterThan(9);
    expect(rounds / G).toBeLessThan(20);
    for (const w of wins) expect(w / G).toBeGreaterThan(0.12);
  }, 180_000);

  it("Lv.8 beats Lv.2 in most 2-player games", () => {
    let wins = 0;
    const G = 20;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [2, 8] : [8, 2], 8000 + g);
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.65);
  }, 180_000);
});
