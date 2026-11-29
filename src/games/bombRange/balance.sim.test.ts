import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import type { Difficulty } from "./data";
import { createHost, createMatch, step, type MatchState } from "./sim";

/**
 * 셀프플레이 밸런스 (룰북 §13). 봇끼리 돌려 ① 레벨이 높을수록 확실히 잘 깨는지 ② 인원이 달라도
 * 성공률이 비슷한지(인원 보정) ③ 판이 적당한 길이로 반드시 끝나는지 본다.
 * `SIM_OUT=<파일>`이면 표를 파일로 남긴다 (vitest가 console.log를 삼킨다).
 */

export function play(levels: number[], seed: number, stages: 1 | 3, difficulty: Difficulty = "normal"): MatchState {
  const s = createMatch(seed, levels.map((level) => ({ bot: true, level })), { stages, difficulty });
  const rt = createHost(s, botThink);
  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 60 * 60 * 20) step(rt);
  return s;
}

function rate(levels: number[], games: number, stages: 1 | 3, difficulty: Difficulty = "normal", base = 100) {
  let clears = 0;
  let ms = 0;
  let stagesDone = 0;
  let acc = 0;
  for (let g = 0; g < games; g++) {
    const s = play(levels, base + g * 31, stages, difficulty);
    if (s.result === "clear") clears++;
    ms += s.t;
    stagesDone += s.history.length;
    const shots = s.players.reduce((a, p) => a + p.stats.shots, 0);
    const hits = s.players.reduce((a, p) => a + p.stats.hits, 0);
    acc += shots ? hits / shots : 0;
  }
  return { clears, games, min: ms / games / 60000, stages: stagesDone / games, acc: acc / games };
}

describe("시한폭탄 사격장 셀프플레이", () => {
  it("표 (SIM_OUT 있을 때만)", () => {
    const out = process.env.SIM_OUT;
    if (!out) return;
    const rows: string[] = [];
    for (const diff of ["easy", "normal", "hard"] as Difficulty[])
      for (const n of [1, 2, 4])
        for (const lv of [1, 3, 6, 10]) {
          const r = rate(Array(n).fill(lv), 8, 3, diff);
          rows.push(`${diff}\t${n}p\tLv${lv}\tclear ${r.clears}/${r.games}\tstages ${r.stages.toFixed(2)}\t${r.min.toFixed(1)}min\tacc ${(r.acc * 100).toFixed(0)}%`);
        }
    writeFileSync(out, rows.join("\n"));
  }, 600000);

  it("4인: Lv.10이 Lv.1보다 확실히 잘 깬다", () => {
    const hi = rate([10, 10, 10, 10], 4, 3);
    const lo = rate([1, 1, 1, 1], 4, 3);
    expect(hi.clears).toBeGreaterThanOrEqual(3);
    expect(lo.stages).toBeLessThan(hi.stages);
  }, 120000);

  it("혼자 Lv.6은 첫 스테이지를 대부분 깬다", () => {
    expect(rate([6], 8, 1).clears).toBeGreaterThanOrEqual(5);
  }, 120000);

  it("판이 적당한 길이로 반드시 끝난다", () => {
    const s = play([6, 6], 777, 3);
    expect(s.phase).toBe("gameOver");
    expect(s.t / 60000).toBeLessThan(9);
    for (const h of s.history) expect(h.ms / 1000).toBeGreaterThan(45);
  }, 120000);
});
