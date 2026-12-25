import { describe, expect, it } from "vitest";
import { playOut } from "./selfPlay";
import { startGame } from "./engine";

/**
 * Light self-play guard for boardGameRule/원카드/원카드.md §16
 * (the full tables came from scratch runs of the same playOut, 600–1200 games per cell).
 */
describe("원카드 self-play balance", () => {
  it("no seat order is favored and games never stall", () => {
    const n = 4;
    const G = 300;
    const byOrder = Array(n).fill(0);
    let stalls = 0;
    for (let g = 0; g < G; g++) {
      const seed = 4200 + g * 11;
      const first = startGame(n, seed).turn;
      const { state } = playOut(Array(n).fill(8), seed);
      byOrder[(state.winner! - first + n) % n]++;
      if (state.outcome?.reason === "stall") stalls++;
    }
    for (const w of byOrder) {
      expect(w / G).toBeGreaterThan(0.17);
      expect(w / G).toBeLessThan(0.33);
    }
    expect(stalls).toBe(0);
  }, 180_000);

  it("a stronger bot wins more: one Lv.10 beats a Lv.1 table well above the fair 25%", () => {
    const G = 300;
    let wins = 0;
    for (let g = 0; g < G; g++) {
      const levels = [1, 1, 1, 1];
      const seat = g % 4;
      levels[seat] = 10;
      if (playOut(levels, 9100 + g).state.winner === seat) wins++;
    }
    expect(wins / G).toBeGreaterThan(0.33);
  }, 180_000);
});
