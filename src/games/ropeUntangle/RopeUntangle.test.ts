import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import {
  applyAction,
  applyMove,
  computeRankings,
  crossCount,
  DEFAULT_OPTIONS,
  freeRopes,
  makePuzzle,
  MIN_MS_PER_MOVE,
  moveLegal,
  pendingSeats,
  pinnedRopes,
  replay,
  REVEAL_MS,
  ropeView,
  segCross,
  stageDurationMs,
  startGame,
  targetsFor,
  TIERS,
  type Board,
  type GameState,
  type Layout,
  type Move,
} from "./engine";
import { botHasWork, chooseBotAction, hintMove } from "./bot";
import { playOut } from "./selfPlay";
import { ropeSecure } from "./secure";
import { ropeUntangleStats } from "./stats";
import { ROPE_UNTANGLE_SUITE, ropeSoundCuesFor } from "./ropeUntangleSound";

const B4: Board = { cols: 4, rows: 4, lens: [2, 2, 3] };
/** hole index on a 4-wide board */
const h = (x: number, y: number) => y * 4 + x;

const solveFor = (s: GameState) => s.puzzle.solution;
const submit = (s: GameState, seat: number, moves: Move[], ms: number) => applyAction(s, { type: "SUBMIT", seat, stage: s.stage, moves, ms });

describe("geometry", () => {
  it("detects a proper X crossing and leaves parallels alone", () => {
    expect(segCross(B4, [h(0, 0), h(2, 2)], [h(2, 0), h(0, 2)])).toBe(true);
    expect(segCross(B4, [h(0, 0), h(2, 0)], [h(0, 1), h(2, 1)])).toBe(false);
    expect(segCross(B4, [h(0, 0), h(1, 0)], [h(2, 0), h(3, 0)])).toBe(false);
  });
  it("a rope lying straight over another rope's peg is a crossing", () => {
    expect(segCross(B4, [h(0, 0), h(2, 0)], [h(1, 0), h(1, 2)])).toBe(true);
    expect(segCross(B4, [h(0, 0), h(2, 2)], [h(1, 1), h(3, 1)])).toBe(true);
  });
  it("collinear overlapping ropes cross", () => {
    expect(segCross(B4, [h(0, 0), h(2, 0)], [h(1, 0), h(3, 0)])).toBe(true);
  });
});

describe("move rules", () => {
  // an X: rope 0 (0,0)-(2,2) underneath, rope 1 (2,0)-(0,2) on top, rope 2 off to the side
  const l: Layout = {
    ends: [
      [h(0, 0), h(2, 2)],
      [h(2, 0), h(0, 2)],
      [h(3, 3), h(3, 1)],
    ],
    order: [0, 1, 2],
  };
  const b: Board = { cols: 4, rows: 4, lens: [3, 3, 2] };
  it("a rope under a crossing rope is pinned; the top one is free", () => {
    expect(crossCount(b, l)).toBe(1);
    expect([...pinnedRopes(b, l)]).toEqual([0]);
    expect(moveLegal(b, l, { rope: 0, end: 0, to: h(3, 0) })).toBe(false);
    expect(freeRopes(b, l).has(2)).toBe(true);
  });
  it("targets keep the rope's span and skip occupied holes", () => {
    const t = targetsFor(b, l, 1, 1); // move the (0,2) end of rope 1, other end at (2,0); long = span² 8/9/10
    for (const hole of t) {
      const dx = (hole % 4) - 2;
      const dy = Math.floor(hole / 4) - 0;
      expect([8, 9, 10]).toContain(dx * dx + dy * dy);
      expect([h(0, 0), h(2, 2), h(2, 0), h(3, 3), h(3, 1)]).not.toContain(hole);
    }
    expect(moveLegal(b, l, { rope: 1, end: 1, to: h(2, 2) })).toBe(false); // occupied
  });
  it("a moved rope goes on top of the pile", () => {
    const m: Move = { rope: 2, end: 1, to: h(1, 3) };
    expect(moveLegal(b, l, m)).toBe(true);
    const next = applyMove(l, m);
    expect(next.order).toEqual([0, 1, 2]);
    const m2: Move = { rope: 1, end: 1, to: targetsFor(b, l, 1, 1)[0] };
    expect(applyMove(l, m2).order[2]).toBe(1);
    expect(replay(b, l, [{ rope: 0, end: 0, to: h(3, 0) }])).toBeNull();
  });
});

describe("puzzle generation", () => {
  it("every tier makes solvable, tangled, deterministic puzzles", () => {
    for (let tier = 0; tier < TIERS.length; tier++) {
      for (let g = 0; g < 12; g++) {
        const p = makePuzzle(tier, seededRng(500 + g * 13 + tier));
        expect(p.cross0).toBeGreaterThan(0);
        expect(p.par).toBe(p.solution.length);
        expect(p.par).toBeGreaterThanOrEqual(1);
        expect(p.lens.length).toBe(TIERS[tier].ropes);
        const end = replay(p, p.start, p.solution);
        expect(end).not.toBeNull();
        expect(crossCount(p, end!)).toBe(0);
        expect(makePuzzle(tier, seededRng(500 + g * 13 + tier))).toEqual(p);
      }
    }
  });
  it("later tiers are bigger and need more moves on average", () => {
    const avg = (tier: number) => {
      let sum = 0;
      for (let g = 0; g < 10; g++) sum += makePuzzle(tier, seededRng(900 + g)).par;
      return sum / 10;
    };
    expect(avg(4)).toBeGreaterThan(avg(0) + 2);
  });
});

describe("game flow", () => {
  it("clamps options and opens round 1", () => {
    const s = startGame(3, 7, { rounds: 4 as never, seconds: 33 as never });
    expect(s.options).toEqual(DEFAULT_OPTIONS);
    expect(s.round).toBe(1);
    expect(s.phase).toBe("solve");
    expect(pendingSeats(s)).toEqual([0, 1, 2]);
    expect(stageDurationMs(s)).toBe(DEFAULT_OPTIONS.seconds * 1000);
    expect(startGame(9, 1).seatCount).toBe(8);
  });

  it("ranks solvers by time, adds the clean bonus, half point for a big dent", () => {
    let s = startGame(3, 42, { rounds: 3 });
    const sol = solveFor(s);
    s = submit(s, 1, sol, 20_000);
    s = submit(s, 0, sol, 9_000);
    // seat 2 untangles part way: find a prefix that leaves ≤ half the crossings, else submits nothing useful
    const half = sol.slice(0, sol.length - 1);
    const left = crossCount(s.puzzle, replay(s.puzzle, s.puzzle.start, half)!);
    s = submit(s, 2, half, 30_000);
    expect(s.phase).toBe("reveal");
    const rows = s.history[0].rows;
    expect(rows[0].place).toBe(1);
    expect(rows[1].place).toBe(2);
    expect(rows[2].place).toBe(0);
    expect(rows[0].points).toBe(5 + 2);
    expect(rows[1].points).toBe(4 + 2);
    expect(rows[2].points).toBe(left * 2 <= s.history[0].cross0 && half.length > 0 ? 1 : 0);
    expect(rows[2].ms).toBe(stageDurationMs({ ...s, phase: "solve" }));
  });

  it("equal time and moves share the place", () => {
    let s = startGame(2, 5, { rounds: 3 });
    const sol = solveFor(s);
    s = submit(s, 0, sol, 10_000);
    s = submit(s, 1, sol, 10_000);
    expect(s.history[0].rows.map((r) => r.place)).toEqual([1, 1]);
  });

  it("clamps impossible solve times up to a plausible minimum", () => {
    let s = startGame(1, 11, { rounds: 3 });
    const sol = solveFor(s);
    s = submit(s, 0, sol, 0);
    expect(s.history[0].rows[0].ms).toBe(sol.length * MIN_MS_PER_MOVE);
  });

  it("rejects illegal moves, wrong stage and double submits", () => {
    const s = startGame(2, 3, { rounds: 3 });
    const pinned = [...pinnedRopes(s.puzzle, s.puzzle.start)][0];
    if (pinned !== undefined) expect(submit(s, 0, [{ rope: pinned, end: 0, to: 0 }], 1000)).toBe(s);
    expect(submit(s, 0, [{ rope: 99, end: 0, to: 0 }], 1000)).toBe(s);
    expect(applyAction(s, { type: "SUBMIT", seat: 0, stage: s.stage + 1, moves: [], ms: 1 })).toBe(s);
    const once = submit(s, 0, [], 1000);
    expect(once).not.toBe(s);
    expect(submit(once, 0, [], 1000)).toBe(once);
    expect(applyAction(s, { type: "SUBMIT", seat: 0, stage: s.stage, moves: [], ms: Number.NaN })).toBe(s);
  });

  it("timeout marks silent seats idle, reveal times out into the next round, last round ends", () => {
    let s = startGame(2, 8, { rounds: 3 });
    s = submit(s, 0, solveFor(s), 5000);
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.phase).toBe("reveal");
    expect(s.idleStreak).toEqual([0, 1]);
    expect(s.history[0].rows[1].auto).toBe(true);
    expect(stageDurationMs(s)).toBe(REVEAL_MS);
    expect(applyAction(s, { type: "SUBMIT", seat: 1, stage: s.stage, moves: [], ms: 1 })).toBe(s);
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.round).toBe(2);
    expect(s.puzzle.tier).toBe(2);
    for (let r = 2; r <= 3; r++) {
      s = submit(s, 0, solveFor(s), 8000);
      s = submit(s, 1, solveFor(s), 9000);
      if (s.phase === "reveal") s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    }
    expect(s.phase).toBe("ended");
    expect(s.outcome?.winners).toEqual([0]);
    expect(computeRankings(s)[0].seat).toBe(0);
    expect(applyAction(s, { type: "TIMEOUT", stage: s.stage })).toBe(s);
  });

  it("is deterministic for the same seed", () => {
    expect(startGame(4, 77)).toEqual(startGame(4, 77));
    expect(startGame(4, 77).puzzle).not.toEqual(startGame(4, 78).puzzle);
  });
});

describe("views", () => {
  it("hide the seed, the designer solution and other seats' move lists", () => {
    let s = startGame(2, 21);
    s = submit(s, 1, solveFor(s), 7000);
    const v = ropeView(s, 0);
    expect(v.seed).toBe(0);
    expect(v.rng).toBe(0);
    expect(v.viewer).toBe(0);
    expect(v.puzzle.solution).toEqual([]);
    expect(v.subs[1]?.moves).toEqual([]);
    expect(v.subs[1]?.solved).toBe(true);
    const mine = ropeView(s, 1);
    expect(mine.subs[1]?.moves.length).toBe(s.puzzle.par);
  });
});

describe("bot", () => {
  it("always returns a legal submission, only when it has work", () => {
    for (let lv = 1; lv <= 10; lv++) {
      const s = startGame(2, 300 + lv, { rounds: 5 });
      const a = chooseBotAction(s, 1, lv, seededRng(lv));
      expect(a).not.toBeNull();
      expect(applyAction(s, a!)).not.toBe(s);
      const done = applyAction(s, a!);
      expect(botHasWork(done, 1)).toBe(false);
      expect(chooseBotAction(done, 1, lv)).toBeNull();
    }
  });

  it("never reads the designer's solution (same answer on a view without it)", () => {
    const s = startGame(1, 64);
    const a = chooseBotAction(s, 0, 10, seededRng(1));
    const b = chooseBotAction(ropeView(s, 0), 0, 10, seededRng(1));
    expect(b).toEqual(a);
  });

  it("Lv.10 solves more and faster than Lv.1", () => {
    let hi = 0,
      lo = 0,
      hiMs = 0,
      loMs = 0;
    for (let g = 0; g < 16; g++) {
      const s = startGame(1, 1000 + g);
      const r10 = applyAction(s, chooseBotAction(s, 0, 10, seededRng(g))!).history[0].rows[0];
      const r1 = applyAction(s, chooseBotAction(s, 0, 1, seededRng(g))!).history[0].rows[0];
      hi += r10.solved ? 1 : 0;
      lo += r1.solved ? 1 : 0;
      hiMs += r10.ms;
      loMs += r1.ms;
    }
    expect(hi).toBeGreaterThanOrEqual(lo);
    expect(hi).toBeGreaterThanOrEqual(15);
    expect(hiMs).toBeLessThan(loMs);
  });

  it("all-bot games finish", () => {
    const { state } = playOut([10, 5, 1], 4242);
    expect(state.phase).toBe("ended");
    expect(state.history.length).toBe(5);
    const short = playOut([3], 99, { rounds: 3 }).state;
    expect(short.history.length).toBe(3);
  });

  it("💡 hint is a legal first step", () => {
    const s = startGame(1, 55);
    const m = hintMove(s.puzzle, s.puzzle.start, s.puzzle.par);
    expect(m).not.toBeNull();
    expect(moveLegal(s.puzzle, s.puzzle.start, m!)).toBe(true);
  });
});

describe("secure def", () => {
  it("parses client submissions and refuses junk / TIMEOUT", () => {
    const s = startGame(2, 9);
    expect(ropeSecure.clientAction(s, 1, { type: "SUBMIT", stage: 1, moves: [{ rope: 0, end: 1, to: 3 }], ms: 1234 })).toEqual({ type: "SUBMIT", seat: 1, stage: 1, moves: [{ rope: 0, end: 1, to: 3 }], ms: 1234 });
    expect(ropeSecure.clientAction(s, 1, { type: "TIMEOUT", stage: 1 })).toBeNull();
    expect(ropeSecure.clientAction(s, 1, { type: "SUBMIT", stage: 1, moves: [{ rope: "a" }], ms: 1 })).toBeNull();
    expect(ropeSecure.clientAction(s, 1, { type: "SUBMIT", stage: 1, moves: [], ms: "x" })).toBeNull();
    expect(ropeSecure.view(s, 0).puzzle.solution).toEqual([]);
    expect(ropeSecure.pendingBot(s, new Set([1]))).toBe(1);
  });
});

describe("stats + sound", () => {
  it("reports per-game stats from an ended view", () => {
    const { state } = playOut([10, 1], 777, { rounds: 3 });
    const st = ropeUntangleStats(ropeView(state, 0), 0);
    expect(st.solved).toBeGreaterThanOrEqual(0);
    expect(st.maxStars).toBe(state.stars[0]);
    expect(st.wins_2p).toBe(state.outcome!.winners.includes(0) ? 1 : 0);
  });
  it("every cue has a recipe", () => {
    let s = startGame(2, 31, { rounds: 3 });
    const cues = ropeSoundCuesFor(0);
    const after = submit(s, 1, solveFor(s), 4000);
    expect(cues(s, after)).toEqual(["other"]);
    s = submit(after, 0, solveFor(after), 5000);
    expect(cues(after, s)).toEqual(["reveal"]);
    for (const c of ["ui", "invalid", "lift", "drop", "swing", "land", "untie", "loosen", "tighten", "freed", "solved", "other", "start", "reveal", "tick", "victory"]) {
      expect(ROPE_UNTANGLE_SUITE.sfx[c]).toBeDefined();
    }
  });
});
