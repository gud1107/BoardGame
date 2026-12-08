import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import {
  applyAction,
  buildOptions,
  canUndo,
  cellName,
  computeRankings,
  getValidMoves,
  hermesReach,
  isStateSyncStale,
  moveOptions,
  sideOf,
  startGame,
  SUPPLY_START,
  workerAt,
  type EngineAction,
  type GodId,
  type SantoriniOptions,
  type SantoriniState,
} from "./engine";
import { chooseBotAction, hintPlan, levelSpec } from "./bot";
import { playOut } from "./selfPlay";
import { santoriniStatDetails } from "./stats";
import { santoriniSoundCues } from "./santoriniSound";

/** "C3" → cell index (columns A-E left→right, rows 1-5 bottom→top). */
const C = (n: string) => (5 - Number(n[1])) * 5 + "ABCDE".indexOf(n[0]);

/** Fresh game in the play phase: seat 0 first, workers placed at `cells` (worker id order), optional gods and heights. */
function setup(cells: string[], o: { gods?: (GodId | null)[]; heights?: Record<string, number>; domes?: string[]; players?: number; opts?: Partial<SantoriniOptions> } = {}): SantoriniState {
  let s = startGame(o.players ?? 2, 1, o.opts);
  s = { ...s, first: 0, turn: 0 };
  if (o.gods) s = { ...s, gods: [...o.gods] };
  while (s.phase === "place") {
    const side = sideOf(s, s.turn);
    const w = s.workers.find((x) => x.side === side && x.cell === null)!;
    s = applyAction(s, { type: "place", seat: s.turn, step: s.step, cell: C(cells[w.id]) });
  }
  for (const [c, h] of Object.entries(o.heights ?? {})) s.heights[C(c)] = h;
  for (const c of o.domes ?? []) s.domes[C(c)] = true;
  return s;
}

const act = (s: SantoriniState, a: Omit<EngineAction, "seat" | "step"> & Record<string, unknown>) => applyAction(s, { ...a, seat: s.turn, step: s.step } as EngineAction);
const move = (s: SantoriniState, worker: number, to: string) => act(s, { type: "move", worker, to: C(to) });
const build = (s: SantoriniState, worker: number, cell: string, dome = false) => act(s, { type: "build", worker, cell: C(cell), dome });
const moveTargets = (s: SantoriniState, worker: number) => moveOptions(s, worker).map((m) => cellName(m.to)).sort();

describe("setup", () => {
  it("starts with an empty island, full supply and workers to place", () => {
    const s = startGame(2, 42);
    expect(s.phase).toBe("place");
    expect(s.heights.every((h) => h === 0)).toBe(true);
    expect(s.supply).toEqual(SUPPLY_START);
    expect(s.workers).toHaveLength(4);
    expect(s.workers.every((w) => w.cell === null)).toBe(true);
    expect([0, 1]).toContain(s.first);
    expect(s.turn).toBe(s.first);
  });

  it("is deterministic for a seed", () => {
    expect(startGame(3, 7, { gods: "random" })).toEqual(startGame(3, 7, { gods: "random" }));
  });

  it("places both workers of a side, then the next side, then play starts with the first seat", () => {
    let s = { ...startGame(2, 3), first: 1, turn: 1 };
    s = act(s, { type: "place", cell: C("C3") });
    expect(s.turn).toBe(1);
    expect(act(s, { type: "place", cell: C("C3") })).toBe(s); // occupied
    s = act(s, { type: "place", cell: C("B2") });
    expect(s.turn).toBe(0);
    s = act(s, { type: "place", cell: C("D4") });
    s = act(s, { type: "place", cell: C("E5") });
    expect(s.phase).toBe("play");
    expect(s.turn).toBe(1);
  });

  it("4 players are two teams that alternate (seats 0+2 vs 1+3)", () => {
    const s = setup(["A1", "B1", "D5", "E5"], { players: 4 });
    expect(s.workers.map((w) => w.side)).toEqual([0, 0, 1, 1]);
    expect([0, 1, 2, 3].map((seat) => sideOf(s, seat))).toEqual([0, 1, 0, 1]);
    let t = move(s, 0, "A2");
    t = build(t, 0, "A3");
    expect(t.turn).toBe(1);
    t = move(t, 2, "D4");
    t = build(t, 2, "D3");
    expect(t.turn).toBe(2);
    // seat 2 moves team 0's workers
    expect(getValidMoves(t, 2).some((a) => a.type === "move" && a.worker === 1)).toBe(true);
  });
});

describe("move and build", () => {
  it("climbs at most one level, drops any number, never onto domes or workers", () => {
    const s = setup(["C3", "A1", "E5", "C4"], { heights: { C3: 1, B3: 3, D3: 2, B2: 0, D2: 2 }, domes: ["C2"] });
    expect(moveTargets(s, 0)).toEqual(["B2", "B4", "D2", "D3", "D4"]);
  });

  it("builds next to the worker that moved: level 1 → 2 → 3 → dome", () => {
    let s = setup(["C3", "A1", "E5", "E4"], { heights: { B3: 3 } });
    s = move(s, 0, "C2");
    const opts = buildOptions(s);
    expect(opts.every((b) => b.worker === 0)).toBe(true);
    expect(opts.find((b) => b.cell === C("B3"))?.dome).toBe(true);
    expect(opts.find((b) => b.cell === C("C3"))?.dome).toBe(false);
    s = build(s, 0, "B3", true);
    expect(s.domes[C("B3")]).toBe(true);
    expect(s.supply.dome).toBe(SUPPLY_START.dome - 1);
    expect(s.turn).toBe(1);
  });

  it("moving up onto level 3 wins at once; moving across level 3 does not", () => {
    const s = setup(["C3", "A1", "E5", "E4"], { heights: { C3: 2, D3: 3 } });
    const won = move(s, 0, "D3");
    expect(won.phase).toBe("gameOver");
    expect(won.winnerSide).toBe(0);
    expect(won.winReason).toBe("climb");
    expect(computeRankings(won).map((r) => [r.seat, r.rank])).toEqual([[0, 1], [1, 2]]);

    const flat = setup(["C3", "A1", "E5", "E4"], { heights: { C3: 3, D3: 3 } });
    expect(move(flat, 0, "D3").phase).toBe("play");
  });

  it("a move that would leave nothing to build is not offered", () => {
    // Apollo swapping into the domed corner: the rival takes his old cell, so there is nowhere to build
    const s = setup(["C2", "E5", "B1", "A5"], { gods: ["apollo", null], domes: ["A1", "A2", "B2", "C1"] });
    expect(moveOptions(s, 0).some((m) => m.to === C("B1"))).toBe(true);
    const moves = getValidMoves(s, 0).filter((a) => a.type === "move" && a.worker === 0).map((a) => cellName((a as { to: number }).to));
    expect(moves).toContain("C3");
    expect(moves).not.toContain("B1");
  });

  it("a side that cannot finish a turn is out — with two sides that is a loss", () => {
    // seat 1's workers sit in a domed corner
    let s = setup(["C3", "C4", "A1", "B1"], { domes: ["A2", "B2", "C2", "C1"] });
    s = move(s, 0, "D3");
    s = build(s, 0, "E3");
    expect(s.phase).toBe("gameOver");
    expect(s.winnerSide).toBe(0);
    expect(s.winReason).toBe("lastStanding");
    expect(s.eliminated[1]).toBe(true);
  });

  it("with three sides the trapped one leaves and the game goes on", () => {
    let s = setup(["C3", "C4", "A1", "B1", "E5", "E4"], { players: 3, domes: ["A2", "B2", "C2", "C1"] });
    s = move(s, 0, "D3");
    s = build(s, 0, "E2");
    expect(s.eliminated[1]).toBe(true);
    expect(s.phase).toBe("play");
    expect(s.turn).toBe(2);
    expect(s.workers.filter((w) => w.side === 1).every((w) => w.cell === null)).toBe(true);
    // side 2 then wins: ranks 1 (side 2), 2 (side 0, still in), 3 (side 1, out)
    s.heights[C("E4")] = 2;
    s.heights[C("D4")] = 3;
    s = move(s, 5, "D4");
    expect(s.winnerSide).toBe(2);
    expect(computeRankings(s).map((r) => [r.seat, r.rank])).toEqual([[2, 1], [0, 2], [1, 3]]);
  });

  it("a level runs out with its pieces", () => {
    const s = setup(["C3", "A1", "E5", "E4"]);
    s.supply.l1 = 0;
    const t = move(s, 0, "C2");
    expect(buildOptions(t).filter((b) => s.heights[b.cell] === 0)).toHaveLength(0);
  });

  it("rejects stale steps and other seats", () => {
    const s = setup(["C3", "A1", "E5", "E4"]);
    expect(applyAction(s, { type: "move", seat: 0, step: s.step - 1, worker: 0, to: C("C2") })).toBe(s);
    expect(applyAction(s, { type: "move", seat: 1, step: s.step, worker: 2, to: C("D5") })).toBe(s);
    expect(getValidMoves(s, 1)).toEqual([]);
  });

  it("↩ undo puts the turn back to its start", () => {
    let s = setup(["C3", "A1", "E5", "E4"]);
    expect(canUndo(s)).toBe(false);
    const before = s.workers.map((w) => w.cell);
    s = move(s, 0, "C2");
    expect(canUndo(s)).toBe(true);
    s = act(s, { type: "undo" });
    expect(s.workers.map((w) => w.cell)).toEqual(before);
    expect(s.ts.stage).toBe("move");
    expect(s.turn).toBe(0);
  });

  it("a timeout finishes the turn with a legal move and build", () => {
    const s = setup(["C3", "A1", "E5", "E4"]);
    const t = act(s, { type: "timeout" });
    expect(t.turn).toBe(1);
    expect(t.turnCount).toBe(1);
    expect(t.heights.reduce((a, b) => a + b, 0)).toBe(1);
    expect(act(s, { type: "timeout" })).toEqual(t); // deterministic
  });

  it("rejects stale state-sync snapshots", () => {
    const s = setup(["C3", "A1", "E5", "E4"]);
    const t = move(s, 0, "C2");
    expect(isStateSyncStale(t, s)).toBe(true);
    expect(isStateSyncStale(s, t)).toBe(false);
    expect(isStateSyncStale(null, s)).toBe(false);
  });
});

describe("gods", () => {
  it("Apollo swaps with a rival worker", () => {
    let s = setup(["C3", "A1", "C4", "E5"], { gods: ["apollo", null] });
    s = move(s, 0, "C4");
    expect(workerAt(s, C("C4"))?.id).toBe(0);
    expect(workerAt(s, C("C3"))?.id).toBe(2);
  });

  it("Minotaur pushes a rival straight back, only into a free undomed cell", () => {
    let s = setup(["C3", "A1", "C4", "E1"], { gods: ["minotaur", null] });
    expect(moveTargets(s, 0)).toContain("C4");
    s = move(s, 0, "C4");
    expect(workerAt(s, C("C5"))?.id).toBe(2);
    const blocked = setup(["C3", "A1", "C4", "E1"], { gods: ["minotaur", null], domes: ["C5"] });
    expect(moveTargets(blocked, 0)).not.toContain("C4");
  });

  it("Artemis may move again, but not back where she started", () => {
    let s = setup(["C3", "A1", "E5", "E4"], { gods: ["artemis", null] });
    s = move(s, 0, "C2");
    expect(s.ts.stage).toBe("move2");
    expect(moveTargets(s, 0)).not.toContain("C3");
    expect(moveOptions(s, 1)).toEqual([]);
    s = move(s, 0, "C1");
    expect(s.ts.stage).toBe("build");
    const skipped = act(move(setup(["C3", "A1", "E5", "E4"], { gods: ["artemis", null] }), 0, "C2"), { type: "skip" });
    expect(skipped.ts.stage).toBe("build");
  });

  it("Athena climbing stops rivals from climbing on their next turn", () => {
    let s = setup(["C3", "A1", "E5", "E4"], { gods: ["athena", null], heights: { C2: 1, D5: 1 } });
    s = move(s, 0, "C2");
    s = build(s, 0, "B1");
    expect(s.athena).toBe(0);
    expect(moveTargets(s, 2)).not.toContain("D5");
    s = move(s, 2, "D4");
    s = build(s, 2, "D3");
    expect(s.athena).toBe(null);
  });

  it("Atlas can dome a ground cell", () => {
    let s = setup(["C3", "A1", "E5", "E4"], { gods: ["atlas", null] });
    s = move(s, 0, "C2");
    expect(buildOptions(s).some((b) => b.cell === C("C1") && b.dome)).toBe(true);
    s = build(s, 0, "C1", true);
    expect(s.domes[C("C1")]).toBe(true);
    expect(s.heights[C("C1")]).toBe(0);
  });

  it("Demeter builds twice, never on the same cell; she may stop after one", () => {
    let s = setup(["C3", "A1", "E5", "E4"], { gods: ["demeter", null] });
    s = move(s, 0, "C2");
    s = build(s, 0, "C1");
    expect(s.ts.stage).toBe("build2");
    expect(buildOptions(s).some((b) => b.cell === C("C1"))).toBe(false);
    const two = build(s, 0, "B1");
    expect(two.heights[C("B1")]).toBe(1);
    expect(two.turn).toBe(1);
    expect(act(s, { type: "skip" }).turn).toBe(1);
  });

  it("Hephaestus adds a block on the same cell, never a dome", () => {
    let s = setup(["C3", "A1", "E5", "E4"], { gods: ["hephaestus", null], heights: { B1: 2 } });
    s = move(s, 0, "C2");
    s = build(s, 0, "C1");
    expect(buildOptions(s).map((b) => [cellName(b.cell), b.dome])).toEqual([["C1", false]]);
    s = build(s, 0, "C1");
    expect(s.heights[C("C1")]).toBe(2);
    // building level 3 leaves only a dome — no second build
    let t = setup(["C3", "A1", "E5", "E4"], { gods: ["hephaestus", null], heights: { B1: 2 } });
    t = move(t, 0, "C2");
    t = build(t, 0, "B1");
    expect(t.turn).toBe(1);
  });

  it("Hermes walks both workers along the same level, then either builds", () => {
    let s = setup(["A1", "E1", "E5", "A5"], { gods: ["hermes", null], heights: { B1: 1 } });
    expect(hermesReach(s, 0)).not.toContain(C("B1"));
    expect(hermesReach(s, 0)).toContain(C("C1"));
    s = act(s, { type: "hermes", to: [C("C1"), C("E3")] });
    expect(s.workers[0].cell).toBe(C("C1"));
    expect(s.workers[1].cell).toBe(C("E3"));
    const builders = new Set(buildOptions(s).map((b) => b.worker));
    expect([...builders].sort()).toEqual([0, 1]);
  });

  it("Pan also wins by dropping two levels", () => {
    const s = setup(["C3", "A1", "E5", "E4"], { gods: ["pan", null], heights: { C3: 2 } });
    const t = move(s, 0, "C2");
    expect(t.winnerSide).toBe(0);
    expect(t.winReason).toBe("pan");
  });

  it("Prometheus may build first, then must not climb", () => {
    let s = setup(["C3", "A1", "E5", "E4"], { gods: ["prometheus", null], heights: { C2: 1 } });
    expect(buildOptions(s).length).toBeGreaterThan(0);
    s = build(s, 0, "D3");
    expect(s.ts.prebuilt).toBe(true);
    expect(moveTargets(s, 0)).not.toContain("C2");
    expect(moveOptions(s, 1)).toEqual([]);
    s = move(s, 0, "B3");
    s = build(s, 0, "B2");
    expect(s.turn).toBe(1);
    expect(s.heights[C("D3")]).toBe(1);
  });

  it("draft offers one more god than sides; the last to play picks first", () => {
    let s = startGame(2, 9, { gods: "draft" });
    expect(s.phase).toBe("draft");
    expect(s.draft!.offer).toHaveLength(3);
    const lastSide = sideOf(s, (s.first + 1) % 2);
    expect(sideOf(s, s.turn)).toBe(lastSide);
    s = act(s, { type: "pick", god: s.draft!.offer[0] });
    s = act(s, { type: "pick", god: s.draft!.offer[1] });
    expect(s.phase).toBe("place");
    expect(s.gods.every(Boolean)).toBe(true);
    expect(new Set(s.gods).size).toBe(2);
    expect(s.turn).toBe(s.first);
  });

  it("random mode deals different gods", () => {
    const s = startGame(3, 11, { gods: "random" });
    expect(new Set(s.gods).size).toBe(3);
  });
});

describe("bots", () => {
  it("only the seat on turn has moves, and bots always send legal ones", () => {
    const s = setup(["C3", "A1", "E5", "E4"]);
    expect(getValidMoves(s, 1)).toEqual([]);
    expect(chooseBotAction(s, 1, 5)).toBe(null);
    const rng = seededRng(3);
    for (const lv of [1, 5, 10]) {
      const a = chooseBotAction(s, 0, lv, rng)!;
      expect(applyAction(s, a)).not.toBe(s);
    }
  });

  it("finishes all-bot games for every table and god mode", () => {
    const cases: [number[], Partial<SantoriniOptions>][] = [
      [[5, 5], {}],
      [[3, 8], { gods: "random" }],
      [[6, 6, 6], { gods: "random" }],
      [[4, 4, 4, 4], { gods: "draft" }],
    ];
    for (const [levels, opts] of cases) {
      for (let seed = 1; seed <= 3; seed++) {
        const { state } = playOut(levels, seed, opts);
        expect(state.phase).toBe("gameOver");
        expect(state.winnerSide).not.toBe(null);
      }
    }
  });

  it("Lv.10 beats Lv.1 and the levels get deeper", () => {
    let wins = 0;
    for (let seed = 1; seed <= 6; seed++) if (playOut([1, 10], seed).state.winnerSide === 1) wins++;
    expect(wins).toBeGreaterThanOrEqual(5);
    expect(levelSpec(1).depth).toBeLessThan(levelSpec(6).depth);
    expect(levelSpec(6).depth).toBeLessThan(levelSpec(10).depth);
  });

  it("takes a winning climb and blocks the rival's", () => {
    const win = setup(["C3", "A1", "E5", "E4"], { heights: { C3: 2, D3: 3 } });
    expect(chooseBotAction(win, 0, 6, seededRng(1))).toMatchObject({ type: "move", worker: 0, to: C("D3") });
    // rival worker on level 2 next to a level 3: the bot walks over and domes it
    let s = setup(["B4", "A1", "E3", "E1"], { heights: { E3: 2, D4: 3 } });
    for (let i = 0; i < 2; i++) s = applyAction(s, chooseBotAction(s, 0, 6, seededRng(2))!);
    expect(s.turn).toBe(1);
    expect(s.domes[C("D4")]).toBe(true);
  });

  it("💡 hint plans a whole turn", () => {
    const s = setup(["C3", "A1", "E5", "E4"]);
    const plan = hintPlan(s)!;
    expect(plan.map((a) => a.type)).toEqual(["move", "build"]);
  });
});

describe("stats and sound", () => {
  it("counts climbs, builds and the win", () => {
    let s = setup(["C3", "A1", "E5", "E4"], { heights: { C2: 1, B2: 2 } });
    s = move(s, 0, "C2");
    s = build(s, 0, "B1");
    s = move(s, 2, "D5");
    s = build(s, 2, "D4");
    s.heights[C("B1")] = 3;
    s = move(s, 0, "B2");
    s = build(s, 0, "A2");
    s = move(s, 2, "C5");
    s = build(s, 2, "B5");
    s = move(s, 0, "B1");
    expect(s.winnerSide).toBe(0);
    const d = santoriniStatDetails(s, 0, 1);
    expect(d.climbs).toBe(3);
    expect(d.builds).toBe(2);
    expect(d.gamesWon).toBe(1);
    expect(d.maxHeight).toBe(3);
  });

  it("emits a cue per step", () => {
    const s = setup(["C3", "A1", "E5", "E4"]);
    const t = move(s, 0, "C2");
    expect(santoriniSoundCues(s, t)).toContain("step");
    const u = build(t, 0, "C1");
    expect(santoriniSoundCues(t, u).some((c) => c === "build" || (typeof c === "object" && c.name === "build"))).toBe(true);
  });
});
