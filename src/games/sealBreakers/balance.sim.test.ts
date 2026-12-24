import { describe, expect, it } from "vitest";
import { playOut } from "./selfPlay";
import type { Difficulty } from "./engine";

/**
 * Light self-play guard for the crack limits in boardGameRule/봉인해제단/봉인해제단.md §7
 * (the full tables came from a scratch run of the same playOut, 100 games per cell).
 */
function winRate(n: number, level: number, difficulty: Difficulty, G = 24, seed = 9000): number {
  let wins = 0;
  for (let g = 0; g < G; g++) if (playOut(Array(n).fill(level), seed + g, { difficulty }).state.outcome?.won) wins++;
  return wins / G;
}

describe("봉인 해제단 self-play balance", () => {
  it("an Lv.8 team clears 견습 almost always, 정식 usually and 대마법사 about half the time", () => {
    for (const n of [2, 4]) {
      expect(winRate(n, 8, "easy")).toBeGreaterThanOrEqual(0.85);
      const normal = winRate(n, 8, "normal");
      expect(normal).toBeGreaterThanOrEqual(0.6);
      expect(normal).toBeLessThanOrEqual(0.98);
      const hard = winRate(n, 8, "hard");
      expect(hard).toBeGreaterThanOrEqual(0.2);
      expect(hard).toBeLessThanOrEqual(0.8);
    }
  }, 180_000);

  it("stronger bots win more often than weak ones", () => {
    expect(winRate(3, 8, "normal")).toBeGreaterThan(winRate(3, 4, "normal") + 0.3);
  }, 180_000);
});
