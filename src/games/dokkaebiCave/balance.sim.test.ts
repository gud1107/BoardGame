import { describe, expect, it } from "vitest";
import { computeRankings } from "./engine";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the tuning in boardGameRule/도깨비동굴/도깨비동굴.md §6
 * (the full 300-game tables came from a scratch run of the same playOut).
 */
describe("도깨비 동굴 self-play balance", () => {
  it("Lv.8 mirror (4p): nights last several cards, the cave often but not always collapses, seats are even", () => {
    let cards = 0,
      collapses = 0,
      nights = 0;
    const wins = [0, 0, 0, 0];
    const G = 120;
    for (let g = 0; g < G; g++) {
      const { state } = playOut([8, 8, 8, 8], 4000 + g);
      for (const h of state.history) {
        nights++;
        cards += h.cards;
        if (h.bust) collapses++;
      }
      for (const r of computeRankings(state)) if (r.rank === 1) wins[r.seat]++;
    }
    expect(cards / nights).toBeGreaterThan(5.5);
    expect(cards / nights).toBeLessThan(11);
    expect(collapses / nights).toBeGreaterThan(0.4);
    expect(collapses / nights).toBeLessThan(0.9);
    for (const w of wins) expect(w / G).toBeGreaterThan(0.12);
  }, 120_000);

  it("Lv.10 beats Lv.1 in most 2-player games", () => {
    let wins = 0;
    const G = 80;
    for (let g = 0; g < G; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [1, 10] : [10, 1], 8000 + g);
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.62);
  }, 120_000);
});
