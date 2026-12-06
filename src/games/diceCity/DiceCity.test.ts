import { describe, expect, it } from "vitest";
import {
  applyAction,
  buildableCells,
  buildError,
  CELLS,
  computeRankings,
  emptyGrid,
  explainCell,
  finalScore,
  GOALS,
  goalMet,
  HALL_CELL,
  pendingSeats,
  ROUNDS,
  scoreCity,
  startGame,
  TUNING,
  type CityState,
  type Grid,
  type Pick,
} from "./engine";
import { chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";
import { citySoundCues } from "./diceCitySound";
import { diceCityStatDetails } from "./stats";

/** grid from a 5-line picture: H hall · h house · p park · s shop · f factory · z plaza · . empty */
function grid(rows: string[]): Grid {
  const map: Record<string, Grid[number]> = { H: "hall", h: "house", p: "park", s: "shop", f: "factory", z: "plaza", ".": null };
  return rows.join("").split("").map((ch) => map[ch]);
}

function withDice(s: CityState, dice: CityState["dice"]): CityState {
  return { ...s, dice: [...dice] };
}

describe("주사위 도시계획 scoring", () => {
  it("scores houses by park/factory neighbours", () => {
    const g = grid(["hp...", "hf...", "..H..", ".....", "....."]);
    const sc = scoreCity(g);
    // (0,0) house: park right → 1+2 = 3 ; (1,0) house: park? no (0,0 is house), factory right → 1−2 = −1
    expect(sc.cells[0]).toBe(3);
    expect(sc.cells[5]).toBe(-1);
  });

  it("scores parks per connected group", () => {
    const g = grid(["ppp..", "....p", "..H.p", ".....", "....."]);
    expect(scoreCity(g).byType.park).toBe(6 + 3);
    expect(scoreCity(g).biggestPark).toBe(3);
  });

  it("scores shops by adjacent houses plus downtown, factories by edge plus cluster, plazas by kinds", () => {
    const g = grid(["ff...", ".....", ".hsH.", ".zp..", "....."]);
    const sc = scoreCity(g);
    // shop at 12: house left + hall right (downtown)
    expect(sc.cells[12]).toBe(1 + TUNING.shopDowntown);
    expect(sc.byType.factory).toBe((TUNING.factoryEdge + TUNING.factoryCluster) * 2);
    // plaza at (3,1): neighbours (2,1) house, (3,2) park, (4,1) empty, (3,0) empty → 2 kinds
    expect(sc.cells[16]).toBe(2);
  });

  it("explains every built cell in plain Korean", () => {
    const g = grid(["ff...", ".....", ".hsH.", ".zp..", "....."]);
    for (let i = 0; i < CELLS; i++) if (g[i]) expect(explainCell(g, i).length).toBeGreaterThan(5);
  });
});

describe("주사위 도시계획 engine", () => {
  it("starts with city hall only, 3 dice, 3 goals and everyone pending", () => {
    const s = startGame(3, 42);
    expect(s.players[0].grid.filter(Boolean)).toEqual(["hall"]);
    expect(s.players[0].grid[HALL_CELL]).toBe("hall");
    expect(s.dice).toHaveLength(3);
    expect(new Set(s.goals).size).toBe(3);
    expect(pendingSeats(s)).toEqual([0, 1, 2]);
    expect(buildableCells(emptyGrid()).sort((a, b) => a - b)).toEqual([7, 11, 13, 17]);
  });

  it("rejects builds that skip adjacency, reuse a die, or need two permits", () => {
    const s = withDice(startGame(1, 1), ["house", "park", "shop"]);
    const ok: Pick[] = [
      { die: 0, cell: 7, as: "house" },
      { die: 1, cell: 2, as: "park" },
    ];
    expect(buildError(s, 0, ok)).toBeNull();
    expect(buildError(s, 0, [{ die: 0, cell: 0, as: "house" }, { die: 1, cell: 7, as: "park" }])).toMatch(/옆/);
    expect(buildError(s, 0, [{ die: 0, cell: 7, as: "house" }, { die: 0, cell: 11, as: "house" }])).toMatch(/같은 주사위/);
    expect(buildError(s, 0, [{ die: 0, cell: 7, as: "plaza" }, { die: 1, cell: 11, as: "plaza" }])).toMatch(/한 번/);
    // one permit is fine
    expect(buildError(s, 0, [{ die: 0, cell: 7, as: "plaza" }, { die: 1, cell: 11, as: "park" }])).toBeNull();
  });

  it("wild dice build anything without a permit; a permit is spent and counted", () => {
    let s = withDice(startGame(1, 2), ["wild", "house", "factory"]);
    s = applyAction(s, { type: "build", seat: 0, step: s.step, picks: [{ die: 0, cell: 7, as: "plaza" }, { die: 2, cell: 11, as: "shop" }] });
    expect(s.round).toBe(2);
    expect(s.players[0].permits).toBe(TUNING.permits - 1);
    expect(s.players[0].grid[7]).toBe("plaza");
    expect(s.players[0].grid[11]).toBe("shop");
  });

  it("waits for everyone, ignores stale steps, and fills a silent seat on timeout", () => {
    let s = startGame(2, 5);
    const step = s.step;
    const pick0 = chooseBotAction(s, 0, 10)!;
    s = applyAction(s, pick0);
    expect(s.round).toBe(1);
    expect(s.players[0].grid.filter(Boolean)).toHaveLength(1); // hidden until the round resolves
    s = applyAction(s, { type: "timeout", seat: 1, step });
    expect(s.round).toBe(2);
    expect(s.players[1].grid.filter(Boolean)).toHaveLength(3);
    const stale = applyAction(s, { ...pick0, step });
    expect(stale).toBe(s);
  });

  it("fills the map exactly in 12 rounds and ends", () => {
    const { state, steps } = playOut([5, 9, 2, 10], 123);
    expect(state.phase).toBe("gameOver");
    expect(steps).toBe(ROUNDS * 4);
    for (const p of state.players) expect(p.grid.every(Boolean)).toBe(true);
    const r = computeRankings(state);
    expect(r).toHaveLength(4);
    expect(r[0].score).toBe(finalScore(state, r[0].seat).total);
  });

  it("is deterministic for the same seed and moves", () => {
    expect(JSON.stringify(playOut([3, 7, 10], 77).state)).toBe(JSON.stringify(playOut([3, 7, 10], 77).state));
  });

  it("gives first-round goal achievers the first bonus together and later ones the smaller bonus", () => {
    const { state } = playOut([10, 10, 10, 10, 10, 10], 9);
    for (const g of state.goals) {
      const claims = state.claims[g] ?? [];
      if (!claims.length) continue;
      const firstRound = claims[0].round;
      for (const c of claims) {
        expect(c.points).toBe(c.round === firstRound ? TUNING.goalFirst : TUNING.goalLater);
        expect(goalMet(state.players[c.seat].grid, g)).toBe(true);
      }
    }
    expect(Object.keys(GOALS)).toHaveLength(7);
  });

  it("plays solo and reports stats, sounds and no win for a 1-player game", () => {
    const { state } = playOut([8], 11);
    const d = diceCityStatDetails(state, 0, 1);
    expect(d.buildings).toBe(ROUNDS * 2);
    expect(d.gamesWon).toBe(0);
    expect(d.maxScore).toBe(finalScore(state, 0).total);
    const before = startGame(1, 11);
    const after = applyAction(before, chooseBotAction(before, 0, 5)!);
    expect(citySoundCues(before, after)).toContain("roll");
  });
});

describe("주사위 도시계획 self-play balance", () => {
  it("every building type is worth building and stronger bots score more", () => {
    const counts: Record<string, number> = {};
    for (let g = 0; g < 6; g++) {
      const { state } = playOut([8, 8, 8, 8], 500 + g);
      for (const p of state.players) for (const k of p.grid) if (k && k !== "hall") counts[k] = (counts[k] ?? 0) + 1;
    }
    for (const t of ["house", "park", "shop", "factory", "plaza"]) expect(counts[t] / 24).toBeGreaterThan(2);
    let wins = 0;
    for (let g = 0; g < 8; g++) {
      const strong = g % 2;
      const { state } = playOut(strong ? [1, 10] : [10, 1], 900 + g);
      if (computeRankings(state).find((r) => r.seat === strong)!.rank === 1) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(7);
  }, 120_000);
});
