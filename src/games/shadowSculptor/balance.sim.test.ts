import { describe, expect, it } from "vitest";
import { computeRankings } from "./engine";
import { playOut } from "./selfPlay";

/** Light self-play guard for the bot tuning in boardGameRule/그림자조각가/그림자조각가.md §8. */
describe("그림자 조각가 self-play balance", () => {
  it("Lv.8 beats Lv.3 in most 2-player games", () => {
    let wins = 0;
    const G = 24;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [3, 8] : [8, 3], 8000 + g);
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.8);
  }, 60_000);

  it("no seat is favoured among equals", () => {
    const wins = [0, 0, 0, 0];
    for (let g = 0; g < 80; g++) for (const r of computeRankings(playOut([5, 5, 5, 5], 9000 + g).state)) if (r.rank === 1) wins[r.seat]++;
    for (const w of wins) expect(w).toBeGreaterThan(8);
  }, 60_000);
});
