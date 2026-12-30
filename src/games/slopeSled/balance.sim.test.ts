import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { botRoll, botThink } from "./bot";
import { RACE_LEN, RIDES, type GameOptions, type Ride } from "./data";
import { createHost, createMatch, step, type MatchState } from "./sim";

/**
 * 셀프플레이 밸런스 (룰북 §10). 기본 실행은 짧은 확인만 하고,
 * `SLED_SIM=파일 npx vitest run src/games/slopeSled/balance.sim.test.ts`로 표를 파일에 찍는다.
 */
function play(levels: number[], seed: number, options: Partial<GameOptions>, rides?: Ride[]): MatchState {
  const s = createMatch(seed, levels.map((level, i) => ({ bot: true, level, ride: rides?.[i] })), options);
  const rt = createHost(s, botThink, botRoll);
  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 60 * 60 * 20) step(rt);
  expect(s.phase).toBe("gameOver");
  return s;
}
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const OUT = process.env.SLED_SIM;

describe("비탈길 썰매 셀프플레이", () => {
  it("혼자: 높은 레벨이 훨씬 멀리 가고 끝없이 가지는 않는다", () => {
    const run = (lv: number) => Array.from({ length: 6 }, (_, g) => play([lv], 40 + g, { mode: "endless" }).players[0].stats.dist);
    const hi = run(9);
    expect(mean(hi)).toBeGreaterThan(mean(run(2)) * 1.4);
    expect(Math.max(...hi)).toBeLessThan(12_000);
  }, 120_000);

  it("경주: 센 쪽이 대체로 이긴다", () => {
    let wins = 0;
    for (let g = 0; g < 8; g++) if (play(g % 2 ? [2, 9] : [9, 2], 70 + g, { mode: "race", rounds: 1 }).ranks![g % 2 ? 1 : 0] === 1) wins++;
    expect(wins).toBeGreaterThanOrEqual(6);
  }, 120_000);

  it.runIf(OUT)("표 찍기", () => {
    const rows: string[] = [];
    const save = () => writeFileSync(OUT!, rows.join("\n"));
    for (const lv of [1, 3, 5, 7, 10]) {
      const r = Array.from({ length: 40 }, (_, g) => play([lv], 900 + g, { mode: "endless" }));
      const p = r.map((s) => s.players[0]);
      rows.push(`endless Lv.${lv}: dist median ${median(p.map((q) => q.stats.dist))} min ${Math.min(...p.map((q) => q.stats.dist))} max ${Math.max(...p.map((q) => q.stats.dist))}  sec ${median(p.map((q) => q.deadAt / 1000)).toFixed(0)}  crash ${mean(p.map((q) => q.stats.crashes)).toFixed(1)} fall ${mean(p.map((q) => q.stats.falls)).toFixed(1)} trick ${mean(p.map((q) => q.stats.tricks)).toFixed(1)} snack ${mean(p.map((q) => q.stats.snacks)).toFixed(0)} near ${mean(p.map((q) => q.stats.near)).toFixed(0)}`);
    }
    save();
    for (const [n, lv] of [[2, 5], [4, 5], [8, 5], [4, 1], [4, 2], [4, 9]]) {
      const r = Array.from({ length: 100 }, (_, g) => play(Array(n).fill(lv), 1900 + g, { mode: "race", rounds: 1 }));
      const all = r.flatMap((s) => s.players);
      const done = all.filter((p) => p.stats.arrived);
      const spread = r.map((s) => { const d = s.players.filter((p) => p.stats.arrived).map((p) => p.stats.bestMs); return d.length > 1 ? (Math.max(...d) - Math.min(...d)) / 1000 : 0; });
      const seat = Array.from({ length: n }, (_, k) => r.filter((s) => s.ranks![k] === 1).length);
      rows.push(`race ${n}p Lv.${lv}: arrive ${Math.round((done.length / all.length) * 100)}%  time ${median(done.map((p) => p.stats.bestMs / 1000)).toFixed(1)}s spread ${median(spread).toFixed(1)}s  crash ${mean(all.map((p) => p.stats.crashes)).toFixed(1)} fall ${mean(all.map((p) => p.stats.falls)).toFixed(2)} shove ${mean(all.map((p) => p.stats.shoves)).toFixed(1)} (air ${mean(all.map((p) => p.stats.airShoves)).toFixed(1)}) ko ${mean(all.map((p) => p.stats.kos)).toFixed(2)} ball ${mean(all.map((p) => p.stats.balls)).toFixed(2)}  seat ${seat.join("/")}`);
    }
    save();
    for (const [n, lv] of [[2, 5], [4, 5], [8, 5], [4, 9]]) {
      const r = Array.from({ length: 40 }, (_, g) => play(Array(n).fill(lv), 2900 + g, { mode: "last", rounds: 1 }));
      const end = r.map((s) => Math.max(...s.players.map((p) => p.deadAt)) / 1000);
      const first = r.map((s) => Math.min(...s.players.filter((p) => p.deadAt).map((p) => p.deadAt)) / 1000);
      rows.push(`last ${n}p Lv.${lv}: first out ${median(first).toFixed(0)}s end ${median(end).toFixed(0)}s (max ${Math.max(...end).toFixed(0)})  ko ${mean(r.flatMap((s) => s.players.map((p) => p.stats.kos))).toFixed(2)} ball ${mean(r.flatMap((s) => s.players.map((p) => p.stats.balls))).toFixed(2)}`);
    }
    save();
    for (const mode of ["race", "last"] as const) {
      const w: Record<Ride, number> = { wood: 0, sack: 0, basin: 0 };
      for (let g = 0; g < 180; g++) {
        const rides = [0, 1, 2, 3, 4, 5].map((k) => RIDES[(k + g) % 3]);
        const s = play(Array(6).fill(6), 5000 + g, { mode, rounds: 1 }, rides);
        s.players.forEach((p) => s.ranks![p.seat] === 1 && w[p.ride]++);
      }
      rows.push(`ride ${mode}: ${RIDES.map((k) => `${k} ${w[k]}`).join(" ")}`);
      save();
    }
    for (const [a, b] of [[1, 3], [3, 5], [5, 7], [7, 9], [9, 10]]) {
      let w = 0;
      for (let g = 0; g < 60; g++) if (play(g % 2 ? [a, b] : [b, a], 7000 + g, { mode: "race", rounds: 1 }).ranks![g % 2 ? 1 : 0] === 1) w++;
      rows.push(`Lv.${b} vs Lv.${a}: ${Math.round((w / 60) * 100)}%`);
    }
    rows.push(`race length ${RACE_LEN}`);
    save();
  }, 900_000);
});
