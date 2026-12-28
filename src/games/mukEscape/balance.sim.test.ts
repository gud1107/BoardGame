import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { advance, newBody } from "./body";
import { botChef, botThink } from "./bot";
import { HEATS, RUN_MS, type GameOptions } from "./data";
import { buildScript } from "./pattern";
import { createHost, createMatch, step, type MatchState } from "./sim";

/**
 * 셀프플레이 밸런스 (룰북 §11). 기본 실행은 짧은 확인만 하고,
 * `MUK_SIM=파일 npx vitest run src/games/mukEscape/balance.sim.test.ts`로 표를 파일에 찍는다.
 */
function play(levels: number[], seed: number, options: Partial<GameOptions>): MatchState {
  const s = createMatch(seed, levels.map((level) => ({ bot: true, level })), options);
  const rt = createHost(s, botThink, botChef);
  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 60 * 60 * 30) step(rt);
  return s;
}
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const OUT = process.env.MUK_SIM;

describe("묵사발은 싫어! 셀프플레이", () => {
  it("혼자 완주: 높은 레벨이 더 많이 남기고, 순한맛이 더 쉽다", () => {
    const run = (lv: number, heat: GameOptions["heat"]) => mean(Array.from({ length: 10 }, (_, g) => play([lv], 40 + g, { mode: "solo", heat }).players[0].score));
    expect(run(9, "spicy")).toBeGreaterThan(run(2, "spicy") + 20);
    expect(run(4, "mild")).toBeGreaterThan(run(4, "fire"));
  }, 120_000);

  it("주방장 판: 자리에 상관없이 센 쪽이 이긴다", () => {
    let wins = 0;
    for (let g = 0; g < 8; g++) if (play(g % 2 ? [2, 9] : [9, 2], 70 + g, { mode: "chef", rounds: 1 }).ranks![g % 2 ? 1 : 0] === 1) wins++;
    expect(wins).toBeGreaterThanOrEqual(6);
  }, 120_000);

  it.runIf(OUT)("표 찍기", () => {
    const rows: string[] = [];
    for (const heat of HEATS)
      for (const lv of [1, 3, 5, 7, 10]) {
        const r = Array.from({ length: 60 }, (_, g) => play([lv], 900 + g, { mode: "solo", heat }).players[0]);
        const ok = r.filter((p) => p.stats.arrived);
        const sec = [0, 0, 0, 0, 0, 0];
        for (const p of r) if (!p.stats.arrived) sec[Math.min(5, Math.floor(p.deadAt / 10_000))]++;
        rows.push(`solo ${heat} Lv.${lv}: arrive ${Math.round((ok.length / r.length) * 100)}%  median pct ${median(ok.map((p) => p.pct))?.toFixed(0)}  perfect ${r.filter((p) => p.stats.perfect).length}  close ${mean(r.map((p) => p.stats.close)).toFixed(1)} acorn ${mean(r.map((p) => p.stats.acorns)).toFixed(1)}  died in ${sec.join("/")}`);
      }
    for (const lv of [1, 5, 10]) {
      const r = Array.from({ length: 25 }, (_, g) => play([lv], 1900 + g, { mode: "endless", heat: "spicy" }).players[0].stats.bestSurviveMs / 1000);
      rows.push(`endless Lv.${lv}: median ${median(r).toFixed(0)}s max ${Math.max(...r).toFixed(0)}`);
    }
    for (const heat of HEATS) {
      const s = buildScript(77, heat);
      rows.push(`script ${heat}: cuts ${s.cuts.length} acorns ${s.acorns.length}`);
      let live = 0;
      const pct: number[] = [];
      for (let seed = 0; seed < 60; seed++)
        for (let k = 0; k <= 8; k++) {
          const b = newBody();
          b.x = -2.35 + (k / 8) * 4.7;
          advance(b, 0, RUN_MS, { dir: 0, target: null }, buildScript(seed * 13 + 5, heat).cuts, [], []);
          if (b.alive) {
            live++;
            pct.push(b.pct);
          }
        }
      rows.push(`  standing still survives ${live}/540 (max ${Math.max(0, ...pct).toFixed(0)}%)`);
    }
    for (const n of [2, 3, 4, 6])
      for (const lv of [3, 6, 9]) {
        const chef: number[] = [];
        const muk: number[] = [];
        const kos: number[] = [];
        let min = 0;
        for (let g = 0; g < 16; g++) {
          const s = play(Array.from({ length: n }, () => lv), 5000 + g, { mode: "chef", rounds: 1 });
          min += s.t / 60000 / 16;
          for (const h of s.history) {
            chef.push(h.pts[h.chef]);
            muk.push(...h.pts.filter((_, i) => i !== h.chef));
            kos.push(h.alive.filter((a, i) => !a && i !== h.chef).length / (n - 1));
          }
        }
        rows.push(`chef ${n}p Lv.${lv}: chef pts ${mean(chef).toFixed(0)}  muk pts ${mean(muk).toFixed(0)}  bowl ${(mean(kos) * 100).toFixed(0)}%  match ${min.toFixed(1)}min`);
      }
    for (const revenge of [true, false])
      for (const n of [2, 4, 6]) {
        let lead = 0;
        let hits = 0;
        let all = 0;
        const pts: number[] = [];
        for (let g = 0; g < 24; g++) {
          const s = play(Array.from({ length: n }, () => 5), 8000 + g, { mode: "race", rounds: 2, revenge });
          const b = s.history[0].best;
          if (b.length === 1 && s.ranks![b[0]] === 1) lead++;
          for (const p of s.players) {
            hits += p.stats.cutHits;
            all += p.stats.hits;
          }
          pts.push(...s.history.flatMap((h) => h.pts));
        }
        rows.push(`race ${n}p revenge ${revenge}: mean pts ${mean(pts).toFixed(0)}  R1 winner wins ${lead}/24  hits by revenge ${((hits / all) * 100).toFixed(0)}%`);
      }
    writeFileSync(OUT!, rows.join("\n"));
  }, 900_000);
});
