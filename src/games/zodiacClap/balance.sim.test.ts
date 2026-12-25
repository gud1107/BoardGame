import { describe, expect, it } from "vitest";
import { playOut } from "./selfPlay";
import { startGame } from "./engine";

/**
 * Light self-play guard for boardGameRule/짝짝짝십이지/짝짝짝십이지.md §11
 * (the full tables came from scratch runs of the same playOut, 300–1500 games per cell).
 */
describe("짝짝짝 십이지 self-play balance", () => {
  it("no seat order is favored and the 올해의 띠 decides only some games", () => {
    const n = 4;
    const G = 160;
    const byOrder = Array(n).fill(0);
    let lucky = 0;
    for (let g = 0; g < G; g++) {
      const seed = 4200 + g * 11;
      const first = startGame(n, seed).turn;
      const { state } = playOut(Array(n).fill(8), seed);
      byOrder[(state.winner! - first + n) % n]++;
      if (state.outcome?.reason === "lucky") lucky++;
    }
    for (const w of byOrder) {
      expect(w / G).toBeGreaterThan(0.12);
      expect(w / G).toBeLessThan(0.38);
    }
    expect(lucky / G).toBeGreaterThan(0.1);
    expect(lucky / G).toBeLessThan(0.5);
  }, 180_000);

  it("a sharper memory wins more: one Lv.8 beats a Lv.3 table most of the time", () => {
    const G = 120;
    let wins = 0;
    for (let g = 0; g < G; g++) {
      const levels = [3, 3, 3, 3];
      const seat = g % 4;
      levels[seat] = 8;
      if (playOut(levels, 9100 + g).state.winner === seat) wins++;
    }
    expect(wins / G).toBeGreaterThan(0.5);
  }, 180_000);
});
