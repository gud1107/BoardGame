import { describe, expect, it } from "vitest";
import { computeRankings } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for boardGameRule/꿈결화첩/꿈결화첩.md §13 (the full
 * tables came from a scratch run of the same playOut).
 */
function outcomes(n: number, lv: number, G: number, seed: number) {
  const o = { split: 0, all: 0, none: 0, novote: 0 };
  let rounds = 0;
  for (let g = 0; g < G; g++) {
    for (const r of playOut(Array(n).fill(lv), seed + g, { laps: 2 }).state.history) {
      o[r.outcome]++;
      rounds++;
    }
  }
  return { split: o.split / rounds, all: o.all / rounds, none: o.none / rounds };
}

describe("꿈결 화첩 self-play balance", () => {
  it("most rounds split at 4-6 players (the teller's sweet spot exists)", () => {
    for (const n of [4, 6]) {
      const r = outcomes(n, 7, 25, 3000 + n * 100);
      expect(r.split).toBeGreaterThan(0.45);
      expect(r.all).toBeLessThan(0.45);
      expect(r.none).toBeLessThan(0.25);
    }
  }, 120_000);

  it("a sharper bot wins more often than a weak one", () => {
    let strong = 0;
    let weak = 0;
    const G = 60;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([10, 1, 5, 5], 5000 + g, { laps: 2 });
      const ranks = computeRankings(state);
      if (ranks.find((r) => r.seat === 0)!.rank === 1) strong++;
      if (ranks.find((r) => r.seat === 1)!.rank === 1) weak++;
    }
    expect(strong).toBeGreaterThan(weak * 1.5);
  }, 120_000);

  it("the first teller seat has no big edge among equal bots", () => {
    const wins = [0, 0, 0, 0];
    const G = 100;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([7, 7, 7, 7], 7000 + g, { laps: 2 });
      for (const r of computeRankings(state)) if (r.rank === 1) wins[(r.seat - state.firstTeller + 4) % 4]++;
    }
    for (const w of wins) expect(w / G).toBeLessThan(0.45);
  }, 120_000);
});

describe("꿈결 화첩 3-player guard", () => {
  it("the dream-pile card keeps 'all found' under half with only two voters", () => {
    const r = outcomes(3, 7, 30, 3300);
    expect(r.all).toBeLessThan(0.45);
    expect(r.split).toBeGreaterThan(0.35);
  }, 120_000);
});
