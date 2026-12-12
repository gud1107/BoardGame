import { describe, expect, it } from "vitest";
import {
  applyAction,
  autoMoves,
  boardScore,
  CELLS,
  computeRankings,
  deadEnds,
  E,
  emptyCells,
  LANDMARK_COUNT,
  linked,
  mapView,
  maskOf,
  movesLegal,
  movesNeeded,
  N,
  networks,
  opensOrderAt,
  orderPoints,
  pendingSeats,
  rotateMask,
  S,
  scoreOf,
  SIZE,
  startGame,
  TUNING,
  W,
  withMoves,
  type Cell,
  type GameState,
  type Move,
  type Shape,
} from "./engine";
import { chooseBotAction, decideMoves } from "./bot";
import { alleySecure } from "./secure";
import { alleyMapStats } from "./stats";
import { playOut } from "./selfPlay";
import { alleySoundCuesFor } from "./alleyMapSound";

const at = (r: number, c: number) => r * SIZE + c;
const blank = (): Cell[] => Array(CELLS).fill(null);
const road = (shape: Shape, rot: number): Cell => ({ t: "road", shape, rot, mask: maskOf(shape, rot), round: 1 });
const place = (s: GameState, seat: number, moves: Move[]) => applyAction(s, { type: "PLACE", seat, stage: s.stage, moves });
/** Draws the round's dice with the fallback drawing for every seat. */
const autoRound = (s: GameState) => {
  let x = s;
  for (const seat of pendingSeats(s)) x = place(x, seat, autoMoves(x, seat));
  return x;
};

describe("road maths", () => {
  it("rotates side masks clockwise", () => {
    expect(rotateMask(N, 1)).toBe(E);
    expect(rotateMask(N | E, 1)).toBe(E | S);
    expect(rotateMask(N | E, 3)).toBe(W | N);
    expect(maskOf("straight", 1)).toBe(E | W);
    expect(maskOf("cross", 2)).toBe(15);
  });

  it("dead ends: map edge, empty cell, blank side of a road; landmarks and matching roads close them", () => {
    const b = blank();
    b[at(0, 0)] = road("straight", 0); // N–S at the top-left: north leaves the map, south faces empty
    let ends = deadEnds(b);
    expect(ends.map((d) => d.kind).sort()).toEqual(["edge", "empty"]);
    b[at(1, 0)] = road("straight", 1); // E–W: no north side → the road above is blocked, west leaves the map
    ends = deadEnds(b);
    expect(ends.filter((d) => d.kind === "blocked")).toHaveLength(1);
    const c = blank();
    c[at(2, 2)] = { t: "lm", id: 0 };
    c[at(2, 3)] = road("gate", 3); // opens west into the landmark, gate closes it
    expect(deadEnds(c)).toEqual([]);
  });

  it("networks join roads side to side and through landmarks", () => {
    const b = blank();
    b[at(2, 1)] = { t: "lm", id: 0 };
    b[at(2, 2)] = road("straight", 1);
    b[at(2, 3)] = road("straight", 1);
    b[at(2, 4)] = { t: "lm", id: 1 };
    b[at(3, 4)] = road("straight", 0); // touches 🏫 from below
    const nets = networks(b);
    expect(nets).toHaveLength(1);
    expect(nets[0].landmarks.sort()).toEqual([0, 1]);
    expect(nets[0].roads).toBe(3);
    expect(linked(b, 0, 1)).toBe(true);
    // a road whose blank side faces the landmark does not join
    const c = blank();
    c[at(2, 1)] = { t: "lm", id: 0 };
    c[at(2, 2)] = road("straight", 0);
    expect(networks(c)[0].landmarks).toEqual([]);
  });

  it("scores links by landmark count, minus dead ends", () => {
    const b = blank();
    b[at(2, 1)] = { t: "lm", id: 0 };
    b[at(2, 2)] = road("straight", 1);
    b[at(2, 3)] = { t: "lm", id: 1 };
    expect(boardScore(b).link).toBe(3);
    expect(boardScore(b).dead).toBe(0);
    b[at(5, 5)] = road("corner", 0);
    const sc = boardScore(b, 4);
    expect(sc.dead).toBe(2);
    expect(sc.total).toBe(3 + 4 - 2);
  });
});

describe("setup and rounds", () => {
  it("same landmarks on every map, none in a corner or touching, two orders open", () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = startGame(3, seed);
      expect(s.landmarks).toHaveLength(LANDMARK_COUNT);
      for (const b of s.boards) expect(b.filter((x) => x?.t === "lm")).toHaveLength(LANDMARK_COUNT);
      for (const c of s.landmarks) expect([0, SIZE - 1, CELLS - SIZE, CELLS - 1]).not.toContain(c);
      for (const a of s.landmarks)
        for (const b of s.landmarks) if (a !== b) expect(Math.max(Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE)), Math.abs((a % SIZE) - (b % SIZE)))).toBeGreaterThan(1);
      expect(s.orders).toHaveLength(TUNING.ordersAtStart);
      expect(s.dice).toHaveLength(2);
    }
    expect(startGame(2, 7)).toEqual(startGame(2, 7));
    expect(startGame(1, 3, { rounds: 7 as never, placeSeconds: 99 as never }).options).toEqual({ rounds: 12, placeSeconds: 45 });
  });

  it("moves must use both dice on distinct empty cells", () => {
    const s = startGame(2, 11);
    const free = emptyCells(s.boards[0]);
    expect(movesNeeded(s, 0)).toBe(2);
    expect(movesLegal(s, 0, [{ die: 0, cell: free[0], rot: 0 }])).toBe(false);
    expect(movesLegal(s, 0, [{ die: 0, cell: free[0], rot: 0 }, { die: 0, cell: free[1], rot: 0 }])).toBe(false);
    expect(movesLegal(s, 0, [{ die: 0, cell: free[0], rot: 0 }, { die: 1, cell: free[0], rot: 0 }])).toBe(false);
    expect(movesLegal(s, 0, [{ die: 0, cell: s.landmarks[0], rot: 0 }, { die: 1, cell: free[0], rot: 0 }])).toBe(false);
    expect(movesLegal(s, 0, [{ die: 0, cell: free[0], rot: 4 }, { die: 1, cell: free[1], rot: 0 }])).toBe(false);
    expect(movesLegal(s, 0, [{ die: 1, cell: free[0], rot: 3 }, { die: 0, cell: free[1], rot: 0 }])).toBe(true);
  });

  it("drawings stay secret until everyone has drawn, then resolve together", () => {
    const s = startGame(2, 21);
    const free = emptyCells(s.boards[0]);
    const m: Move[] = [{ die: 0, cell: free[0], rot: 0 }, { die: 1, cell: free[1], rot: 0 }];
    const a = place(s, 0, m);
    expect(a.boards[0][free[0]]).toBeNull();
    expect(a.submitted[0]).toBe(true);
    expect(place(a, 0, m)).toBe(a); // twice is ignored
    expect(mapView(a, 1).pending[0]).toBeNull();
    expect(mapView(a, 0).pending[0]).toEqual(m);
    const b = place(a, 1, m);
    expect(b.round).toBe(2);
    expect(b.boards[0][free[0]]).not.toBeNull();
    expect(b.boards[1][free[1]]).not.toBeNull();
    expect(b.last?.placed[0]).toEqual(m);
    // stale stage is ignored
    expect(applyAction(b, { type: "PLACE", seat: 0, stage: s.stage, moves: m })).toBe(b);
  });

  it("timeout draws for silent seats and counts idle", () => {
    const s = startGame(3, 5);
    const a = place(s, 0, autoMoves(s, 0));
    const b = applyAction(a, { type: "TIMEOUT", stage: a.stage });
    expect(b.round).toBe(2);
    expect(b.idleStreak).toEqual([0, 1, 1]);
    expect(b.last?.auto).toEqual([1, 2]);
    expect(b.boards[1].filter((x) => x?.t === "road")).toHaveLength(2);
  });

  it("orders: first round to link pays 4 to everyone that round, later pays 1", () => {
    let s = startGame(2, 9);
    const o = s.orders[0];
    // hand-link the order on seat 0 only by rigging the board
    const rig = (st: GameState, seat: number) => {
      const b = [...st.boards[seat]];
      const path = bfsPath(b, st.landmarks[o.a], st.landmarks[o.b]);
      for (let i = 1; i < path.length - 1; i++) b[path[i]] = road("cross", 0);
      return { ...st, boards: st.boards.map((x, i) => (i === seat ? b : x)) };
    };
    s = rig(s, 0);
    s = autoRound(s);
    expect(s.orders[0].claims[0]).toBe(1);
    expect(orderPoints(s, 0)).toBeGreaterThanOrEqual(TUNING.orderFirst);
    if (!s.orders[0].claims[1]) {
      s = rig(s, 1);
      s = autoRound(s);
      expect(s.orders[0].claims[1]).toBe(2);
      expect(s.last?.claims.find((c) => c.seat === 1 && c.order === 0)?.points).toBe(TUNING.orderLater);
    }
  });

  it("opens a new order every 3 rounds", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter(opensOrderAt)).toEqual([4, 7, 10]);
    const { state } = playOut([5, 5], 41);
    expect(state.orders).toHaveLength(TUNING.ordersAtStart + 3);
    const short = playOut([5], 42, { rounds: 9 }).state;
    expect(short.orders).toHaveLength(TUNING.ordersAtStart + 2);
    expect(short.boards[0].filter((x) => x?.t === "road")).toHaveLength(18);
  });
});

/** Shortest cell path between two landmarks through empty cells (test helper). */
function bfsPath(b: Cell[], from: number, to: number): number[] {
  const prev = new Map<number, number>([[from, -1]]);
  const q = [from];
  while (q.length) {
    const c = q.shift()!;
    if (c === to) break;
    const r = Math.floor(c / SIZE);
    const col = c % SIZE;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nr = r + dr;
      const nc = col + dc;
      if (nr < 0 || nc < 0 || nr >= SIZE || nc >= SIZE) continue;
      const n = nr * SIZE + nc;
      if (prev.has(n) || (b[n] && n !== to)) continue;
      prev.set(n, c);
      q.push(n);
    }
  }
  const path: number[] = [];
  for (let c = to; c !== -1; c = prev.get(c)!) path.unshift(c);
  return path;
}

describe("bots, views, secure, stats", () => {
  it("every bot level draws legally", () => {
    for (let level = 1; level <= 10; level++) {
      const s = startGame(2, 100 + level);
      const a = chooseBotAction(s, 0, level, () => 0.5);
      expect(a && a.type === "PLACE" && movesLegal(s, 0, a.moves)).toBe(true);
      expect(applyAction(s, a!)).not.toBe(s);
    }
    const s = startGame(2, 1);
    expect(chooseBotAction(place(s, 0, autoMoves(s, 0)), 0, 5)).toBeNull();
  });

  it("a strong bot links the landmarks a simple map edge would miss", () => {
    const s = startGame(1, 77);
    const moves = decideMoves(s, 0, 10, () => 0.5);
    expect(moves).toHaveLength(2);
    expect(boardScore(withMoves(s.boards[0], s.dice, moves, 1)).dead).toBeLessThanOrEqual(3);
  });

  it("view hides the rng and others' drawings", () => {
    const s = startGame(3, 55);
    const v = mapView(s, 1);
    expect(v.seed).toBe(0);
    expect(v.rng).toBe(0);
    expect(v.viewer).toBe(1);
  });

  it("secure def parses client actions and never accepts TIMEOUT from a client", () => {
    const s = alleySecure.start(2, 3, {});
    expect(alleySecure.clientAction(s, 0, { type: "PLACE", stage: s.stage, moves: [{ die: 0, cell: 1, rot: 0 }] })).toEqual({ type: "PLACE", seat: 0, stage: s.stage, moves: [{ die: 0, cell: 1, rot: 0 }] });
    expect(alleySecure.clientAction(s, 0, { type: "TIMEOUT", stage: s.stage })).toBeNull();
    expect(alleySecure.clientAction(s, 0, { type: "PLACE", stage: s.stage, moves: [{ die: "0", cell: 1, rot: 0 }] })).toBeNull();
    expect(alleySecure.clientAction(s, 0, { type: "PLACE", stage: s.stage, moves: [1, 2, 3] })).toBeNull();
    expect(alleySecure.timeoutAction(s)).toEqual({ type: "TIMEOUT", stage: s.stage });
  });

  it.each([1, 2, 4, 8])("%ip all-bot game finishes with consistent scores and stats", (n) => {
    const levels = Array.from({ length: n }, (_, i) => 1 + ((i * 3) % 10));
    const { state } = playOut(levels, 900 + n);
    expect(state.phase).toBe("ended");
    expect(state.round).toBe(12);
    const ranks = computeRankings(state);
    expect(ranks).toHaveLength(n);
    expect(state.outcome?.winners.length).toBeGreaterThan(0);
    for (let seat = 0; seat < n; seat++) {
      expect(state.boards[seat].filter((x) => x?.t === "road")).toHaveLength(24);
      const st = alleyMapStats(mapView(state, seat), seat);
      expect(st.maxScore).toBe(scoreOf(state, seat).total);
      expect(st.roads).toBe(24);
      expect(st.gamesWon).toBe(n > 1 && state.outcome!.winners.includes(seat) ? 1 : 0);
      expect(st[`wins_${n}p`]).toBe(st.gamesWon);
      expect(st.deadEnds).toBe(deadEnds(state.boards[seat]).length);
    }
  });

  it("sound cues: confirm on my submit, roll on a new round, victory at the end", () => {
    const cues = alleySoundCuesFor(0);
    const s = startGame(2, 4);
    const a = place(s, 0, autoMoves(s, 0));
    expect(cues(s, a)).toContain("confirm");
    const b = place(a, 1, autoMoves(a, 1));
    expect(cues(a, b)).toContain("roll");
    const { state } = playOut([3, 3], 5);
    const before = { ...state, stage: state.stage - 1, last: null, phase: "place" as const };
    expect(cues(before, state)).toContain("victory");
  });
});
