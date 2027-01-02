import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { MODES, type GameOptions, type ModeId } from "./data";
import { createHost, createMatch, startRound, step, type MatchState } from "./sim";

/**
 * Self-play balance check (rulebook §9). Skipped unless FLOOR_SIM is set:
 *   FLOOR_SIM=40 FLOOR_OUT=floor.txt npx vitest run src/games/floorArcade/balance.sim.test.ts
 */
const N = Number(process.env.FLOOR_SIM ?? 0);
const lines: string[] = [];
const log = (s: string) => {
  lines.push(s);
  writeFileSync(process.env.FLOOR_OUT ?? "floor-sim.txt", lines.join("\n"));
};

function playMode(m: ModeId, levels: number[], seed: number): MatchState {
  const s = createMatch(seed, levels.map((level) => ({ bot: true, level })));
  s.deck[0] = [m];
  startRound(s, 1);
  const rt = createHost(s, botThink);
  while (s.phase === "intro" || s.phase === "play") step(rt);
  return s;
}
function playMatch(levels: number[], seed: number, options?: Partial<GameOptions>): MatchState {
  const rt = createHost(createMatch(seed, levels.map((level) => ({ bot: true, level })), options), botThink);
  while (rt.state.phase !== "gameOver") step(rt);
  return rt.state;
}
const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

describe.skipIf(!N)("floor arcade balance", { timeout: 3_000_000 }, () => {
  it("modes: score, falls and how much level matters", () => {
    for (const m of MODES)
      for (const n of [2, 4, 8]) {
        const raw: number[] = [];
        const falls: number[] = [];
        let best = 0;
        let ties = 0;
        const byLv: number[][] = [[], []];
        for (let k = 0; k < N; k++) {
          const mix = Array.from({ length: n }, (_, i) => ((i + k) % 2 ? 9 : 2));
          const s = playMode(m, mix, 100 + k * 17);
          s.players.forEach((p) => {
            raw.push(p.raw);
            falls.push(p.falls);
            byLv[p.lv > 5 ? 1 : 0].push(p.falls);
          });
          const top = s.players.filter((p) => s.history[0].rank[p.seat] === 1);
          if (top.length > 1) ties++;
          if (top.some((p) => p.lv > 5)) best++;
        }
        log(`${m} ${n}p: raw ${avg(raw).toFixed(1)} · falls ${avg(falls).toFixed(2)} (Lv2 ${avg(byLv[0]).toFixed(2)} / Lv9 ${avg(byLv[1]).toFixed(2)}) · Lv9 takes the round ${((best / N) * 100).toFixed(0)}% · tied first ${((ties / N) * 100).toFixed(0)}%`);
      }
    expect(lines.length).toBeGreaterThan(0);
  });

  it("matches: seats, length and comebacks", () => {
    for (const n of [2, 3, 4, 6, 8]) {
      const wins = Array(n).fill(0);
      let mins = 0;
      let flip = 0;
      let last = 0;
      for (let k = 0; k < N; k++) {
        const s = playMatch(Array(n).fill(5), 900 + k * 31);
        s.ranks!.forEach((r, i) => r === 1 && wins[i]++);
        mins += s.t / 60000;
        const before = s.players.map((p) => p.total - s.history[s.history.length - 1].pts[p.seat]);
        const lead = Math.max(...before);
        if (!s.ranks!.some((r, i) => r === 1 && before[i] === lead)) flip++;
        const low = Math.min(...before);
        if (s.ranks!.some((r, i) => r === 1 && before[i] === low && low < lead)) last++;
      }
      log(`${n}p Lv5: wins ${wins.join("/")} · ${(mins / N).toFixed(1)} min · final round changes the winner ${((flip / N) * 100).toFixed(0)}% · last place wins ${((last / N) * 100).toFixed(0)}%`);
    }
    expect(lines.length).toBeGreaterThan(0);
  });

  it("levels: one bot of each level against three Lv.5", () => {
    for (const lv of [1, 3, 5, 7, 10]) {
      let w = 0;
      for (let k = 0; k < N; k++) {
        const seat = k % 4;
        const s = playMatch([0, 1, 2, 3].map((i) => (i === seat ? lv : 5)), 5000 + k * 13, { rounds: 4 });
        if (s.ranks![seat] === 1) w++;
      }
      log(`Lv${lv} vs three Lv5: wins ${((w / N) * 100).toFixed(0)}%`);
    }
    expect(lines.length).toBeGreaterThan(0);
  });
});
