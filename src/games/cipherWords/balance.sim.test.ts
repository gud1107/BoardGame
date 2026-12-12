import { describe, expect, it } from "vitest";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/암호단어작전/암호단어작전.md §7
 * (the full tables came from a scratch run of the same playOut).
 */
describe("암호 단어 작전 self-play balance", () => {
  it("Lv.8 mirror (4p): the starting team's extra agent keeps it near 50%, games last 8–14 turns", () => {
    let starter = 0,
      turns = 0;
    const G = 60;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([8, 8, 8, 8], 5000 + g);
      if (state.outcome!.winner === state.starter) starter++;
      turns += state.turn;
    }
    expect(starter / G).toBeGreaterThan(0.3);
    expect(starter / G).toBeLessThan(0.7);
    expect(turns / G).toBeGreaterThan(7);
    expect(turns / G).toBeLessThan(15);
  }, 180_000);

  it("a Lv.8 team beats a Lv.2 team in most games", () => {
    let wins = 0;
    const G = 40;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const levels = strong ? [2, 8, 2, 8] : [8, 2, 8, 2];
      const { state } = playOut(levels, 7000 + g);
      if (state.outcome!.winner === strong) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.65);
  }, 180_000);
});
