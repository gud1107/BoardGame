import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import type { GameMode } from "./data";
import { createHost, createMatch, step } from "./sim";

/**
 * 셀프플레이 밸런스 (룰북 §13). 봇끼리 여러 판을 돌려 설계 목표를 확인한다.
 *
 * 목표: ① 서바이벌 8인이 5라운드 안팎·2분 안팎 ② 무효(전원 실패) 라운드 10% 이하
 * ③ 레벨이 높을수록 확실히 살아남음 ④ 자리 번호 편차 없음 ⑤ 어떤 모드든 반드시 끝남.
 *
 * 2026-12-24 측정 (Lv.5 거울전, 인원별 8판, 돌발 켜짐):
 *   서바이벌 4/6/8/10/12인 — 3.0/4.1/5.1/5.9/6.4라운드 · 58/78/97/117/121초 · 무효 0/6/0/4/2%
 *   목숨 3개 4/6/8/10/12인 — 8.4/12.5/13.1/12.1/14.3라운드 · 151~280초
 *   점수전 — 8라운드 · 149~171초
 *   레벨 (8인, 절반씩 20판): Lv.10 vs Lv.1 20:0 · Lv.7 vs Lv.3 18:2 · Lv.5 vs Lv.3 15:5
 * 처음엔 넘친 보트에서 양보한 봇이 같은 보트로 다시 들어가 무효가 잦았고(최대 30%), 생존 목표가 낮아
 * 라운드당 탈락이 45%를 넘었다 → 넘친 보트 앞에서 기다리기 + 탈락 목표 20% 가중 선택으로 고쳤다.
 */

function play(levels: number[], seed: number, mode: GameMode = "survival") {
  const s = createMatch(seed, levels.map((level) => ({ bot: true, level })), { mode, incidents: true });
  const rt = createHost(s, botThink);
  let guard = 0;
  let judges = 0;
  let voids = 0;
  while (s.phase !== "gameOver" && guard++ < 60 * 900) {
    step(rt);
    for (const e of s.events) {
      if (e.at !== s.t || e.k !== "judge") continue;
      judges++;
      if (e.void) voids++;
    }
  }
  return { s, judges, voids };
}

function avg(xs: number[]) {
  return xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
}

describe("딱 맞춰 타! 셀프플레이", () => {
  it("서바이벌 8인: 라운드 수·길이·무효 비율", () => {
    const runs = Array.from({ length: 6 }, (_, g) => play(Array(8).fill(5), 300 + g * 17));
    const rounds = avg(runs.map((r) => r.s.round));
    const secs = avg(runs.map((r) => r.s.t / 1000));
    const voidRate = runs.reduce((a, r) => a + r.voids, 0) / runs.reduce((a, r) => a + r.judges, 0);
    expect(rounds).toBeGreaterThanOrEqual(3.5);
    expect(rounds).toBeLessThanOrEqual(8);
    expect(secs).toBeGreaterThan(60);
    expect(secs).toBeLessThan(180);
    expect(voidRate).toBeLessThanOrEqual(0.12);
    for (const r of runs) expect(r.s.ranks!.filter((x) => x === 1).length).toBe(1);
  }, 120_000);

  it("어떤 모드·인원이든 끝난다", () => {
    for (const mode of ["survival", "lives", "score"] as GameMode[]) {
      for (const n of [3, 12]) {
        const { s } = play(Array(n).fill(4), 7000 + n, mode);
        expect(s.phase).toBe("gameOver");
        expect(s.ranks).not.toBeNull();
        expect(s.ranks!.includes(1)).toBe(true);
      }
    }
  }, 120_000);

  it("레벨이 높을수록 오래 살아남는다 (Lv.9 vs Lv.2)", () => {
    let hiWins = 0;
    const G = 10;
    for (let g = 0; g < G; g++) {
      const lv = Array.from({ length: 8 }, (_, i) => ((i + g) % 2 === 0 ? 9 : 2));
      const { s } = play(lv, 900 + g);
      if (lv[s.ranks!.indexOf(1)] === 9) hiWins++;
    }
    expect(hiWins).toBeGreaterThanOrEqual(7);
  }, 120_000);
});
