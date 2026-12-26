import { describe, expect, it } from "vitest";
import { computeRankings, type EngineAction, type GameState, type Side } from "./engine";
import { lawOf } from "./society";
import { playOut } from "./selfPlay";

/**
 * Light self-play guard for boardGameRule/무지의장막/무지의장막.md §13 (the full
 * tables came from a larger run of the same playOut).
 */
const G = 400;

function share(levels: number[], seat: number, seed: number, override?: (s: GameState, seat: number) => EngineAction | null): number {
  let w = 0;
  for (let g = 0; g < G; g++) {
    const top = computeRankings(playOut(levels, seed + g, undefined, override)).filter((r) => r.rank === 1);
    if (top.some((r) => r.seat === seat)) w += 1 / top.length;
  }
  return w / G;
}

describe("무지의 장막 self-play balance", () => {
  it("no creed runs away with the game", () => {
    const wins = [0, 0, 0, 0, 0];
    const picked = [0, 0, 0, 0, 0];
    for (let g = 0; g < G * 2; g++) {
      const s = playOut([7, 7, 7, 7, 7], 40_000 + g);
      s.creeds.forEach((c) => picked[c]++);
      for (const r of computeRankings(s)) if (r.rank === 1) wins[s.creeds[r.seat]]++;
    }
    wins.forEach((w, c) => {
      expect(w / picked[c]).toBeGreaterThan(0.12);
      expect(w / picked[c]).toBeLessThan(0.29);
    });
  }, 120_000);

  it("voting for sharing every single time is not a winning strategy", () => {
    const alwaysShare = share([7, 7, 7, 7, 7], 0, 50_000, (s, seat) =>
      seat !== 0 || s.phase !== "vote" ? null : { type: "VOTE", seat, stage: s.stage, sides: s.bills.map((b) => (lawOf(b).lean === "share" ? 1 : -1)) as [Side, Side], loud: -1 },
    );
    expect(alwaysShare).toBeLessThan(0.23);
  }, 120_000);

  it("the luckiest births don't decide the winner", () => {
    let lucky = 0;
    for (let g = 0; g < G; g++) {
      const rows = computeRankings(playOut([7, 7, 7, 7, 7], 60_000 + g));
      if (rows[0].luck === Math.max(...rows.map((r) => r.luck))) lucky++;
    }
    expect(lucky / G).toBeLessThan(0.35);
  }, 120_000);
});
