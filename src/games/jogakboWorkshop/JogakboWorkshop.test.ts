import { describe, expect, it } from "vitest";
import {
  applyAction,
  basketCount,
  BASKET_SIZE,
  canHold,
  COL_BONUS,
  COLOR_BONUS,
  commissionMet,
  computeRankings,
  floorPenalty,
  legalCols,
  pendingSeats,
  ROW_BONUS,
  SIZE,
  startGame,
  sewPoints,
  type Color,
  type JogakboState,
  type Quilt,
} from "./engine";
import { chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";

const empty = (): Quilt => Array.from({ length: SIZE }, () => Array<Color | null>(SIZE).fill(null));
/** a state whose first basket holds exactly `pieces` and everything else is empty */
function rig(s: JogakboState, pieces: Color[]): JogakboState {
  return { ...s, baskets: s.baskets.map((_, i) => (i === 0 ? pieces : [])), center: [] };
}

describe("jogakbo workshop rules", () => {
  it("fills the right number of baskets and starts the first seat", () => {
    for (const n of [2, 3, 4]) {
      const s = startGame(n, 11);
      expect(s.baskets).toHaveLength(basketCount(n));
      for (const b of s.baskets) expect(b).toHaveLength(BASKET_SIZE);
      expect(pendingSeats(s)).toEqual([s.firstSeat]);
      expect(s.commissions).toHaveLength(2);
    }
  });

  it("a filled line waits for the sew, which scores and locks the line for the round", () => {
    let s = startGame(2, 5);
    s = { ...s, baskets: [[0, 0, 1, 2], [3, 3, 3, 4], ...s.baskets.slice(2)] };
    const seat = s.turn;
    s = applyAction(s, { type: "take", seat, step: s.step, source: 0, color: 0, line: 1 });
    expect(s.sewing).toEqual({ line: 1, color: 0 });
    expect(s.center).toEqual([1, 2]);
    expect(s.turn).toBe(seat);
    // a take is not allowed while sewing
    expect(applyAction(s, { type: "take", seat, step: s.step, source: 1, color: 3, line: 2 })).toBe(s);
    s = applyAction(s, { type: "sew", seat, step: s.step, col: 3 });
    const p = s.players[seat];
    expect(p.quilt[1][3]).toBe(0);
    expect(p.score).toBe(1);
    expect(p.sewn[1]).toBe(true);
    expect(canHold(p, 1, 2)).toBe(false);
    expect(s.turn).not.toBe(seat);
    // next seat takes from the tray first → thread (score floors at 0) and starts next round
    const other = s.turn;
    s = applyAction(s, { type: "take", seat: other, step: s.step, source: -1, color: 1, line: 0 });
    expect(s.threadInCenter).toBe(false);
    expect(s.nextFirst).toBe(other);
  });

  it("each colour once per row and per column", () => {
    const q = empty();
    q[0][2] = 1;
    q[3][4] = 1;
    expect(legalCols(q, 0, 1)).toEqual([]);
    expect(legalCols(q, 1, 1)).toEqual([0, 1, 3]);
    expect(legalCols(q, 1, 0)).toEqual([0, 1, 2, 3, 4]);
  });

  it("sew points: 1 + filled neighbours + row/column/colour bonuses", () => {
    const q = empty();
    expect(sewPoints(q, 2, 2, 0).points).toBe(1);
    q[1][2] = 1;
    q[2][1] = 2;
    expect(sewPoints(q, 2, 2, 0).points).toBe(3);
    const r = empty();
    r[0] = [0, 1, 2, 3, null];
    expect(sewPoints(r, 0, 4, 4).points).toBe(1 + 1 + ROW_BONUS);
    const c = empty();
    for (let i = 0; i < 4; i++) c[i][0] = i as Color;
    expect(sewPoints(c, 4, 0, 4).points).toBe(1 + 1 + COL_BONUS);
    const k = empty();
    k[0][0] = 3;
    k[1][1] = 3;
    k[2][2] = 3;
    k[3][3] = 3;
    expect(sewPoints(k, 4, 4, 3).color).toBe(true);
    expect(sewPoints(k, 4, 4, 3).points).toBe(1 + COLOR_BONUS);
  });

  it("overflow drops to the floor and costs points at round end", () => {
    expect(floorPenalty(0)).toBe(0);
    expect(floorPenalty(3)).toBe(4);
    expect(floorPenalty(7)).toBe(14);
    expect(floorPenalty(12)).toBe(14);
    let s = rig(startGame(2, 9), [2, 2, 2, 2]);
    const seat = s.turn;
    s.players[seat].score = 10;
    s = applyAction(s, { type: "take", seat, step: s.step, source: 0, color: 2, line: 1 });
    expect(s.players[seat].floor).toEqual([2, 2]);
    s = applyAction(s, { type: "sew", seat, step: s.step, col: 0 });
    // the round ended: floor scored (1 + 1) on top of the sew's 1 point, next round dealt
    expect(s.players[seat].score).toBe(10 + 1 - 2);
    expect(s.players[seat].floor).toEqual([]);
    expect(s.round).toBe(2);
    expect(s.players[seat].sewn.every((x) => !x)).toBe(true);
  });

  it("commissions check the finished quilt", () => {
    const q = empty();
    q[0][0] = 0;
    q[0][4] = 1;
    q[4][0] = 2;
    expect(commissionMet(q, "corners")).toBe(false);
    q[4][4] = 3;
    expect(commissionMet(q, "corners")).toBe(true);
    for (let i = 0; i < 5; i++) q[i][i] = ((i + 1) % 5) as Color;
    expect(commissionMet(q, "diagonal")).toBe(true);
  });

  it("ignores out-of-turn and stale actions", () => {
    const s = startGame(3, 4);
    const other = (s.turn + 1) % 3;
    const color = s.baskets[0][0];
    expect(applyAction(s, { type: "take", seat: other, step: s.step, source: 0, color, line: -1 })).toBe(s);
    expect(applyAction(s, { type: "take", seat: s.turn, step: s.step - 1, source: 0, color, line: -1 })).toBe(s);
    const next = applyAction(s, { type: "take", seat: s.turn, step: s.step, source: 0, color, line: -1 });
    expect(next).not.toBe(s);
    expect(applyAction(next, { type: "take", seat: s.turn, step: s.step, source: 1, color: next.baskets[1][0], line: -1 })).toBe(next);
  });

  it("a timeout plays the sensible take (and sew) and passes the turn", () => {
    const s = startGame(2, 21);
    const seat = s.turn;
    const next = applyAction(s, { type: "timeout", seat, step: s.step });
    expect(next.turn).not.toBe(seat);
    expect(next.sewing).toBeNull();
    expect(next.log.some((e) => e.kind === "timeout" && e.seat === seat)).toBe(true);
    expect(next.log.some((e) => e.kind === "take" && e.seat === seat)).toBe(true);
  });

  it("bots finish games at every table size; the game ends after a jogakbo row is done", () => {
    for (const n of [2, 3, 4]) {
      for (let g = 0; g < 4; g++) {
        const { state } = playOut(Array.from({ length: n }, (_, i) => 1 + ((i * 3 + g) % 10)), 100 + g * 13 + n);
        expect(state.phase).toBe("gameOver");
        expect(state.round).toBeGreaterThanOrEqual(5);
        const ranks = computeRankings(state);
        expect(ranks.filter((r) => r.rank === 1).length).toBeGreaterThanOrEqual(1);
        expect(state.players.some((p) => p.quilt.some((row) => row.every((v) => v !== null))) || state.round >= 10).toBe(true);
      }
    }
  });

  it("stronger bots win more often", () => {
    let strong = 0;
    for (let g = 0; g < 40; g++) {
      const levels = g % 2 ? [10, 2] : [2, 10];
      const { state } = playOut(levels, 900 + g);
      const r = computeRankings(state);
      const seat10 = levels.indexOf(10);
      if (r.find((x) => x.seat === seat10)!.rank === 1) strong++;
    }
    expect(strong).toBeGreaterThanOrEqual(30);
    // and a bot never proposes an illegal move
    const s = startGame(4, 3);
    for (let lv = 1; lv <= 10; lv++) expect(applyAction(s, chooseBotAction(s, s.turn, lv)!)).not.toBe(s);
  });
});
