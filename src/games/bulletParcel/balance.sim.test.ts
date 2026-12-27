import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { createHost, createMatch, step, type MatchState } from "./sim";

/**
 * 셀프플레이 밸런스 (룰북 §12). 봇끼리 돌려 ① 레벨이 높을수록 확실히 잘 이기는지
 * ② 판이 적당한 길이로 반드시 끝나는지 ③ 혼자 버티기가 레벨에 따라 길어지는지 본다.
 */

function play(levels: number[], seed: number, opts = {}): MatchState {
  const s = createMatch(seed, levels.map((level) => ({ bot: true, level })), opts);
  const rt = createHost(s, botThink);
  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 60 * 60 * 5) step(rt);
  return s;
}

describe("탄막 택배 셀프플레이", () => {
  it("1:1에서 Lv.10이 Lv.2를 대부분 이긴다", () => {
    let hi = 0;
    const games = 8;
    for (let g = 0; g < games; g++) {
      const s = play(g % 2 ? [10, 2] : [2, 10], 300 + g * 17);
      const hiSeat = g % 2 ? 0 : 1;
      if (s.winner === hiSeat) hi++;
    }
    expect(hi).toBeGreaterThanOrEqual(6);
  }, 120000);

  it("4인전은 반드시 끝나고 너무 짧거나 길지 않다", () => {
    for (let g = 0; g < 3; g++) {
      const s = play([5, 5, 5, 5], 900 + g * 31);
      expect(s.phase).toBe("gameOver");
      const sec = (s.t - s.playStart) / 1000;
      expect(sec).toBeGreaterThan(25);
      expect(sec).toBeLessThanOrEqual(241);
      expect(new Set(s.ranks).has(1)).toBe(true);
    }
  }, 120000);

  it("봇도 피하기만 하지 않고 배송으로 ⭐를 번다", () => {
    for (const lv of [3, 5, 9]) {
      const s = play([lv, lv, lv, lv], 77 + lv);
      const jobs = s.players.reduce((a, p) => a + p.stats.delivered, 0);
      const min = s.players.reduce((a, p) => a + p.stats.survivedMs, 0) / 60000;
      expect(jobs / min).toBeGreaterThan(5);
    }
  }, 120000);

  it("혼자 버티기: 고레벨이 더 오래 버틴다", () => {
    let hi = 0;
    let lo = 0;
    for (let g = 0; g < 4; g++) {
      hi += play([10], 50 + g).t;
      lo += play([1], 50 + g).t;
    }
    expect(hi).toBeGreaterThan(lo);
  }, 120000);
});
