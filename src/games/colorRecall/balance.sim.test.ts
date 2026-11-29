import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import { applyAction, computeRankings, moveHash, MODES, startGame, type ColorState, type Mode, type Move, type Tool } from "./engine";
import { chooseBotMove } from "./bot";

/**
 * Self-play balance (rulebook §10). Mixed-level bot tables per mode: higher
 * levels should win clearly more, a Lv.1 should still average a sane score
 * (not 0), Lv.10 shouldn't look superhuman, and per-mode averages should
 * line up as 👀 > 🧠 > 🏷️. Run with SIM_OUT=<file> to dump the table.
 */

function playGame(n: number, seed: number, levels: number[], mode: Mode, tool: Tool = "slider"): ColorState {
  let s = startGame(n, seed, { mode, rounds: 5, tool });
  const rng = seededRng(seed * 7919 + 1);
  while (s.phase !== "ended") {
    if (s.phase === "make") {
      const moves: Move[] = levels.map((lv, seat) => chooseBotMove(s, seat, lv as never, rng));
      moves.forEach((mv, seat) => (s = applyAction(s, { type: "commit", seat, step: s.step, hash: moveHash(mv, `s${seat}`) })));
      moves.forEach((mv, seat) => (s = applyAction(s, { type: "reveal", seat, step: s.step, move: mv, salt: `s${seat}` })));
    } else s = applyAction(s, { type: "advance", step: s.step });
  }
  return s;
}

describe("color recall self-play", () => {
  it("level matters, upsets still happen, modes order by difficulty", () => {
    const GAMES = 200;
    const levels = [1, 3, 5, 7, 10];
    const n = levels.length;
    const report: Record<string, unknown> = {};
    const avgByMode: Record<string, number> = {};
    for (const mode of MODES) {
      const firsts = Array(n).fill(0);
      const roundAvg = Array(n).fill(0);
      for (let g = 0; g < GAMES; g++) {
        const rot = g % n;
        const seatLv = levels.map((_, i) => levels[(i + rot) % n]);
        const s = playGame(n, 5000 + g, seatLv, mode);
        for (const r of computeRankings(s)) if (r.rank === 1) firsts[levels.indexOf(seatLv[r.seat])] += 1;
        s.scores.forEach((x, seat) => (roundAvg[levels.indexOf(seatLv[seat])] += x / 5 / GAMES));
      }
      report[mode] = {
        firstRate: Object.fromEntries(levels.map((lv, i) => [`Lv${lv}`, +(firsts[i] / GAMES).toFixed(3)])),
        avgRoundPts: Object.fromEntries(levels.map((lv, i) => [`Lv${lv}`, +roundAvg[i].toFixed(1)])),
      };
      avgByMode[mode] = roundAvg.reduce((a, b) => a + b, 0) / n;
      expect(firsts[n - 1]).toBeGreaterThan(firsts[0] * 3);
      expect(roundAvg[0]).toBeGreaterThan(20);
      // Lv.10 is an expert, not a colour meter: 🧠 memory should stay below ~80 a colour
      if (mode === "memory") expect(roundAvg[n - 1]).toBeLessThan(80);
      for (let i = 1; i < n; i++) expect(roundAvg[i]).toBeGreaterThan(roundAvg[i - 1]);
    }
    // 🎨 paint (rulebook §3-1): same checks, and 👀 still easier than 🧠
    for (const mode of ["memory", "match"] as Mode[]) {
      const firsts = Array(n).fill(0);
      const roundAvg = Array(n).fill(0);
      for (let g = 0; g < GAMES; g++) {
        const rot = g % n;
        const seatLv = levels.map((_, i) => levels[(i + rot) % n]);
        const s = playGame(n, 9000 + g, seatLv, mode, "paint");
        for (const r of computeRankings(s)) if (r.rank === 1) firsts[levels.indexOf(seatLv[r.seat])] += 1;
        s.scores.forEach((x, seat) => (roundAvg[levels.indexOf(seatLv[seat])] += x / 5 / GAMES));
      }
      report[`paint_${mode}`] = {
        firstRate: Object.fromEntries(levels.map((lv, i) => [`Lv${lv}`, +(firsts[i] / GAMES).toFixed(3)])),
        avgRoundPts: Object.fromEntries(levels.map((lv, i) => [`Lv${lv}`, +roundAvg[i].toFixed(1)])),
      };
      avgByMode[`paint_${mode}`] = roundAvg.reduce((a, b) => a + b, 0) / n;
      expect(firsts[n - 1]).toBeGreaterThan(firsts[0] * 3);
      expect(roundAvg[0]).toBeGreaterThan(20);
      if (mode === "memory") expect(roundAvg[n - 1]).toBeLessThan(80);
      for (let i = 1; i < n; i++) expect(roundAvg[i]).toBeGreaterThan(roundAvg[i - 1]);
    }
    if (process.env.SIM_OUT) writeFileSync(process.env.SIM_OUT, JSON.stringify({ ...report, avgByMode }, null, 1));
    expect(avgByMode.paint_match).toBeGreaterThan(avgByMode.paint_memory);
    expect(avgByMode.match).toBeGreaterThan(avgByMode.memory);
    expect(avgByMode.memory).toBeGreaterThan(avgByMode.name);
  });
});
