import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { createHost, createMatch, step, type MatchState } from "./sim";

/**
 * 셀프플레이 밸런스 (룰북 §12). 봇끼리 돌려
 * ① 레벨이 높을수록 오래 버티는지 ② 혼자 기록 도전이 적당히 길고(너무 짧지도 끝없지도 않게)
 * ③ 파티 라운드 길이가 적당한지 ④ 자리(시작 위치) 편차가 없는지 ⑤ 판이 반드시 끝나는지 본다.
 * 수치를 바꾸면 이 테스트로 다시 확인한다. 측정값은 PIN_PANIC_REPORT 환경변수가 있으면 파일로 남긴다.
 */

function soloRun(level: number, seed: number): number {
  const s = createMatch(seed, [{ bot: true, level }], {});
  const rt = createHost(s, botThink);
  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 60 * 60 * 15) step(rt);
  return s.players[0].stats.bestSurviveMs / 1000;
}

function party(levels: number[], seed: number, rounds: 1 | 3 | 5 = 3): MatchState {
  const s = createMatch(seed, levels.map((level) => ({ bot: true, level })), { rounds });
  const rt = createHost(s, botThink);
  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 60 * 60 * 30) step(rt);
  return s;
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const report: string[] = [];

describe("핀의 반격 셀프플레이", () => {
  it("혼자 기록 도전: 높은 레벨이 더 오래 버티고, 기록이 적당한 길이", () => {
    const by: Record<number, number[]> = {};
    for (const lv of [1, 3, 5, 7, 10]) {
      by[lv] = Array.from({ length: 6 }, (_, g) => soloRun(lv, 500 + lv * 31 + g));
      report.push(`solo Lv.${lv}: median ${median(by[lv]).toFixed(1)}s  [${by[lv].map((v) => v.toFixed(0)).join(", ")}]`);
    }
    expect(median(by[10])).toBeGreaterThan(median(by[1]) * 1.6);
    expect(median(by[7])).toBeGreaterThan(median(by[3]));
    // Lv.1도 몇 초는 버티고, Lv.10도 결국은 맞는다 (가드 15분 안)
    expect(median(by[1])).toBeGreaterThan(4);
    expect(Math.max(...by[10])).toBeLessThan(900);
  });

  it("파티: Lv.9가 Lv.2를 대부분 이기고, 라운드 길이가 적당하고, 판이 끝난다", () => {
    let wins = 0;
    const games = 8;
    for (let g = 0; g < games; g++) {
      const flip = g % 2 === 1;
      const s = party(flip ? [2, 9] : [9, 2], 900 + g);
      expect(s.phase).toBe("gameOver");
      if (s.ranks![flip ? 1 : 0] === 1 && s.ranks![flip ? 0 : 1] !== 1) wins++;
    }
    report.push(`party Lv.9 vs Lv.2: ${wins}/${games}`);
    expect(wins / games).toBeGreaterThanOrEqual(0.75);

    const lengths: number[] = [];
    for (const n of [2, 4, 6]) {
      for (let g = 0; g < 3; g++) {
        const s = party(Array.from({ length: n }, () => 5), 1300 + n * 17 + g);
        expect(s.phase).toBe("gameOver");
        for (const h of s.history) lengths.push(h.ms / 1000);
      }
    }
    report.push(`party Lv.5 round lengths: median ${median(lengths).toFixed(1)}s  min ${Math.min(...lengths).toFixed(1)} max ${Math.max(...lengths).toFixed(1)}`);
    expect(median(lengths)).toBeGreaterThan(15);
    expect(median(lengths)).toBeLessThan(150);
  });

  it("파티 4인 거울전: 시작 자리 편차가 크지 않다", () => {
    const firsts = [0, 0, 0, 0];
    const games = 12;
    for (let g = 0; g < games; g++) {
      const s = party([5, 5, 5, 5], 2000 + g, 1);
      s.ranks!.forEach((r, seat) => {
        if (r === 1) firsts[seat]++;
      });
    }
    report.push(`party 4p Lv.5 seat firsts: ${firsts.join(" / ")}`);
    expect(Math.max(...firsts)).toBeLessThanOrEqual(8);
    if (process.env.PIN_PANIC_REPORT) writeFileSync(process.env.PIN_PANIC_REPORT, report.join("\n"));
  });
});
