import { describe, expect, it } from "vitest";
import {
  applyAction,
  BANNERS,
  bagSizeFor,
  bannersLeft,
  bestMove,
  cellMap,
  completeValue,
  computeFeatures,
  computeRankings,
  distinctRots,
  edgeAt,
  fits,
  HAND_SIZE,
  legalSpots,
  moveToAction,
  openValue,
  payouts,
  pendingSeats,
  startGame,
  TILES,
  TOTAL_TILES,
  type HanyangState,
  type PlacedTile,
} from "./engine";
import { chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";

const P = (kind: PlacedTile["kind"], x: number, y: number, rot = 0, seat = 0, banner?: number): PlacedTile => ({ kind, x, y, rot, seat, ...(banner !== undefined ? { banner: { seat, seg: banner } } : {}) });

describe("한양 성곽 잇기 tiles", () => {
  it("has 67 bag tiles and every segment edge matches its edge letter", () => {
    expect(TOTAL_TILES).toBe(67);
    for (const def of Object.values(TILES)) {
      const covered = def.segs.flatMap((s) => s.edges);
      expect(new Set(covered).size).toBe(covered.length);
      for (const s of def.segs) for (const e of s.edges) expect(def.edges[e]).toBe(s.kind === "wall" ? "W" : "R");
      def.edges.forEach((e, d) => {
        if (e !== "F") expect(covered).toContain(d);
      });
    }
  });

  it("rotates edges clockwise and lists only distinct rotations", () => {
    expect(edgeAt("C1", 0, 0)).toBe("W");
    expect(edgeAt("C1", 1, 1)).toBe("W");
    expect(edgeAt("C1", 2, 2)).toBe("W");
    expect(distinctRots("C4m")).toEqual([0]);
    expect(distinctRots("Rs")).toHaveLength(2);
    expect(distinctRots("C2s")).toHaveLength(2);
    expect(distinctRots("C1")).toHaveLength(4);
  });
});

describe("한양 성곽 잇기 placement and features", () => {
  it("needs a neighbour and matching edges", () => {
    const board = [P("C1rs", 0, 0, 0, -1)];
    const cells = cellMap(board);
    // start tile: N wall, E/W road, S field
    expect(fits(board, cells, "C1", 0, -1, 2)).toBe(true); // its wall faces S onto the start's wall
    expect(fits(board, cells, "C1", 0, -1, 0)).toBe(false);
    expect(fits(board, cells, "Rs", 1, 0, 1)).toBe(true); // E-W road
    expect(fits(board, cells, "Rs", 1, 0, 0)).toBe(false);
    expect(fits(board, cells, "Rs", 5, 5, 1)).toBe(false); // floating
    expect(fits(board, cells, "Rs", 0, 0, 1)).toBe(false); // occupied
  });

  it("closes a two-tile district and pays the top contributor in full, the runner-up half", () => {
    const board = [P("C1rs", 0, 0, 0, -1), P("C1", 0, -1, 2, 1)];
    const fm = computeFeatures(board, 2);
    const wall = fm.features[fm.of[0][0]];
    expect(wall.complete).toBe(true);
    expect(wall.tiles).toHaveLength(2);
    expect(completeValue(wall)).toBe(4);
    expect(wall.contrib).toEqual([0, 1]);
    expect(payouts([3, 1, 1], 10, true)).toEqual([10, 5, 5]);
    expect(payouts([2, 2, 1], 10, true)).toEqual([10, 10, 5]);
    expect(payouts([2, 0, 1], 10, false)).toEqual([10, 0, 0]);
    expect(payouts([0, 0], 10, true)).toEqual([0, 0]);
  });

  it("counts banners as +2 and gives them back when the feature closes", () => {
    const board = [P("C1rs", 0, 0, 0, -1), P("Rs", 1, 0, 1, 0, 0)];
    let fm = computeFeatures(board, 2);
    const road = fm.features[fm.of[1][0]];
    expect(road.contrib[0]).toBe(3);
    expect(road.complete).toBe(false);
    expect(bannersLeft(board, fm, 0)).toBe(BANNERS - 1);
    const closed = [...board, P("R1", 2, 0, 1, 1), P("R1", -1, 0, 3, 1)];
    fm = computeFeatures(closed, 2);
    expect(fm.features[fm.of[1][0]].complete).toBe(true);
    expect(bannersLeft(closed, fm, 0)).toBe(BANNERS);
  });

  it("unfinished features pay less, to the leader only", () => {
    expect(openValue({ kind: "wall", tiles: [0, 1, 2], markets: 1 })).toBe(4);
    expect(openValue({ kind: "road", tiles: [0, 1, 2], markets: 0 })).toBe(1);
    expect(completeValue({ kind: "wall", tiles: [0, 1, 2], markets: 1 })).toBe(8);
  });
});

describe("한양 성곽 잇기 game flow", () => {
  it("deals two tiles each from a bag sized for the table", () => {
    for (const pc of [2, 3, 4, 5]) {
      const s = startGame(pc, 11);
      expect(s.hands.every((h) => h.length === HAND_SIZE)).toBe(true);
      expect(s.bagLeft + pc * HAND_SIZE).toBe(bagSizeFor(pc));
      expect(pendingSeats(s)).toEqual([s.firstSeat]);
    }
  });

  it("rejects stale steps, wrong seats and illegal spots", () => {
    const s = startGame(2, 3);
    const m = bestMove(s, s.turn)!;
    const ok = moveToAction(s, s.turn, m) as Extract<ReturnType<typeof moveToAction>, { type: "place" }>;
    expect(applyAction(s, { ...ok, step: s.step + 1 })).toBe(s);
    expect(applyAction(s, { ...ok, seat: (s.turn + 1) % 2 })).toBe(s);
    expect(applyAction(s, { ...ok, x: 40, y: 40 })).toBe(s);
    const next = applyAction(s, ok);
    expect(next).not.toBe(s);
    expect(next.board).toHaveLength(2);
    expect(next.turn).toBe((s.turn + 1) % 2);
    expect(next.hands[s.turn]).toHaveLength(HAND_SIZE);
  });

  it("timeout lays the best tile for the idle seat", () => {
    const s = startGame(3, 5);
    const next = applyAction(s, { type: "timeout", seat: s.turn, step: s.step });
    expect(next.board).toHaveLength(2);
    expect(next.log.some((e) => e.kind === "timeout")).toBe(true);
  });

  it("every hand tile at the start of a turn has a legal spot", () => {
    let s: HanyangState = startGame(4, 21);
    for (let i = 0; i < 30 && s.phase === "play"; i++) {
      for (const k of s.hands[s.turn]) expect(legalSpots(s.board, k).length).toBeGreaterThan(0);
      s = applyAction(s, chooseBotAction(s, s.turn, 6, () => 0.42)!);
    }
  });

  it("plays out to the end with every tile laid and ranks the seats", () => {
    for (const pc of [2, 5]) {
      const { state } = playOut(Array(pc).fill(5), 77 + pc);
      expect(state.phase).toBe("gameOver");
      expect(state.bagLeft).toBe(0);
      expect(state.hands.every((h) => h.length === 0)).toBe(true);
      const discards = state.log.filter((e) => e.kind === "discard").length;
      expect(state.board.length).toBeGreaterThanOrEqual(bagSizeFor(pc) + 1 - discards - 5);
      const ranks = computeRankings(state);
      expect(ranks[0].rank).toBe(1);
      expect(ranks[0].score).toBe(Math.max(...state.scores));
    }
  });

  it("is deterministic for a seed", () => {
    const a = playOut([4, 7, 9], 123).state;
    const b = playOut([4, 7, 9], 123).state;
    expect(a.scores).toEqual(b.scores);
    expect(a.board).toEqual(b.board);
  });
});
