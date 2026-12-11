import { describe, expect, it } from "vitest";
import {
  applyAction,
  autoPick,
  computeRankings,
  handSizeFor,
  kimchiPoints,
  passTarget,
  pendingSeats,
  ricePrizes,
  ROUNDS,
  scoreTray,
  startGame,
  TUNING,
  type Card,
  type Dish,
  type LunchState,
  type OrderId,
} from "./engine";
import { chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";

let nextId = 1;
const card = (dish: Dish, order?: OrderId): Card => ({ id: nextId++, dish, ...(order !== undefined ? { order } : {}) });
const tray = (...dishes: Dish[]) => dishes.map((d) => card(d));

/** everyone keeps the first card of their hand */
function pickAllFirst(s: LunchState): LunchState {
  for (const seat of pendingSeats(s)) s = applyAction(s, { type: "pick", seat, step: s.step, cardId: s.hands[seat][0].id });
  return s;
}

describe("lunchbox shop scoring", () => {
  it("kimchi ripens at three", () => {
    expect([0, 1, 2, 3, 4].map(kimchiPoints)).toEqual([0, 1, 2, 9, 12]);
  });

  it("scores egg, namul/bulgogi pairs and the five-colour set", () => {
    const s = scoreTray(tray("egg", "egg", "namul", "bulgogi", "bulgogi"), 0);
    expect(s.egg).toBe(4);
    expect(s.namul).toBe(1);
    expect(s.bulgogi).toBe(2 * TUNING.bulgogi);
    expect(s.pairs).toBe(1);
    expect(s.sets).toBe(0);
    const set = scoreTray(tray("kimchi", "egg", "namul", "bulgogi", "rice"), 0);
    expect(set.sets).toBe(1);
    expect(set.total).toBe(1 + 2 + 1 + TUNING.bulgogi + TUNING.pairBonus + TUNING.setBonus);
  });

  it("orders pay when met and cost when not, sharing cards", () => {
    const met = scoreTray([...tray("kimchi", "kimchi", "bulgogi"), card("order", 0), card("order", 0)], 0);
    expect(met.orderPoints).toBe(2 * TUNING.orderDone);
    const miss = scoreTray([...tray("kimchi", "bulgogi"), card("order", 0)], 0);
    expect(miss.orderPoints).toBe(TUNING.orderFail);
  });

  it("rice majority: first/second, ties split, no second in 2p", () => {
    expect(ricePrizes([3, 1, 0, 2])).toEqual([6, 0, 0, 3]);
    expect(ricePrizes([2, 2, 1])).toEqual([3, 3, 0]);
    expect(ricePrizes([3, 1, 1])).toEqual([6, 1, 1]);
    expect(ricePrizes([2, 1])).toEqual([6, 0]);
    expect(ricePrizes([0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe("lunchbox shop flow", () => {
  it("deals the right hand size and alternates the pass direction", () => {
    for (const n of [2, 3, 4, 5, 7]) {
      const s = startGame(n, 9);
      expect(s.hands.every((h) => h.length === handSizeFor(n))).toBe(true);
      const ids = s.hands.flat().map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(passTarget({ playerCount: 4, round: 1 }, 3)).toBe(0);
    expect(passTarget({ playerCount: 4, round: 2 }, 0)).toBe(3);
  });

  it("waits for everyone, then keeps the cards and passes the hands", () => {
    let s = startGame(3, 5);
    const hand0 = s.hands[0].map((c) => c.id);
    const first = s.hands[0][0].id;
    s = applyAction(s, { type: "pick", seat: 0, step: s.step, cardId: first });
    expect(pendingSeats(s)).toEqual([1, 2]);
    expect(s.trays[0]).toHaveLength(0);
    // repeat picks and stale steps are ignored
    expect(applyAction(s, { type: "pick", seat: 0, step: s.step, cardId: s.hands[0][1].id })).toBe(s);
    expect(applyAction(s, { type: "pick", seat: 1, step: s.step + 1, cardId: s.hands[1][0].id })).toBe(s);
    // a card from someone else's hand is illegal
    expect(applyAction(s, { type: "pick", seat: 1, step: s.step, cardId: hand0[2] })).toBe(s);
    s = pickAllFirst(s);
    expect(s.pick).toBe(2);
    expect(s.trays[0].map((c) => c.id)).toEqual([first]);
    // seat 0's leftovers went to seat 1 (round 1 passes left)
    expect(s.hands[1].map((c) => c.id)).toEqual(hand0.slice(1));
  });

  it("keeps the last card automatically and scores the round", () => {
    let s = startGame(4, 11);
    const n = handSizeFor(4);
    for (let i = 0; i < n - 1; i++) s = pickAllFirst(s);
    expect(s.round).toBe(2);
    expect(s.history).toHaveLength(1);
    expect(s.history[0].trays.every((t) => t.length === n)).toBe(true);
    expect(s.totals).toEqual(s.history[0].scores.map((x) => x.total));
    expect(s.hands.every((h) => h.length === n)).toBe(true);
  });

  it("timeout keeps the deterministic best card", () => {
    const s = startGame(3, 21);
    const best = autoPick(s, 2);
    const t = applyAction(s, { type: "timeout", seat: 2, step: s.step });
    expect(t.chosen[2]).toBe(best);
    expect(t.log.some((e) => e.kind === "timeout" && e.seat === 2)).toBe(true);
  });

  it("plays to the end for every player count and ranks the totals", () => {
    for (const n of [2, 3, 5, 7]) {
      const { state } = playOut(new Array(n).fill(6), 100 + n);
      expect(state.phase).toBe("gameOver");
      expect(state.history).toHaveLength(ROUNDS);
      const ranks = computeRankings(state);
      expect(ranks[0].rank).toBe(1);
      expect(ranks[0].score).toBe(Math.max(...state.totals));
    }
  });

  it("bots only return legal moves and the level ladder holds", () => {
    const s = startGame(4, 3);
    for (let lv = 1; lv <= 10; lv++) {
      const a = chooseBotAction(s, 1, lv)!;
      expect(applyAction(s, a)).not.toBe(s);
    }
    let hi = 0;
    let lo = 0;
    for (let g = 0; g < 60; g++) {
      const { state } = playOut([9, 2, 9, 2], 700 + g);
      hi += state.totals[0] + state.totals[2];
      lo += state.totals[1] + state.totals[3];
    }
    expect(hi).toBeGreaterThan(lo);
  });
});
