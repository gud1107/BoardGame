import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { FIGHTERS } from "./data";
import { autoplay } from "./play";
import type { Rules } from "./sim";

/**
 * 봇끼리 돌려 보는 밸런스 (룰북 §9). N을 키우면 표를 자세히 본다:
 *   HANPAN_N=60 HANPAN_OUT=out.txt npx vitest run src/games/hanpanFight/balance.sim.test.ts
 */
const N = Number(process.env.HANPAN_N ?? 6);
const OUT = process.env.HANPAN_OUT;

const rules = (a: number, b: number, la: number, lb: number, seed: number): Rules => ({ chars: [a, b], need: 2, sec: 60, hp: [1000, 1000], gauge: [0, 0], ai: [la, lb], seed });

describe("한판 붙자! 봇 대전", () => {
  it(
    "선수 사이의 승률이 한쪽으로 크게 기울지 않는다",
    () => {
      const F = FIGHTERS.length;
      const win = Array.from({ length: F }, () => new Array<number>(F).fill(0));
      const played = Array.from({ length: F }, () => new Array<number>(F).fill(0));
      let frames = 0, rounds = 0, games = 0, times = 0, left = 0;
      const use = new Map<string, number>();
      const dealt = new Map<string, number>();
      let combo = 0, burst = 0, sup = 0, throws = 0, tech = 0, just = 0, counter = 0;
      for (let a = 0; a < F; a++)
        for (let b = 0; b < F; b++) {
          if (a === b) continue;
          for (let n = 0; n < N; n++) {
            const g = autoplay(rules(a, b, 8, 8, 7919 * (a * F + b + 1) + n * 104729));
            expect(g.winner).toBeGreaterThanOrEqual(0);
            games++;
            frames += g.sim.frame;
            rounds += g.sim.round;
            times += g.events.filter((e) => e.k === "time").length;
            const [w, l] = g.winner === 0 ? [a, b] : [b, a];
            if (g.winner === 0) left++;
            win[w][l]++;
            played[a][b]++;
            played[b][a]++;
            combo = Math.max(combo, g.sim.f[0].sC, g.sim.f[1].sC);
            for (const f of g.sim.f) {
              burst += f.sB;
              sup += f.sS;
              throws += f.sT;
              tech += f.sK;
              just += f.sJ;
              counter += f.sN;
            }
            for (const e of g.events) {
              const ch = [a, b][e.s];
              if (e.k === "swing") use.set(`${FIGHTERS[ch].id}:${e.a}`, (use.get(`${FIGHTERS[ch].id}:${e.a}`) ?? 0) + 1);
              if (e.k === "hit" || e.k === "slam") dealt.set(FIGHTERS[ch].id, (dealt.get(FIGHTERS[ch].id) ?? 0) + e.a);
            }
          }
        }
      const rate = win.map((row, i) => row.reduce((x, y) => x + y, 0) / played[i].reduce((x, y) => x + y, 0));
      if (OUT) {
        const lines = [
          `games ${games}  avg match ${(frames / games / 60).toFixed(1)}s  rounds ${(rounds / games).toFixed(2)}  time-ups/round ${(times / rounds).toFixed(2)}  left wins ${((left / games) * 100).toFixed(1)}%  max combo ${combo}`,
          `per match: burst ${(burst / games).toFixed(2)} super ${(sup / games).toFixed(2)} throw ${(throws / games).toFixed(2)} tech ${(tech / games).toFixed(2)} just ${(just / games).toFixed(2)} counter ${(counter / games).toFixed(2)}`,
          "",
          `${"".padEnd(10)}${FIGHTERS.map((f) => f.id.slice(0, 7).padStart(9)).join("")}   total`,
          ...FIGHTERS.map((f, i) => `${f.id.padEnd(10)}${FIGHTERS.map((_, j) => (i === j ? "-" : `${Math.round((win[i][j] / Math.max(1, played[i][j])) * 100)}%`).padStart(9)).join("")}   ${(rate[i] * 100).toFixed(1)}%`),
          "",
          ...FIGHTERS.map((f) => {
            const all = [...use].filter(([k]) => k.startsWith(`${f.id}:`)).map(([k, v]) => [Number(k.split(":")[1]), v] as const).sort((x, y) => x[0] - y[0]);
            const sum = all.reduce((x, [, v]) => x + v, 0);
            return `${f.id.padEnd(10)}dealt/match ${Math.round((dealt.get(f.id) ?? 0) / (N * (F - 1) * 2))}  ${all.map(([i, v]) => `${["L1", "L2", "L3", "H", "FH", "CL", "CH", "JL", "JH", "S", "FS", "DS", "SUP", "THR"][i]} ${Math.round((v / sum) * 100)}`).join(" · ")}`;
          }),
        ];
        fs.writeFileSync(OUT, lines.join("\n"));
      }
      for (const v of rate) {
        expect(v).toBeGreaterThan(0.25);
        expect(v).toBeLessThan(0.75);
      }
    },
    300_000,
  );

  it(
    "단계가 높은 봇이 낮은 봇을 이긴다",
    () => {
      let w = 0;
      const M = 24;
      const table: string[] = [];
      for (let n = 0; n < M; n++) w += autoplay(rules(n % 6, (n * 5 + 1) % 6, 9, 3, 31 * n + 5)).winner === 0 ? 1 : 0;
      expect(w / M).toBeGreaterThan(0.85);
      if (OUT) {
        for (let lv = 2; lv <= 10; lv++) {
          let v = 0;
          const T = 40;
          for (let n = 0; n < T; n++) v += autoplay(rules(n % 6, (n * 5 + 1) % 6, lv, lv - 1, 977 * n + lv)).winner === 0 ? 1 : 0;
          table.push(`Lv${lv} vs Lv${lv - 1}: ${Math.round((v / T) * 100)}%`);
        }
        fs.appendFileSync(OUT, `\n\n${table.join("  ")}`);
      }
    },
    300_000,
  );
});
