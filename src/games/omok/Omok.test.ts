import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import {
  applyAction,
  boardAtPly,
  BLACK,
  cellName,
  centerOf,
  colorOf,
  computeRankings,
  currentActor,
  forbiddenPoints,
  getValidMoves,
  isStateSyncStale,
  MAX_DRAW_OFFERS,
  MAX_TAKEBACKS,
  normalizeOptions,
  startGame,
  starPoints,
  stepMs,
  toMove,
  whyIllegal,
  winningPoints,
  WHITE,
  type EngineAction,
  type OmokOptions,
  type OmokState,
  type RuleSet,
} from "./engine";
import { forbiddenKind, greedyMove, makesFive, shapeAt } from "./rules";
import { chooseBotAction, hintMove, levelSpec, scoredStones } from "./bot";
import { playOut } from "./selfPlay";
import { omokStatDetails } from "./stats";
import { omokSoundCues } from "./omokSound";

const COLS = "ABCDEFGHJKLMNOPQRST";
/** "H8" → cell (columns A-T without I left→right, rows bottom→top). */
const C = (name: string, size = 15) => (size - Number(name.slice(1))) * size + COLS.indexOf(name[0]);

/** Board with the given stones (no turn logic) — for pure rule checks. */
function board(stones: { b?: string[]; w?: string[] }, size = 15): number[] {
  const out = new Array(size * size).fill(0);
  for (const n of stones.b ?? []) out[C(n, size)] = BLACK;
  for (const n of stones.w ?? []) out[C(n, size)] = WHITE;
  return out;
}

/** A game in progress with these stones already on the board; `toPlay` decides parity (black first). */
function position(stones: { b?: string[]; w?: string[] }, o: Partial<OmokOptions> & { toPlay?: "b" | "w" } = {}): OmokState {
  const s = startGame(2, 1, { hostColor: "black", ...o });
  const bs = (stones.b ?? []).map((n) => C(n, s.size));
  const ws = (stones.w ?? []).map((n) => C(n, s.size));
  // interleave so the move list has the right parity; pad with far-away filler if counts don't fit
  const toPlay = o.toPlay ?? "b";
  const fill = (k: number) => s.size * s.size - 1 - k * 2;
  let fi = 0;
  while (toPlay === "b" ? bs.length > ws.length : bs.length > ws.length + 1) ws.push(fill(fi++));
  while (toPlay === "b" ? ws.length > bs.length : ws.length >= bs.length) bs.push(fill(fi++));
  const moves: number[] = [];
  for (let i = 0; i < bs.length + ws.length; i++) moves.push(i % 2 === 0 ? bs[i / 2] : ws[(i - 1) / 2]);
  const b = new Array(s.size * s.size).fill(0);
  moves.forEach((m, i) => (b[m] = i % 2 === 0 ? BLACK : WHITE));
  return { ...s, board: b, moves, turn: moves.length % 2 === 0 ? s.black : 1 - s.black };
}

const place = (s: OmokState, cell: number, seat = s.turn): OmokState => applyAction(s, { type: "place", seat, step: s.step, cell });
const play = (s: OmokState, ...names: string[]) => names.reduce((acc, n) => place(acc, C(n, acc.size)), s);

describe("오목 setup", () => {
  it("options normalise with renju · 15 · normal · random as defaults", () => {
    expect(normalizeOptions(undefined)).toEqual({ rule: "renju", size: 15, timer: "normal", hostColor: "random" });
    expect(normalizeOptions({ rule: "korean", size: 19, timer: "blitz", hostColor: "white" })).toEqual({ rule: "korean", size: 19, timer: "blitz", hostColor: "white" });
    expect(normalizeOptions({ rule: "bogus" as RuleSet, size: 13 as 15 })).toMatchObject({ rule: "renju", size: 15 });
  });

  it("host colour: black / white fixed, random follows the seed", () => {
    expect(startGame(2, 5, { hostColor: "black" }).black).toBe(0);
    expect(startGame(2, 5, { hostColor: "white" }).black).toBe(1);
    const seen = new Set(Array.from({ length: 20 }, (_, i) => startGame(2, i, {}).black));
    expect(seen).toEqual(new Set([0, 1]));
    expect(startGame(2, 42, {}).black).toBe(startGame(2, 42, {}).black);
  });

  it("black moves first, empty board, star points and names", () => {
    const s = startGame(2, 1, { hostColor: "white" });
    expect(s.turn).toBe(1);
    expect(toMove(s)).toBe(BLACK);
    expect(s.board.every((v) => v === 0)).toBe(true);
    expect(starPoints(15)).toHaveLength(5);
    expect(starPoints(19)).toHaveLength(9);
    expect(starPoints(15)).toContain(centerOf(15));
    expect(cellName(15, centerOf(15))).toBe("H8");
    expect(cellName(19, centerOf(19))).toBe("K10");
    expect(cellName(15, 0)).toBe("A15");
  });
});

describe("turns and wins", () => {
  it("stones alternate black → white, step guards stale taps", () => {
    let s = startGame(2, 1, { hostColor: "black" });
    s = play(s, "H8");
    expect(s.board[C("H8")]).toBe(BLACK);
    expect(s.turn).toBe(1);
    const stale: EngineAction = { type: "place", seat: 1, step: 0, cell: C("J9") };
    expect(applyAction(s, stale)).toBe(s);
    expect(applyAction(s, { type: "place", seat: 0, step: s.step, cell: C("J9") })).toBe(s); // not my turn
    expect(applyAction(s, { type: "place", seat: 1, step: s.step, cell: C("H8") })).toBe(s); // taken
    s = play(s, "J9");
    expect(s.board[C("J9")]).toBe(WHITE);
    expect(s.moves).toEqual([C("H8"), C("J9")]);
  });

  it("five in a row wins with the line; rankings and post-game guard", () => {
    let s = startGame(2, 1, { hostColor: "white" });
    s = play(s, "D8", "D10", "E8", "E10", "F8", "F10", "G8", "G10", "H8");
    expect(s.phase).toBe("gameOver");
    expect(s.winner).toBe(1); // seat 1 is black
    expect(s.endReason).toBe("five");
    expect(new Set(s.winLine)).toEqual(new Set(["D8", "E8", "F8", "G8", "H8"].map((n) => C(n))));
    expect(computeRankings(s)).toEqual([
      { seat: 1, rank: 1, color: BLACK },
      { seat: 0, rank: 2, color: WHITE },
    ]);
    expect(play(s, "A1")).toBe(s);
  });

  it("diagonal fives count both ways", () => {
    let s = startGame(2, 1, { hostColor: "black" });
    s = play(s, "C3", "A15", "D4", "B15", "E5", "C15", "F6", "D15", "G7");
    expect(s.winner).toBe(0);
    let t = startGame(2, 1, { hostColor: "black" });
    t = play(t, "H3", "A15", "G4", "B15", "F5", "C15", "E6", "D15", "D7");
    expect(t.winner).toBe(0);
  });

  it("overline: renju black no win (and not playable), renju white wins, korean nobody wins, free wins", () => {
    // ●●●_●● on row 8 — filling the gap makes six
    const stones = { b: ["C8", "D8", "E8", "G8", "H8"], w: ["C10", "D10", "E10", "O1", "O3"] };
    expect(whyIllegal(position(stones, { rule: "renju" }), C("F8"))).toBe("overline");
    const k = place(position(stones, { rule: "korean" }), C("F8"));
    expect(k.board[C("F8")]).toBe(BLACK);
    expect(k.phase).toBe("play");
    const f = place(position(stones, { rule: "free" }), C("F8"));
    expect(f.winner).toBe(f.black);
    // white overline under renju wins
    const ws = { w: ["C8", "D8", "E8", "G8", "H8"], b: ["C10", "D10", "E12", "O1", "O3", "M12"] };
    const r = place(position(ws, { rule: "renju", toPlay: "w" }), C("F8"));
    expect(r.winner).toBe(1 - r.black);
  });
});

describe("forbidden points (rulebook §5)", () => {
  // open three across + open three down meeting at H8
  const t33 = { b: ["F8", "G8", "H10", "H9"] };
  it("double three: forbidden for renju black and korean both colours; free allows", () => {
    expect(forbiddenKind(board(t33), 15, C("H8"), BLACK, "renju")).toBe("33");
    expect(forbiddenKind(board(t33), 15, C("H8"), BLACK, "korean")).toBe("33");
    expect(forbiddenKind(board(t33), 15, C("H8"), BLACK, "free")).toBeNull();
    const w33 = { w: t33.b };
    expect(forbiddenKind(board(w33), 15, C("H8"), WHITE, "renju")).toBeNull();
    expect(forbiddenKind(board(w33), 15, C("H8"), WHITE, "korean")).toBe("33");
  });

  it("a three blocked at one end is no three (one real three = legal)", () => {
    const blocked = { b: ["F8", "G8", "H10", "H9"], w: ["E8"] };
    // ○●●[●]_ — the row can't make a straight four with E8 white... unless via J8/K8: E8 white, F G H J K → .XXXX. needs E8 empty
    expect(forbiddenKind(board(blocked), 15, C("H8"), BLACK, "renju")).toBeNull();
  });

  it("split three (●_●●) counts as a three", () => {
    expect(forbiddenKind(board({ b: ["E8", "G8", "H10", "H9"] }), 15, C("H8"), BLACK, "renju")).toBe("33");
  });

  it("double four (two lines) — renju forbidden, korean allowed", () => {
    const t44 = { b: ["E8", "F8", "G8", "H11", "H10", "H9"], w: ["D8", "H12"] };
    expect(forbiddenKind(board(t44), 15, C("H8"), BLACK, "renju")).toBe("44");
    expect(forbiddenKind(board(t44), 15, C("H8"), BLACK, "korean")).toBeNull();
  });

  it("double four in ONE line (●_●●●_●) is forbidden for renju black", () => {
    // C _ E [F] G _ J: D makes C-G five, H makes E-J five → two fours in one line
    const b = board({ b: ["C8", "E8", "G8", "J8"] });
    expect(forbiddenKind(b, 15, C("F8"), BLACK, "renju")).toBe("44");
    expect(forbiddenKind(b, 15, C("F8"), BLACK, "korean")).toBeNull();
  });

  it("a five always wins, even if it is also 3-3 / 4-4", () => {
    const s = position({ b: ["D8", "E8", "F8", "G8", "H10", "H9", "H11"], w: ["A1", "A3", "A5", "A7", "A9", "O1", "O3"] }, { rule: "renju" });
    expect(whyIllegal(s, C("H8"))).toBeNull();
    const done = place(s, C("H8"));
    expect(done.winner).toBe(done.black);
  });

  it("shapeAt counts both threes of a 3-3", () => {
    const b = board({ b: ["F8", "G8", "H10", "H9"] });
    expect(shapeAt(b, 15, C("H8"), BLACK, "renju").threes).toBe(2);
  });

  it("✖ list = forbiddenPoints for the colour to move; getValidMoves skips them", () => {
    const s = position(t33, { rule: "renju" });
    const marks = forbiddenPoints(s).map((x) => x.cell);
    expect(marks).toContain(C("H8"));
    expect(getValidMoves(s, s.turn).some((a) => a.type === "place" && a.cell === C("H8"))).toBe(false);
    expect(place(s, C("H8"))).toBe(s);
    // white's turn under renju: no marks
    expect(forbiddenPoints(position({ b: t33.b, w: ["A1", "A3"] }, { rule: "renju", toPlay: "w" }))).toEqual([]);
  });

  it("winningPoints shows must-block points; a forbidden point is no winning point for renju black", () => {
    const s = position({ b: ["D8", "E8", "F8", "G8"], w: ["C8", "A1", "A3"] }, { toPlay: "w" });
    expect(winningPoints(s, BLACK)).toEqual([C("H8")]);
    const o = position({ b: ["D8", "E8", "F8", "G8", "J8"], w: ["A1", "A3", "A5", "A7"] }, { toPlay: "w" });
    // H8 would make six → not a win for renju black
    expect(winningPoints(o, BLACK)).not.toContain(C("H8"));
  });
});

describe("takeback · draw · resign · timeout", () => {
  function opened(): OmokState {
    let s = startGame(2, 1, { hostColor: "black" });
    s = play(s, "H8", "J9", "G7", "J7");
    return s;
  }

  it("takeback on my own turn removes two stones (rival's reply too)", () => {
    let s = opened(); // black (seat 0) to move
    s = applyAction(s, { type: "offer", seat: 0, step: s.step, kind: "takeback" });
    expect(s.offer?.kind).toBe("takeback");
    expect(currentActor(s)).toBe(1);
    expect(stepMs(s)).toBe(20_000);
    expect(place(s, C("A1"), 0)).toBe(s); // no stones while an offer is pending
    s = applyAction(s, { type: "respond", seat: 1, step: s.step, accept: true });
    expect(s.moves).toEqual([C("H8"), C("J9")]);
    expect(s.turn).toBe(0);
    expect(s.takebacksUsed).toEqual([1, 0]);
  });

  it("takeback right after my stone removes one", () => {
    let s = play(opened(), "F6"); // black just played, white to move
    s = applyAction(s, { type: "offer", seat: 0, step: s.step, kind: "takeback" });
    s = applyAction(s, { type: "respond", seat: 1, step: s.step, accept: true });
    expect(s.moves.length).toBe(4);
    expect(s.board[C("F6")]).toBe(0);
    expect(s.turn).toBe(0);
  });

  it("declined takeback changes nothing but the count; limit of 3", () => {
    let s = opened();
    for (let i = 0; i < MAX_TAKEBACKS; i++) {
      s = applyAction(s, { type: "offer", seat: 0, step: s.step, kind: "takeback" });
      s = applyAction(s, { type: "respond", seat: 1, step: s.step, accept: false });
    }
    expect(s.moves.length).toBe(4);
    const again = applyAction(s, { type: "offer", seat: 0, step: s.step, kind: "takeback" });
    expect(again).toBe(s);
    // a seat with no stone yet can't ask
    const fresh = play(startGame(2, 1, { hostColor: "black" }), "H8");
    expect(applyAction(fresh, { type: "offer", seat: 1, step: fresh.step, kind: "takeback" })).toBe(fresh);
  });

  it("draw offers: only after 10 stones, one per position, max 3; accepted = draw, both rank 1", () => {
    let s = opened();
    expect(applyAction(s, { type: "offer", seat: 0, step: s.step, kind: "draw" })).toBe(s);
    s = play(s, "A1", "A3", "A5", "A7", "A9", "A11");
    s = applyAction(s, { type: "offer", seat: 0, step: s.step, kind: "draw" });
    s = applyAction(s, { type: "respond", seat: 1, step: s.step, accept: false });
    expect(applyAction(s, { type: "offer", seat: 0, step: s.step, kind: "draw" })).toBe(s); // same position
    s = applyAction(s, { type: "offer", seat: 1, step: s.step, kind: "draw" });
    s = applyAction(s, { type: "respond", seat: 0, step: s.step, accept: true });
    expect(s.phase).toBe("gameOver");
    expect(s.endReason).toBe("draw-agreed");
    expect(computeRankings(s).map((r) => r.rank)).toEqual([1, 1]);
    expect(MAX_DRAW_OFFERS).toBe(3);
  });

  it("resign at any time — the other seat wins", () => {
    let s = opened();
    s = applyAction(s, { type: "resign", seat: 1, step: s.step });
    expect(s.winner).toBe(0);
    expect(s.endReason).toBe("resign");
  });

  it("timeout plays a deterministic legal stone; during an offer it declines", () => {
    const s = opened();
    const a = applyAction(s, { type: "timeout", seat: 0, step: s.step });
    const b = applyAction(s, { type: "timeout", seat: 0, step: s.step });
    expect(a.moves.length).toBe(5);
    expect(a.moves).toEqual(b.moves);
    expect(a.log.some((e) => e.kind === "place" && e.auto)).toBe(true);
    expect(applyAction(s, { type: "timeout", seat: 1, step: s.step })).toBe(s); // not the actor
    let o = applyAction(s, { type: "offer", seat: 0, step: s.step, kind: "takeback" });
    o = applyAction(o, { type: "timeout", seat: 1, step: o.step });
    expect(o.offer).toBeNull();
    expect(o.moves.length).toBe(4);
  });

  it("timeout blocks a rival four and never plays a forbidden point", () => {
    const s = position({ b: ["D8", "E8", "F8", "G8"], w: ["C8", "A1", "A3"] }, { toPlay: "w" });
    const t = applyAction(s, { type: "timeout", seat: s.turn, step: s.step });
    expect(t.board[C("H8")]).toBe(WHITE);
    const f = position({ b: ["F8", "G8", "H10", "H9"], w: ["A1", "A3", "A5", "A7"] }, { rule: "renju" });
    for (let i = 0; i < 3; i++) {
      const g = greedyMove([...f.board], 15, BLACK, "renju");
      expect(forbiddenKind([...f.board], 15, g, BLACK, "renju")).toBeNull();
    }
  });

  it("state-sync staleness by seq", () => {
    const s = opened();
    const later = play(s, "A1");
    expect(isStateSyncStale(later, s)).toBe(true);
    expect(isStateSyncStale(s, later)).toBe(false);
    expect(isStateSyncStale(null, s)).toBe(false);
  });

  it("boardAtPly rebuilds the review board", () => {
    const s = opened();
    const b2 = boardAtPly(s, 2);
    expect(b2[C("H8")]).toBe(BLACK);
    expect(b2[C("J9")]).toBe(WHITE);
    expect(b2[C("G7")]).toBe(0);
    expect(boardAtPly(s, 99)).toEqual(s.board);
  });
});

describe("stats and sounds", () => {
  it("logs four / open three / block and tallies them", () => {
    let s = startGame(2, 1, { hostColor: "black" });
    s = play(s, "H8", "A1", "J8"); // ●● two
    s = play(s, "A3", "K8"); // open three
    expect(s.log.at(-1)?.openThree).toBe(true);
    s = play(s, "G8"); // white blocks one end
    s = play(s, "L8"); // four (H J K L, G is white) → closed four
    expect(s.log.at(-1)?.four).toBe(true);
    s = play(s, "M8"); // white blocks
    expect(s.log.at(-1)?.block).toBe(true);
    const det = omokStatDetails(s, 1, 2);
    expect(det.blocks).toBe(1);
    expect(omokStatDetails(s, 0, 1).fours).toBe(1);
  });

  it("sound cues per step", () => {
    const s = startGame(2, 1, { hostColor: "black" });
    expect(omokSoundCues(s, play(s, "H8"))).toEqual(["black"]);
    expect(omokSoundCues(s, s)).toEqual([]);
    const r = applyAction(s, { type: "resign", seat: 0, step: s.step });
    expect(omokSoundCues(s, r)).toEqual(["resign", "victory"]);
  });

  it("win stats: colour, short win, gamesWon", () => {
    let s = startGame(2, 1, { hostColor: "black" });
    s = play(s, "D8", "D10", "E8", "E10", "F8", "F10", "G8", "G10", "H8");
    const d = omokStatDetails(s, 0, 1);
    expect(d).toMatchObject({ gamesWon: 1, blackWins: 1, fiveWins: 1, shortWins: 1, gamesBlack: 1, stones: 5 });
    expect(omokStatDetails(s, 1, 2)).toMatchObject({ gamesWon: 0, gamesWhite: 1 });
  });
});

describe("bots", () => {
  it("level spec ladder", () => {
    expect(levelSpec(1).depth).toBe(0);
    expect(levelSpec(6).depth).toBe(2);
    expect(levelSpec(10).depth).toBeGreaterThan(levelSpec(8).depth);
    expect(levelSpec(0)).toEqual(levelSpec(1));
    expect(levelSpec(99)).toEqual(levelSpec(10));
  });

  it("opening stone is the centre", () => {
    const s = startGame(2, 1, { hostColor: "black" });
    expect(chooseBotAction(s, 0, 10)).toEqual({ type: "place", seat: 0, step: 0, cell: centerOf(15) });
    expect(chooseBotAction(s, 1, 10)).toBeNull();
  });

  it.each([4, 6, 8, 10])("Lv.%i takes a five and blocks a five", (lv) => {
    const win = position({ b: ["D8", "E8", "F8", "G8"], w: ["C8", "A1", "A3", "A5"] });
    expect(chooseBotAction(win, win.turn, lv, () => 0.5)).toMatchObject({ cell: C("H8") });
    const block = position({ b: ["D8", "E8", "F8", "G8", "N2"], w: ["C8", "A1", "A3", "A5"] }, { toPlay: "w" });
    expect(chooseBotAction(block, block.turn, lv, () => 0.5)).toMatchObject({ cell: C("H8") });
  });

  it("Lv.8+ blocks an open three before it becomes an open four", () => {
    const s = position({ b: ["F8", "G8", "H8"], w: ["A1", "A3"] }, { toPlay: "w" });
    const a = chooseBotAction(s, s.turn, 9, () => 0.5)!;
    expect(a.type).toBe("place");
    expect([C("E8"), C("J8"), C("D8"), C("K8")]).toContain((a as { cell: number }).cell);
  });

  it("VCF: finds a win by continuous fours", () => {
    // two closed threes: first a forcing four on row 6, then H8 makes a double four
    // vertical H9-H11 (H12 white) · row 8 J-L (M8 white) → H8 is a 4-4 (free rule)
    const s = position({ b: ["H9", "H10", "H11", "J8", "K8", "L8"], w: ["H12", "M8", "A1", "A3", "A15", "C15"] }, { rule: "free" });
    const st = scoredStones(s, 8);
    expect(st[0].score).toBeGreaterThan(1_000_000);
    expect(st[0].move).toBe(C("H8"));
  });

  it("never plays a forbidden point (renju black)", () => {
    const s = position({ b: ["F8", "G8", "H10", "H9"], w: ["A1", "A3", "O15", "O13"] }, { rule: "renju" });
    for (const lv of [1, 3, 5, 7, 9]) {
      const a = chooseBotAction(s, s.turn, lv, seededRng(lv)) as { cell: number };
      expect(forbiddenKind([...s.board], 15, a.cell, BLACK, "renju")).toBeNull();
    }
  });

  it("answers offers: takeback yes; draw only when the board is nearly full or lost", () => {
    let s = play(startGame(2, 1, { hostColor: "black" }), "H8", "J9");
    s = applyAction(s, { type: "offer", seat: 0, step: s.step, kind: "takeback" });
    expect(chooseBotAction(s, 1, 5)).toMatchObject({ type: "respond", accept: true });
    let d = play(startGame(2, 1, { hostColor: "black" }), "H8", "J9", "A1", "A3", "A5", "A7", "A9", "A11", "A13", "C1");
    d = applyAction(d, { type: "offer", seat: 0, step: d.step, kind: "draw" });
    expect(chooseBotAction(d, 1, 5)).toMatchObject({ type: "respond", accept: false });
  });

  it("💡 hint is a legal stone", () => {
    const s = play(startGame(2, 1, { hostColor: "black" }), "H8", "J9");
    const h = hintMove(s)!;
    expect(whyIllegal(s, h)).toBeNull();
  });

  it.each(["renju", "korean", "free"] as RuleSet[])("all-bot games finish under %s (15×15 and 19×19)", (rule) => {
    for (const size of [15, 19] as const) {
      const { state } = playOut([5, 6], 3, { rule, size });
      expect(state.phase).toBe("gameOver");
      expect(state.moves.length).toBeGreaterThan(8);
      for (let i = 0; i < state.moves.length; i++) expect(state.board[state.moves[i]]).toBe(i % 2 === 0 ? BLACK : WHITE);
    }
  });

  it("Lv.10 beats Lv.1 both as black and as white", () => {
    let strong = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const { state } = playOut([10, 1], seed, { hostColor: seed % 2 ? "black" : "white" });
      if (state.winner === 0) strong++;
    }
    expect(strong).toBe(4);
  }, 120_000);

  it("Lv.1 vs Lv.10 split by a forced mistake roll (rng 0 → random pick)", () => {
    const s = play(startGame(2, 1, { hostColor: "black" }), "H8", "J9", "G7");
    const a1 = chooseBotAction(s, 1, 1, () => 0) as { cell: number };
    const a10 = chooseBotAction(s, 1, 10, () => 0) as { cell: number };
    expect(a1.cell).not.toBe(a10.cell);
  });

  it("makesFive respects the rule", () => {
    const b = board({ b: ["C8", "D8", "E8", "G8", "H8"] });
    expect(makesFive(b, 15, C("F8"), BLACK, "free")).toBe(true);
    expect(makesFive(b, 15, C("F8"), BLACK, "korean")).toBe(false);
    expect(makesFive(b, 15, C("F8"), BLACK, "renju")).toBe(false);
    expect(colorOf({ black: 1 }, 1)).toBe(BLACK);
  });
});
