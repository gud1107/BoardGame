import { describe, expect, it } from "vitest";
import { playOut } from "./selfPlay";

/**
 * 셀프 플레이 가드 — boardGameRule/횃불원정대/횃불원정대.md §8 튜닝표의 축소판.
 * 강한 봇(Lv.10)은 자주 이기되 늘 이기진 않고, 약한 봇(Lv.3)은 대부분 진다.
 */
function winRate(n: number, level: number, games: number, base: number): number {
  let wins = 0;
  for (let g = 0; g < games; g++) if (playOut(Array(n).fill(level), base + g).state.outcome?.won) wins++;
  return wins / games;
}

describe("횃불 원정대 self-play balance", () => {
  it("Lv.10 원정대: 인원과 관계없이 이길 수 있지만 쉽지는 않다", () => {
    for (const n of [1, 2, 4]) {
      const r = winRate(n, 10, 16, 7000 + n * 100);
      expect(r, `${n}p`).toBeGreaterThan(0.2);
      expect(r, `${n}p`).toBeLessThan(0.97);
    }
  }, 240_000);

  it("Lv.3 원정대는 Lv.10보다 확실히 덜 이긴다", () => {
    const weak = winRate(2, 3, 16, 9100);
    const strong = winRate(2, 10, 16, 9100);
    expect(weak).toBeLessThan(strong);
  }, 240_000);
});
