import { describe, expect, it } from "vitest";
import {
  ABOVE,
  BELOW,
  CELLS,
  DARK,
  LIGHT,
  LINES,
  LV,
  SQUARES,
  TOP,
  applyAction,
  autoMove,
  canTakeback,
  cellAt,
  cellName,
  colorOf,
  computeRankings,
  currentActor,
  freeBalls,
  getValidMoves,
  isStateSyncStale,
  normalizeOptions,
  placeSpots,
  raiseOptions,
  startGame,
  stepMs,
  threatSpots,
  type EngineAction,
  type PyramidState,
} from "./engine";
import { chooseBotAction, hintTurn, scoredTurns } from "./bot";
import { playOut } from "./selfPlay";
import { pyramidStackStatDetails } from "./stats";
import { pyramidStackSoundCues } from "./pyramidStackSound";

const fresh = (opts = {}) => startGame(2, 7, { hostColor: "light", ...opts });
/** applies an action that must be legal */
type ActInput = EngineAction extends infer A ? (A extends EngineAction ? Omit<A, "step" | "seat"> & { seat?: number } : never) : never;
function act(s: PyramidState, a: ActInput): PyramidState {
  const full = { seat: s.turn, step: s.step, ...a } as EngineAction;
  const next = applyAction(s, full);
  expect(next, JSON.stringify(full)).not.toBe(s);
  return next;
}
const place = (s: PyramidState, cell: number) => act(s, { type: "place", cell });
/** builds a position directly (tests only) */
function withBoard(s: PyramidState, light: number[], dark: number[], turn: 0 | 1 = 0): PyramidState {
  const board = new Array(CELLS).fill(0);
  for (const c of light) board[c] = LIGHT;
  for (const c of dark) board[c] = DARK;
  const lightSeat = s.light;
  const reserve: [number, number] = [0, 0];
  reserve[lightSeat] = 15 - light.length;
  reserve[1 - lightSeat] = 15 - dark.length;
  return { ...s, board, reserve, turn };
}
const c0 = (x: number, y: number) => cellAt(0, x, y);
const c1 = (x: number, y: number) => cellAt(1, x, y);

describe("geometry", () => {
  it("has 30 spots on 4 levels with the right supports", () => {
    expect(CELLS).toBe(30);
    expect(LV.filter((l) => l === 0)).toHaveLength(16);
    expect(LV.filter((l) => l === 3)).toHaveLength(1);
    expect(BELOW[c1(0, 0)]).toEqual([c0(0, 0), c0(1, 0), c0(0, 1), c0(1, 1)]);
    expect(BELOW[TOP]).toHaveLength(4);
    expect(ABOVE[c0(1, 1)]).toHaveLength(4);
    expect(ABOVE[c0(0, 0)]).toHaveLength(1);
    expect(SQUARES).toHaveLength(14);
    expect(LINES).toHaveLength(14);
    expect(cellName(c0(0, 0))).toBe("1층 A1");
    expect(cellName(TOP)).toBe("꼭대기");
  });
});

describe("setup + options", () => {
  it("normalizes options and assigns light", () => {
    expect(normalizeOptions({ rule: "x" as never, timer: "blitz", hostColor: "dark" })).toEqual({ rule: "classic", timer: "blitz", hostColor: "dark" });
    const s = fresh();
    expect(s.light).toBe(0);
    expect(s.turn).toBe(0);
    expect(s.reserve).toEqual([15, 15]);
    expect(startGame(2, 7, { hostColor: "dark" }).light).toBe(1);
    const seeds = new Set(Array.from({ length: 20 }, (_, i) => startGame(2, i, {}).light));
    expect(seeds.size).toBe(2);
  });
  it("gives the first moves a bonus and the removal step its own clock", () => {
    const s = fresh();
    expect(stepMs(s)).toBe(40_000);
    expect(currentActor(s)).toBe(0);
  });
});

describe("moves", () => {
  it("places only on supported empty spots and alternates", () => {
    let s = fresh();
    expect(placeSpots(s.board)).toHaveLength(16);
    expect(applyAction(s, { type: "place", seat: 0, step: 0, cell: c1(0, 0) })).toBe(s); // unsupported
    expect(applyAction(s, { type: "place", seat: 1, step: 0, cell: 0 })).toBe(s); // not on turn
    s = place(s, 0);
    expect(applyAction(s, { type: "place", seat: 1, step: 0, cell: 1 })).toBe(s); // stale step
    expect(s.turn).toBe(1);
    expect(s.reserve).toEqual([14, 15]);
    expect(applyAction(s, { type: "place", seat: 1, step: s.step, cell: 0 })).toBe(s); // taken
  });

  it("opens an upper spot once four balls (any colours) hold it", () => {
    let s = fresh();
    for (const c of [c0(0, 0), c0(1, 0), c0(1, 1), c0(0, 1)]) s = place(s, c);
    expect(placeSpots(s.board)).toContain(c1(0, 0));
    s = place(s, c1(0, 0));
    expect(s.board[c1(0, 0)]).toBe(LIGHT);
  });

  it("raises a free own ball to a higher spot but never onto a spot it holds", () => {
    // light at 00,10 ; dark at 01,11 ; light 20 free → can go to 1층 00 (held by 00,10,01,11)
    let s = withBoard(fresh(), [c0(0, 0), c0(1, 0), c0(2, 0)], [c0(0, 1), c0(1, 1)], 0);
    const opts = raiseOptions(s.board, LIGHT);
    const from20 = opts.find((o) => o.from === c0(2, 0));
    expect(from20?.to).toEqual([c1(0, 0)]);
    // 00 holds 1층 00 → cannot raise into it
    expect(opts.find((o) => o.from === c0(0, 0))).toBeUndefined();
    s = act(s, { type: "raise", from: c0(2, 0), to: c1(0, 0) });
    expect(s.board[c0(2, 0)]).toBe(0);
    expect(s.board[c1(0, 0)]).toBe(LIGHT);
    expect(s.reserve[0]).toBe(12); // unchanged by the raise
    expect(s.turns.at(-1)?.kind).toBe("raise");
  });

  it("refuses raising a ball that holds something up or to the same level", () => {
    const s = withBoard(fresh(), [c0(0, 0), c0(1, 0), c0(0, 1), c0(1, 1), c1(0, 0), c0(3, 3)], [], 0);
    expect(applyAction(s, { type: "raise", seat: 0, step: s.step, from: c0(0, 0), to: c0(2, 2) })).toBe(s);
    expect(applyAction(s, { type: "raise", seat: 0, step: s.step, from: c0(3, 3), to: c0(2, 2) })).toBe(s);
  });
});

describe("squares and taking back", () => {
  it("a 2×2 of my colour opens the removal step (1 or 2 free balls)", () => {
    let s = withBoard(fresh(), [c0(0, 0), c0(1, 0), c0(0, 1)], [c0(3, 3), c0(3, 2), c0(2, 3)], 0);
    s = place(s, c0(1, 1));
    expect(s.stage).toBe("remove");
    expect(s.turn).toBe(0);
    expect(getValidMoves(s, 0).filter((m) => m.type === "remove")).toHaveLength(4);
    expect(getValidMoves(s, 0).some((m) => m.type === "done")).toBe(true);
    expect(getValidMoves(s, 1)).toEqual([]);
    expect(stepMs(s)).toBe(15_000);
    s = act(s, { type: "remove", cell: c0(1, 1) });
    expect(s.stage).toBe("remove");
    s = act(s, { type: "remove", cell: c0(0, 0) });
    expect(s.stage).toBe("move");
    expect(s.turn).toBe(1);
    expect(s.reserve[0]).toBe(13);
    expect(s.turns.at(-1)?.removed).toEqual([c0(1, 1), c0(0, 0)]);
  });

  it("taking back is optional and only free own balls", () => {
    let s = withBoard(fresh(), [c0(0, 0), c0(1, 0), c0(0, 1)], [c0(3, 3)], 0);
    s = place(s, c0(1, 1));
    expect(applyAction(s, { type: "remove", seat: 0, step: s.step, cell: c0(3, 3) })).toBe(s);
    s = act(s, { type: "done" });
    expect(s.turn).toBe(1);
    expect(s.reserve[0]).toBe(11);
  });

  it("the lines rule also counts a row of 4 on level 1 — classic does not", () => {
    const row = [c0(0, 0), c0(1, 0), c0(2, 0)];
    const classic = place(withBoard(fresh(), row, [c0(0, 3)], 0), c0(3, 0));
    expect(classic.stage).toBe("move");
    const lines = place(withBoard(fresh({ rule: "lines" }), row, [c0(0, 3)], 0), c0(3, 0));
    expect(lines.stage).toBe("remove");
  });

  it("threat spots mark a shape one ball short with a supported hole", () => {
    const s = withBoard(fresh(), [c0(0, 0), c0(1, 0), c0(0, 1)], [c0(3, 3)], 1);
    expect(threatSpots(s.board, LIGHT, "classic")).toEqual([c0(1, 1)]);
    expect(threatSpots(s.board, DARK, "classic")).toEqual([]);
  });
});

describe("end of game", () => {
  it("placing the top ball wins", () => {
    const base = Array.from({ length: 29 }, (_, c) => c);
    const light = base.filter((_, i) => i % 2 === 0);
    const dark = base.filter((_, i) => i % 2 === 1);
    let s = withBoard(fresh(), light, dark, 0);
    s = { ...s, reserve: [1, 1] };
    s = place(s, TOP);
    expect(s.phase).toBe("gameOver");
    expect(s.winner).toBe(0);
    expect(s.endReason).toBe("top");
    expect(computeRankings(s).map((r) => r.rank)).toEqual([1, 2]);
  });

  it("a player who starts a turn with no balls loses", () => {
    let s = fresh();
    s = { ...s, reserve: [5, 1] };
    s = place(s, 0); // light; dark still has 1
    s = place(s, 1); // dark uses its last ball → light to move, dark is out on its next turn
    expect(s.phase).toBe("play");
    s = place(s, 2);
    expect(s.phase).toBe("gameOver");
    expect(s.winner).toBe(0);
    expect(s.endReason).toBe("exhausted");
  });

  it("resign ends at once for the other seat", () => {
    const s = applyAction(fresh(), { type: "resign", seat: 0, step: 0 });
    expect(s.winner).toBe(1);
    expect(s.endReason).toBe("resign");
  });
});

describe("timer, takeback, sync", () => {
  it("timeout plays a deterministic sensible ball (completes a square, then takes back)", () => {
    const s = withBoard(fresh(), [c0(0, 0), c0(1, 0), c0(0, 1)], [c0(3, 3)], 0);
    expect(autoMove(s)).toEqual({ from: null, to: c0(1, 1) });
    const a = applyAction(s, { type: "timeout", seat: 0, step: s.step });
    const b = applyAction(s, { type: "timeout", seat: 0, step: s.step });
    expect(a).toEqual(b);
    expect(a.turn).toBe(1);
    expect(a.turns.at(-1)?.auto).toBe(true);
    expect(a.turns.at(-1)?.removed.length).toBe(2);
  });

  it("timeout blocks the rival's square when it can't make its own", () => {
    const s = withBoard(fresh(), [c0(3, 3)], [c0(0, 0), c0(1, 0), c0(0, 1)], 0);
    expect(autoMove(s)?.to).toBe(c0(1, 1));
  });

  it("takeback: offer → accept restores the requester's last turn start", () => {
    let s = fresh();
    s = place(s, 0);
    s = place(s, 5);
    expect(canTakeback(s, 0)).toBe(true);
    s = act(s, { type: "offer", seat: 0 });
    expect(currentActor(s)).toBe(1);
    s = act(s, { type: "respond", seat: 1, accept: true });
    expect(s.board.every((v) => v === 0)).toBe(true);
    expect(s.turn).toBe(0);
    expect(s.reserve).toEqual([15, 15]);
    expect(s.takebacksUsed[0]).toBe(1);
  });

  it("silence on an offer = decline", () => {
    let s = place(fresh(), 0);
    s = act(s, { type: "offer", seat: 0 });
    s = act(s, { type: "timeout", seat: 1 });
    expect(s.offer).toBeNull();
    expect(s.turn).toBe(1);
  });

  it("state-sync staleness compares seq", () => {
    const a = fresh();
    const b = place(a, 0);
    expect(isStateSyncStale(b, a)).toBe(true);
    expect(isStateSyncStale(a, b)).toBe(false);
    expect(isStateSyncStale(null, a)).toBe(false);
  });
});

describe("bots", () => {
  it("only the actor gets moves; bot actions are always legal", () => {
    let s = fresh();
    expect(getValidMoves(s, 1)).toEqual([]);
    for (let i = 0; i < 12; i++) {
      const seat = currentActor(s)!;
      const a = chooseBotAction(s, seat, (i % 10) + 1, () => 0.37)!;
      expect(a).not.toBeNull();
      const next = applyAction(s, a);
      expect(next).not.toBe(s);
      s = next;
    }
  });

  it("completes its own square and takes balls back", () => {
    let s = withBoard(fresh(), [c0(0, 0), c0(1, 0), c0(0, 1)], [c0(3, 3), c0(2, 3)], 0);
    const a = chooseBotAction(s, 0, 10, () => 0.5)!;
    expect(a).toMatchObject({ type: "place", cell: c0(1, 1) });
    s = applyAction(s, a);
    const r = chooseBotAction(s, 0, 10, () => 0.5)!;
    expect(r.type).toBe("remove");
  });

  it("blocks the rival's square at Lv.4+", () => {
    const s = withBoard(fresh(), [c0(3, 3)], [c0(0, 0), c0(1, 0), c0(0, 1)], 0);
    expect(chooseBotAction(s, 0, 6, () => 0.5)).toMatchObject({ type: "place", cell: c0(1, 1) });
  });

  it("prefers a raise (saving a ball) when nothing else matters", () => {
    const s = withBoard(fresh(), [c0(0, 0), c0(2, 0), c0(3, 3)], [c0(1, 0), c0(0, 1), c0(1, 1)], 0);
    const best = scoredTurns(s, 8, () => 0.5)[0].move;
    expect(best.from).toBeGreaterThanOrEqual(0);
  });

  it("accepts a takeback and gives a 💡 hint", () => {
    let s = place(fresh(), 0);
    s = act(s, { type: "offer", seat: 0 });
    expect(chooseBotAction(s, 1, 5)).toMatchObject({ type: "respond", accept: true });
    expect(hintTurn(place(fresh(), 0))).not.toBeNull();
  });

  it("Lv.1 (forced mistake path) and Lv.10 pick differently", () => {
    const s = withBoard(fresh(), [c0(0, 0), c0(1, 0), c0(0, 1)], [c0(3, 3)], 0);
    const zero = () => 0;
    const lv10 = chooseBotAction(s, 0, 10, zero);
    const lv1 = chooseBotAction(s, 0, 1, zero);
    expect(lv10).toMatchObject({ type: "place", cell: c0(1, 1) });
    expect(lv1).not.toEqual(lv10);
  });

  it("all-bot games finish in both rule sets with a winner and balanced counts", () => {
    for (const rule of ["classic", "lines"] as const)
      for (let seed = 1; seed <= 3; seed++) {
        const { state } = playOut([3, 5], seed, { rule });
        expect(state.phase).toBe("gameOver");
        expect(state.winner).not.toBeNull();
        for (const seat of [0, 1]) {
          const c = colorOf(state, seat);
          expect(state.board.filter((v) => v === c).length + state.reserve[seat]).toBe(15);
        }
        expect(freeBalls(state.board, LIGHT).length).toBeGreaterThanOrEqual(0);
      }
  });

  it("Lv.10 beats Lv.1", () => {
    let wins = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const lvls: [number, number] = seed % 2 ? [10, 1] : [1, 10];
      const { state } = playOut(lvls, seed);
      if (lvls[state.winner!] === 10) wins++;
    }
    expect(wins).toBe(4);
  });
});

describe("stats + sound", () => {
  it("tallies per-seat details and plays cues from the log", () => {
    const { state } = playOut([2, 4], 11);
    const w = state.winner!;
    const d = pyramidStackStatDetails(state, w, 1);
    expect(d.gamesWon).toBe(1);
    expect(d.places).toBeGreaterThan(0);
    expect(d.maxGameLength).toBe(state.turns.length);
    const a = fresh();
    const b = place(a, 0);
    expect(pyramidStackSoundCues(a, b)).toEqual(["light0"]);
    expect(pyramidStackSoundCues(b, b)).toEqual([]);
  });
});
