import { describe, expect, it } from "vitest";
import { GAME_REGISTRY } from "@/games/registry";
import { PLAYER_FILTERS, groupFitWeight } from "./playerFilters";
import { GAME_SWEET_SPOT } from "./gameSweetSpot";

describe("groupFitWeight (🎲 랜덤 group-size weighting)", () => {
  it("favors games made for exactly the chosen size", () => {
    expect(groupFitWeight({ players: { min: 2, max: 2 } }, [2, 2])).toBe(5);
    expect(groupFitWeight({ players: { min: 1, max: 4 } }, [2, 2])).toBeCloseTo(1.75);
    expect(groupFitWeight({ players: { min: 2, max: 10 } }, [2, 2])).toBeCloseTo(1 + 3 / 9);
    expect(groupFitWeight({ players: { min: 3, max: 4 } }, [3, 4])).toBe(5);
  });

  it("is uniform with no filter and never zero for a game the filter lists", () => {
    expect(groupFitWeight({ players: { min: 1, max: 10 } }, undefined)).toBe(1);
    for (const f of PLAYER_FILTERS.filter((x) => x.range)) {
      for (const g of GAME_REGISTRY.filter((x) => x.playable && f.test(x.players.min, x.players.max))) {
        expect(groupFitWeight(g, f.range)).toBeGreaterThan(1);
      }
    }
  });

  it("makes 2인-only games a clearly bigger share of 2인 draws", () => {
    const f = PLAYER_FILTERS.find((x) => x.label === "2인")!;
    const pool = GAME_REGISTRY.filter((g) => g.playable && f.test(g.players.min, g.players.max));
    const dedicated = pool.filter((g) => g.players.min === 2 && g.players.max === 2);
    const total = pool.reduce((a, g) => a + groupFitWeight(g, f.range), 0);
    const weightedShare = (dedicated.length * 5) / total;
    const flatShare = dedicated.length / pool.length;
    console.log(`2인 pool ${pool.length}, dedicated ${dedicated.length}: ${(flatShare * 100).toFixed(0)}% → ${(weightedShare * 100).toFixed(0)}%`);
    expect(weightedShare).toBeGreaterThan(flatShare * 2);
  });

  it("gives sweet-spot games (스플렌더 at 2인) the 4× tier", () => {
    const splendor = GAME_REGISTRY.find((g) => g.id === "splendor")!;
    expect(groupFitWeight(splendor, [2, 2])).toBe(4);
    expect(groupFitWeight(splendor, [5, 7])).toBe(0);
  });

  it("sweet spots name real games and counts they actually seat", () => {
    for (const [id, counts] of Object.entries(GAME_SWEET_SPOT)) {
      const g = GAME_REGISTRY.find((x) => x.id === id);
      expect(g, id).toBeDefined();
      for (const n of counts!) expect(n >= g!.players.min && n <= g!.players.max, `${id} ${n}`).toBe(true);
    }
  });
});
