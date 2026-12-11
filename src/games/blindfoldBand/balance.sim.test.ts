import { describe, expect, it } from "vitest";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for boardGameRule/눈가린악단/눈가린악단.md §6
 * (the full 150-game tables came from a scratch run of the same playOut).
 */
function avg(levels: number[], mode: "rehearsal" | "concert", games: number, seed: number) {
  let sum = 0,
    won = 0,
    mistakeOuts = 0;
  for (let g = 0; g < games; g++) {
    const { state } = playOut(levels, seed + g, { mode });
    sum += state.outcome!.score;
    if (state.outcome!.won) won++;
    if (state.outcome!.reason === "mistakes") mistakeOuts++;
  }
  return { score: sum / games, won: won / games, mistakeOuts: mistakeOuts / games };
}

describe("눈 가린 악단 self-play balance", () => {
  it("Lv.8 bands score high but rarely perfect; the concert goal is a real challenge", () => {
    const r3 = avg([8, 8, 8], "concert", 60, 5000);
    expect(r3.score).toBeGreaterThan(17);
    expect(r3.score).toBeLessThan(23);
    expect(r3.mistakeOuts).toBeLessThan(0.1);
    expect(r3.won).toBeGreaterThan(0.4);
    const r5 = avg([8, 8, 8, 8, 8], "concert", 60, 6000);
    expect(r5.score).toBeGreaterThan(15.5);
  }, 120_000);

  it("levels matter: Lv.1 bands score far below Lv.10 bands, and rehearsal is friendlier", () => {
    const low = avg([1, 1, 1], "concert", 60, 7000);
    const high = avg([10, 10, 10], "concert", 60, 7000);
    expect(high.score - low.score).toBeGreaterThan(5);
    expect(avg([1, 1, 1], "rehearsal", 60, 7000).mistakeOuts).toBeLessThan(low.mistakeOuts);
  }, 120_000);
});
