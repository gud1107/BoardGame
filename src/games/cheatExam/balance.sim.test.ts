import { describe, expect, it } from "vitest";
import { computeRankings, proctorOf, type GameState } from "./engine";
import { playOut, type Override } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/제1교시부정행위/제1교시부정행위.md §9
 * (the full tables came from a scratch run of the same playOut with 120–150 games each).
 */

function roleAverages(games: GameState[]) {
  let s = 0,
    sn = 0,
    p = 0,
    pn = 0,
    cheatPeriods = 0;
  for (const g of games)
    for (const h of g.history)
      for (const r of h.rows) {
        if (r.role === "proctor") {
          p += r.gain;
          pn++;
        } else {
          s += r.gain;
          sn++;
          if (r.marks > 0) cheatPeriods++;
        }
      }
  return { student: s / sn, proctor: p / pn, cheatShare: cheatPeriods / sn };
}

/** A strong honest student: knows 60% of these hard questions, guesses the rest. */
const honest: Override = (s, seat, rng) => {
  if (s.phase !== "beat" || seat === proctorOf(s)) return null;
  const key = s.quiz[seat]?.answer ?? 0;
  return { type: "STUDENT", seat, stage: s.stage, move: { kind: "solve", answer: rng() < 0.6 ? key : Math.floor(rng() * 5) } };
};
/** Always 👀 곁눈질, then copies whatever it saw. */
const peeker: Override = (s, seat) => {
  if (s.phase !== "beat" || seat === proctorOf(s)) return null;
  if (s.aid[seat] === null) return { type: "AID", seat, stage: s.stage, aid: "glance" };
  return { type: "STUDENT", seat, stage: s.stage, move: { kind: "solve", answer: s.hint[seat] ?? 0 } };
};

describe("제1교시 부정행위 self-play balance", () => {
  it.each([3, 4, 6])("Lv.8 mirror %ip: proctor and student 교시 are worth about the same, and people do cheat", (n) => {
    const games = Array.from({ length: 40 }, (_, g) => playOut(Array(n).fill(8), 1000 + g).state);
    const r = roleAverages(games);
    expect(Math.abs(r.proctor - r.student)).toBeLessThan(3.5);
    expect(r.cheatShare).toBeGreaterThan(0.5);
  }, 120_000);

  it("no fixed strategy dominates a Lv.8 table (always ✏️ with perfect answers / always 👀)", () => {
    for (const ov of [honest, peeker]) {
      let wins = 0;
      const G = 60;
      for (let g = 0; g < G; g++) {
        const seat = g % 4;
        const st = playOut([8, 8, 8, 8], 5000 + g, { [seat]: ov }).state;
        if (computeRankings(st).find((r) => r.seat === seat)!.rank === 1) wins++;
      }
      expect(wins / G).toBeLessThan(0.45);
    }
  }, 120_000);

  it("Lv.10 beats a table of Lv.1 bots most of the time", () => {
    let wins = 0;
    const G = 60;
    for (let g = 0; g < G; g++) {
      const seat = g % 4;
      const lv = [1, 1, 1, 1];
      lv[seat] = 10;
      if (computeRankings(playOut(lv, 9000 + g).state).find((r) => r.seat === seat)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThan(0.55);
  }, 120_000);
});
