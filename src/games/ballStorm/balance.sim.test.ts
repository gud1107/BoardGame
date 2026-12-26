import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { TOOL_KINDS, type GameOptions, type ToolKind } from "./data";
import { createHost, createMatch, step, type MatchState } from "./sim";

/**
 * 셀프플레이 밸런스 (룰북 §11). 기본 실행은 짧은 확인만 하고,
 * `BALL_STORM_SIM=파일 npx vitest run src/games/ballStorm/balance.sim.test.ts`로 표를 파일에 찍는다.
 */

function play(levels: number[], seed: number, options: Partial<GameOptions> = {}, tweak?: (s: MatchState) => void): MatchState {
  const s = createMatch(seed, levels.map((level) => ({ bot: true, level })), options);
  tweak?.(s);
  const rt = createHost(s, botThink);
  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 60 * 60 * 30) step(rt);
  return s;
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const OUT = process.env.BALL_STORM_SIM;

describe("공벼락 셀프플레이", () => {
  it("혼자 기록 도전: 높은 레벨이 더 오래 버티고, 결국은 끝난다", () => {
    const run = (lv: number) => median(Array.from({ length: 7 }, (_, g) => play([lv], 500 + lv * 31 + g).players[0].stats.bestSurviveMs / 1000));
    const lo = run(1);
    const hi = run(10);
    expect(lo).toBeGreaterThan(4);
    expect(hi).toBeGreaterThan(lo * 1.6);
    expect(hi).toBeLessThan(400);
  }, 120_000);

  it("파티: Lv.9가 Lv.2를 대부분 이기고 판이 끝난다", () => {
    let wins = 0;
    for (let g = 0; g < 6; g++) {
      const flip = g % 2 === 1;
      const s = play(flip ? [2, 9] : [9, 2], 900 + g, { rounds: 3 });
      expect(s.phase).toBe("gameOver");
      if (s.ranks![flip ? 1 : 0] === 1) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  }, 120_000);

  it.runIf(OUT)(
    "표 찍기",
    () => {
      const rows: string[] = [];
      const all = !process.env.BALL_STORM_TOOLS;
      if (all) for (const lv of [1, 3, 5, 7, 10]) {
        const a = Array.from({ length: 15 }, (_, g) => play([lv], 7000 + lv * 31 + g).players[0].stats.bestSurviveMs / 1000);
        rows.push(`solo Lv.${lv}: median ${median(a).toFixed(1)}s max ${Math.max(...a).toFixed(0)}`);
      }
      if (all) for (const n of [2, 4, 6, 8]) {
        for (const lv of [3, 6, 9]) {
          const len: number[] = [];
          const match: number[] = [];
          const firstOut: number[] = [];
          let kos = 0;
          let shotHits = 0;
          let hits = 0;
          let draws = 0;
          let leadKeeps = 0;
          const G = 10;
          for (let g = 0; g < G; g++) {
            const s = play(Array.from({ length: n }, () => lv), 1300 + n * 17 + lv * 101 + g, {});
            for (const h of s.history) {
              len.push(h.ms / 1000);
              if (h.draw) draws++;
            }
            match.push(s.t / 60000);
            for (const p of s.players) {
              kos += p.stats.kos;
              shotHits += p.stats.shotHits;
              hits += p.stats.hits;
            }
            const r1 = s.history[0].winner;
            if (r1 >= 0 && s.ranks![r1] === 1) leadKeeps++;
            firstOut.push(0);
          }
          rows.push(`${n}p Lv.${lv}: round median ${median(len).toFixed(0)}s (${Math.min(...len).toFixed(0)}~${Math.max(...len).toFixed(0)})  match ${median(match).toFixed(1)}min  KO by tool ${((kos / hits) * 100).toFixed(0)}% cannon ${((shotHits / hits) * 100).toFixed(0)}%  draws ${draws}/${len.length}  R1 winner wins match ${leadKeeps}/${G}`);
        }
      }
      // 도구 비교: 한 명만 그 도구(Lv.2), 나머지 셋은 방망이 Lv.2, 상점 없음
      for (const lv of [5, 8])
        for (const tool of TOOL_KINDS) {
          let pts = 0;
          let sum = 0;
          let firsts = 0;
          const G = 40;
          for (let g = 0; g < G; g++) {
            const seat = g % 4;
            const s = play([lv, lv, lv, lv], 4000 + g, { shop: false }, (st) => {
              for (const p of st.players) {
                const k: ToolKind = p.seat === seat ? tool : "bat";
                p.tool = k;
                p.owned = { bat: 0, shield: 0, frost: 0, blink: 0, wave: 0, [k]: 2 };
              }
            });
            pts += s.players[seat].score;
            sum += s.players.reduce((a, p) => a + p.score, 0);
            if (s.ranks![seat] === 1) firsts++;
          }
          rows.push(`tool ${tool} Lv.2 @bot${lv}: point share ${((pts / sum) * 100).toFixed(1)}% (even 25%)  1st ${firsts}/${G}`);
        }
      // 업그레이드 가치: 한 명만 속도 3 / 구르기 3
      for (const up of ["speed", "roll"] as const) {
        let firsts = 0;
        const G = 40;
        for (let g = 0; g < G; g++) {
          const seat = g % 4;
          const s = play([6, 6, 6, 6], 6000 + g, { shop: false }, (st) => {
            st.players[seat].up[up] = 3;
          });
          if (s.ranks![seat] === 1) firsts++;
        }
        rows.push(`upgrade ${up} Lv.3: 1st ${firsts}/${G}`);
      }
      const seats = [0, 0, 0, 0];
      for (let g = 0; g < 40; g++) play([6, 6, 6, 6], 8000 + g, { rounds: 3 }).ranks!.forEach((r, i) => (seats[i] += r === 1 ? 1 : 0));
      rows.push(`seat firsts 4p: ${seats.join("/")}`);
      writeFileSync(OUT!, rows.join("\n"));
    },
    900_000,
  );
});
