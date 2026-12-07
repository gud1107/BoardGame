import { describe, expect, it } from "vitest";
import {
  applyAction,
  computeRankings,
  DONE,
  HOME,
  isStateSyncStale,
  legalMoves,
  normalizeOptions,
  readSticks,
  remainingSteps,
  simulateMove,
  startGame,
  yutOdds,
  YUT_VALUES,
  type TileKind,
  type Yut,
  type YutOptions,
  type YutState,
} from "./engine";
import { chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";
import { yutSoundCues } from "./yutPartySound";
import { yutPartyStatDetails } from "./stats";

/** A 2-player state in the move phase with a given pool, pieces placed by hand and no tiles. */
function setup(opts: Partial<YutOptions> = {}, players = 2): YutState {
  const s = startGame(players, 42, { chaos: false, ...opts });
  return { ...s, tiles: [] };
}
function place(s: YutState, side: number, k: number, pos: number, trail: number[]): YutState {
  const ids = s.pieces.filter((p) => p.side === side).map((p) => p.id);
  const pieces = s.pieces.map((p) => (p.id === ids[k] ? { ...p, pos, trail } : p));
  return { ...s, pieces };
}
function withPool(s: YutState, pool: Yut[], turn = 0): YutState {
  return { ...s, phase: "move", turn, pool, throwsOwed: 0 };
}
const edgeTrail = (to: number) => Array.from({ length: to }, (_, i) => i + 1);
const move = (s: YutState, value: Yut, unit: number) => applyAction(s, { type: "move", seat: s.turn, step: s.step, value, unit });

describe("윷판 대소동 throws", () => {
  it("reads the sticks: flats count, all round = 모, the marked stick alone = 빽도", () => {
    expect(readSticks([false, false, false, false], true)).toBe(5);
    expect(readSticks([true, true, true, true], true)).toBe(4);
    expect(readSticks([true, true, true, false], true)).toBe(3);
    expect(readSticks([false, true, false, true], true)).toBe(2);
    expect(readSticks([false, true, false, false], true)).toBe(1);
    expect(readSticks([true, false, false, false], true)).toBe(-1);
    expect(readSticks([true, false, false, false], false)).toBe(1);
  });

  it("odds add up to 1 and 개·걸 are the common results", () => {
    for (const back of [true, false]) {
      const o = yutOdds(back);
      expect(YUT_VALUES.reduce((a, v) => a + o[v], 0)).toBeCloseTo(1, 9);
      expect(o[2]).toBeGreaterThan(o[1]);
      expect(o[3]).toBeGreaterThan(o[4]);
      expect(o[5]).toBeLessThan(0.05);
    }
    expect(yutOdds(false)[-1]).toBe(0);
  });

  it("윷/모 earn another throw; the turn passes once results are spent", () => {
    let s = startGame(2, 1, { chaos: false });
    let guard = 0;
    while (guard++ < 50) {
      const before = s;
      s = applyAction(s, { type: "throw", seat: s.turn, step: s.step });
      const v = s.lastThrow!.value;
      if (v >= 4) {
        expect(s.phase).toBe("throw");
        expect(s.turn).toBe(before.turn);
        return;
      }
      // spend whatever was thrown until the turn passes
      while (s.phase === "move") s = move(s, legalMoves(s)[0].value, legalMoves(s)[0].unit);
    }
    throw new Error("no 윷/모 in 50 throws");
  });
});

describe("윷판 대소동 board", () => {
  it("walks the edge and takes the shortcuts only when it stopped on a corner/centre", () => {
    let s = withPool(setup(), [3]);
    expect(simulateMove(s, 0, 3, HOME)!.end).toBe(3);
    s = withPool(place(setup(), 0, 0, 5, edgeTrail(5)), [1]);
    expect(simulateMove(s, 0, 1, 5)!.end).toBe(20);
    expect(simulateMove(s, 0, 1, 5)!.shortcut).toBe(true);
    s = withPool(place(setup(), 0, 0, 10, edgeTrail(10)), [3]);
    expect(simulateMove(s, 0, 3, 10)!.end).toBe(22);
    s = withPool(place(setup(), 0, 0, 22, [...edgeTrail(10), 25, 26, 22]), [1]);
    expect(simulateMove(s, 0, 1, 22)!.end).toBe(27);
    // passing the centre along the 5→15 diagonal keeps going down it
    s = withPool(place(setup(), 0, 0, 21, [...edgeTrail(5), 20, 21]), [3]);
    expect(simulateMove(s, 0, 3, 21)!.end).toBe(24);
    // a corner passed without stopping is no shortcut
    s = withPool(place(setup(), 0, 0, 4, edgeTrail(4)), [2]);
    expect(simulateMove(s, 0, 2, 4)!.end).toBe(6);
  });

  it("knows how far each piece still has to go", () => {
    expect(remainingSteps(HOME, [])).toBe(20);
    expect(remainingSteps(1, [1])).toBe(19);
    expect(remainingSteps(5, edgeTrail(5))).toBe(11);
    expect(remainingSteps(10, edgeTrail(10))).toBe(6);
    expect(remainingSteps(22, [...edgeTrail(10), 25, 26, 22])).toBe(3);
    expect(remainingSteps(DONE, [])).toBe(0);
  });

  it("pass rule: stopping on 참먹이 waits there, any next result takes it home", () => {
    let s = withPool(place(setup({ finish: "pass" }), 0, 0, 19, edgeTrail(19)), [1, 2]);
    const stop = simulateMove(s, 0, 1, 19)!;
    expect(stop.finished).toBe(false);
    expect(stop.end).toBe(0);
    expect(simulateMove(s, 0, 2, 19)!.finished).toBe(true);
    s = move(s, 1, 19);
    expect(s.pieces[0].pos).toBe(0);
    expect(simulateMove(s, 0, 2, 0)!.finished).toBe(true);
  });

  it("land rule: stopping on 참먹이 is home", () => {
    const s = withPool(place(setup({ finish: "land" }), 0, 0, 19, edgeTrail(19)), [1]);
    expect(simulateMove(s, 0, 1, 19)!.finished).toBe(true);
  });
});

describe("윷판 대소동 stacking, capture, 빽도", () => {
  it("stacks own pieces and moves them together", () => {
    let s = place(place(setup(), 0, 0, 3, edgeTrail(3)), 0, 1, 1, [1]);
    s = withPool(s, [2, 3]);
    const sim = simulateMove(s, 0, 2, 1)!;
    expect(sim.stackIds.length).toBe(1);
    s = move(s, 2, 1);
    expect(s.pieces.filter((p) => p.side === 0 && p.pos === 3).length).toBe(2);
    s = move(s, 3, 3);
    expect(s.pieces.filter((p) => p.side === 0 && p.pos === 6).length).toBe(2);
  });

  it("captures a rival stack, sends it home and earns a throw", () => {
    let s = place(place(setup(), 1, 0, 4, edgeTrail(4)), 1, 1, 4, edgeTrail(4));
    s = withPool(place(s, 0, 0, 2, edgeTrail(2)), [2]);
    s = move(s, 2, 2);
    expect(s.pieces.filter((p) => p.side === 1 && p.pos === HOME).length).toBe(4);
    expect(s.phase).toBe("throw");
    expect(s.turn).toBe(0);
    expect(s.throwsOwed).toBe(1);
  });

  it("빽도 walks back the way it came and can capture", () => {
    let s = place(setup(), 0, 0, 20, [...edgeTrail(5), 20]);
    s = withPool(place(s, 1, 0, 5, edgeTrail(5)), [-1]);
    const sim = simulateMove(s, 0, -1, 20)!;
    expect(sim.end).toBe(5);
    expect(sim.captureIds.length).toBe(1);
    // from the first station it goes back onto 참먹이 and leaves on the next result
    s = withPool(place(setup(), 0, 0, 1, [1]), [-1]);
    expect(simulateMove(s, 0, -1, 1)!.end).toBe(0);
  });

  it("a 빽도 with nothing on the board is void and the turn passes", () => {
    // find a game whose very first throw is 빽도
    for (let seed = 1; seed < 500; seed++) {
      const s = startGame(2, seed, { chaos: false });
      const t = applyAction(s, { type: "throw", seat: 0, step: s.step });
      if (t.lastThrow!.value !== -1) continue;
      expect(t.turn).toBe(1);
      expect(t.phase).toBe("throw");
      expect(t.pool).toEqual([]);
      expect(t.log.some((e) => e.kind === "void" && e.seat === 0)).toBe(true);
      return;
    }
    throw new Error("no opening 빽도 in 500 seeds");
  });

  it("results must be used when possible, are void otherwise", () => {
    const s = withPool(setup(), [-1, 3]);
    // 빽도 is unusable until 걸 puts a piece out
    expect(legalMoves(s).every((m) => m.value === 3)).toBe(true);
    const after = move(s, 3, HOME);
    expect(after.phase).toBe("move");
    expect(legalMoves(after).some((m) => m.value === -1)).toBe(true);
  });
});

describe("윷판 대소동 tiles", () => {
  const tile = (s: YutState, node: number, kind: TileKind): YutState => ({ ...s, options: { ...s.options, chaos: true }, tiles: [{ node, kind }] });

  it("🎁 gives another throw and respawns elsewhere", () => {
    let s = withPool(tile(setup(), 3, "bonus"), [3]);
    s = move(s, 3, HOME);
    expect(s.phase).toBe("throw");
    expect(s.tiles.length).toBe(1);
    expect(s.tiles[0].node).not.toBe(3);
  });

  it("🚀 carries two more stations, 🪤 slides two back", () => {
    let s = withPool(tile(setup(), 3, "rocket"), [3]);
    expect(simulateMove(s, 0, 3, HOME)!.end).toBe(5);
    s = withPool(tile(place(setup(), 0, 0, 4, edgeTrail(4)), 7, "trap"), [3]);
    expect(simulateMove(s, 0, 3, 4)!.end).toBe(5);
  });

  it("🛡️ shields the stack: rivals can't stop on it until it moves", () => {
    let s = withPool(tile(setup(), 3, "shield"), [3]);
    s = move(s, 3, HOME);
    expect(s.pieces[0].shield).toBe(true);
    let r = withPool({ ...s, turn: 1 }, [3], 1);
    expect(simulateMove(r, 1, 3, HOME)).toBeNull();
    r = withPool(r, [2], 1);
    expect(simulateMove(r, 1, 2, HOME)).not.toBeNull();
  });
});

describe("윷판 대소동 flow", () => {
  it("rejects stale steps and other seats", () => {
    const s = startGame(2, 9);
    expect(applyAction(s, { type: "throw", seat: 1, step: s.step })).toBe(s);
    expect(applyAction(s, { type: "throw", seat: 0, step: s.step - 1 })).toBe(s);
    expect(applyAction(s, { type: "throw", seat: 0, step: s.step })).not.toBe(s);
  });

  it("a timeout throws for you, then moves for you", () => {
    let s = startGame(2, 11, { chaos: false });
    s = applyAction(s, { type: "timeout", seat: 0, step: s.step });
    expect(s.log.some((e) => e.kind === "timeout")).toBe(true);
    expect(s.lastThrow).not.toBeNull();
    if (s.phase === "move" && s.turn === 0) {
      const before = s.pool.length;
      s = applyAction(s, { type: "timeout", seat: 0, step: s.step });
      expect(s.pool.length < before || s.turn !== 0 || s.phase === "throw").toBe(true);
    }
  });

  it("team mode: seats 0+2 share one set of pieces and win together", () => {
    const o = normalizeOptions(4, { team: true });
    expect(o.team).toBe(true);
    expect(o.pieces).toBe(4);
    expect(normalizeOptions(3, { team: true }).team).toBe(false);
    const { state } = playOut([6, 6, 6, 6], 77, { team: true });
    expect(state.phase).toBe("gameOver");
    expect(state.pieces.length).toBe(8);
    const ranks = computeRankings(state);
    const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat % 2);
    expect(winners.length).toBe(2);
    expect(winners[0]).toBe(winners[1]);
  });

  it("all-bot games finish for every setup, deterministically", () => {
    const setups: [number[], Partial<YutOptions>][] = [
      [[10, 3], {}],
      [[5, 5, 5], { chaos: false }],
      [[1, 4, 7, 10], { backdo: false, finish: "land" }],
      [[8, 8], { pieces: 2 }],
    ];
    for (const [levels, opts] of setups) {
      const a = playOut(levels, 123, opts);
      const b = playOut(levels, 123, opts);
      expect(a.state.phase).toBe("gameOver");
      expect(a.state.winnerSide).not.toBeNull();
      expect(JSON.stringify(a.state.pieces)).toBe(JSON.stringify(b.state.pieces));
      const winner = a.state.pieces.filter((p) => p.side === a.state.winnerSide);
      expect(winner.every((p) => p.pos === DONE)).toBe(true);
    }
  });

  it("bots only ever choose legal actions", () => {
    let s = startGame(3, 5);
    for (let i = 0; i < 300 && s.phase !== "gameOver"; i++) {
      const a = chooseBotAction(s, s.turn, (i % 10) + 1)!;
      const next = applyAction(s, a);
      expect(next).not.toBe(s);
      s = next;
    }
  });

  it("state-sync staleness, sound cues and stats", () => {
    const s = startGame(2, 8);
    const t = applyAction(s, { type: "throw", seat: 0, step: s.step });
    expect(isStateSyncStale(t, s)).toBe(true);
    expect(isStateSyncStale(s, t)).toBe(false);
    const cues = yutSoundCues(s, t).map((c) => (typeof c === "string" ? c : c.name));
    expect(cues).toContain("throw");
    expect(cues).toContain("result");
    const { state } = playOut([10, 10], 31);
    const ranks = computeRankings(state);
    const d = yutPartyStatDetails(state, ranks[0].seat, 1);
    expect(d.gamesWon).toBe(1);
    expect(d.throws).toBeGreaterThan(0);
    expect(d.maxHome).toBe(state.options.pieces);
  });
});

describe("윷판 대소동 balance (self-play)", () => {
  it("first seat has no big edge in a Lv.10 mirror, and Lv.10 beats Lv.1", () => {
    let first = 0;
    const G = 200;
    for (let g = 0; g < G; g++) if (computeRankings(playOut([10, 10], 9000 + g).state).find((r) => r.seat === 0)!.rank === 1) first++;
    expect(first / G).toBeGreaterThan(0.4);
    expect(first / G).toBeLessThan(0.6);
    let strong = 0;
    for (let g = 0; g < 100; g++) {
      const seat = g % 2;
      const { state } = playOut(seat ? [1, 10] : [10, 1], 9500 + g);
      if (computeRankings(state).find((r) => r.seat === seat)!.rank === 1) strong++;
    }
    expect(strong / 100).toBeGreaterThanOrEqual(0.7);
  }, 120_000);
});
