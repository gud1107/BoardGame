import { describe, expect, it } from "vitest";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for the bot tuning in boardGameRule/호랑이고개/호랑이고개.md §12
 * (the full tables came from a scratch run of the same playOut, 150–300 games per cell).
 */
function run(levels: number[], G: number, seed: number) {
  let team0 = 0;
  let calls = 0;
  let made = 0;
  for (let g = 0; g < G; g++) {
    const { state } = playOut(levels, seed + g, { target: 300 });
    if (state.outcome?.winnerTeam === 0) team0++;
    for (let p = 0; p < 4; p++) {
      calls += state.tally[p]?.smallCalls ?? 0;
      made += state.tally[p]?.smallWins ?? 0;
    }
  }
  return { team0: team0 / G, callRate: calls ? made / calls : 0 };
}

describe("호랑이 고개 self-play balance", () => {
  it("a Lv.8 pair beats a Lv.3 pair most of the time", () => {
    expect(run([8, 3, 8, 3], 30, 7000).team0).toBeGreaterThanOrEqual(0.7);
  }, 180_000);

  it("mirror teams are even (no seat/team bias) and Lv.8 calls usually succeed", () => {
    const r = run([8, 8, 8, 8], 40, 8000);
    expect(r.team0).toBeGreaterThanOrEqual(0.3);
    expect(r.team0).toBeLessThanOrEqual(0.7);
    expect(r.callRate).toBeGreaterThanOrEqual(0.5);
  }, 180_000);
});

describe("호랑이 고개 Lv.9–10 lookahead", () => {
  it("a Lv.10 pair beats a Lv.8 pair (seats swapped every game)", () => {
    const G = 40;
    let wins = 0;
    for (let g = 0; g < G; g++) {
      const strongTeam = g % 2;
      const { state } = playOut(strongTeam === 0 ? [10, 8, 10, 8] : [8, 10, 8, 10], 9100 + g, { target: 300 });
      if (state.outcome?.winnerTeam === strongTeam) wins++;
    }
    expect(wins / G).toBeGreaterThanOrEqual(0.6);
  }, 180_000);
});
