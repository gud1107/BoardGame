import { describe, expect, it } from "vitest";
import {
  applyAction,
  bestBrew,
  BUY_LIMIT,
  canBrew,
  CARDS,
  computeRankings,
  deckOf,
  GOAL_STARS,
  HAND_SIZE,
  headStart,
  MARKET_SLOTS,
  ORDER_SLOTS,
  pendingSeats,
  resonanceStars,
  ROUND_CAP,
  START_DECK,
  startGame,
  wildNeeded,
  type AlchemyState,
  type Order,
  type Pool,
} from "./engine";
import { chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";

const pool = (p: Partial<Pool>): Pool => ({ coin: 0, fire: 0, water: 0, herb: 0, wild: 0, buys: BUY_LIMIT, purge: 0, ...p });
const order = (fire: number, water: number, herb: number, stars: number, id = 1): Order => ({ id, name: "t", fire, water, herb, stars });
const end = (s: AlchemyState) => applyAction(s, { type: "end", seat: s.turn, step: s.step });

describe("alchemy workshop rules", () => {
  it("deals the same starting deck to everyone and starts the first seat's turn", () => {
    const s = startGame(3, 7);
    for (let seat = 0; seat < 3; seat++) {
      expect(deckOf(s, seat).map((c) => c.kind).sort()).toEqual([...START_DECK].sort());
    }
    expect(s.market.filter(Boolean)).toHaveLength(MARKET_SLOTS);
    expect(s.orders.filter(Boolean)).toHaveLength(ORDER_SLOTS);
    expect(s.turn).toBe(s.firstSeat);
    expect(pendingSeats(s)).toEqual([s.firstSeat]);
    expect(s.players[s.firstSeat].hand.length).toBeGreaterThanOrEqual(HAND_SIZE);
    // later seats get the head-start stars
    s.players.forEach((p, seat) => expect(p.stars - (s.statTally[seat]?.resonanceStars ?? 0)).toBe(headStart(3, (seat - s.firstSeat + 3) % 3)));
  });

  it("✨ covers missing elements when brewing", () => {
    expect(wildNeeded({ fire: 1, water: 0, herb: 2 }, order(2, 1, 1, 5))).toBe(2);
    expect(canBrew(pool({ fire: 1, herb: 2, wild: 2 }), order(2, 1, 1, 5))).toBe(true);
    expect(canBrew(pool({ fire: 1, herb: 2, wild: 1 }), order(2, 1, 1, 5))).toBe(false);
  });

  it("bestBrew picks the set of orders worth the most stars", () => {
    // one big order (5) vs two small ones (3 + 3) that fit together
    const orders = [order(3, 0, 0, 5, 1), order(2, 0, 0, 3, 2), order(2, 0, 0, 3, 3), null];
    const best = bestBrew(pool({ fire: 4 }), orders);
    expect(best?.stars).toBe(6);
    expect([1, 2]).toContain(best?.slot);
    expect(bestBrew(pool({ fire: 1 }), orders)).toBeNull();
  });

  it("resonance pays 1 star at 3 icons of one element and 2 at 5", () => {
    expect(resonanceStars(2)).toBe(0);
    expect(resonanceStars(3)).toBe(1);
    expect(resonanceStars(5)).toBe(2);
  });

  it("buying spends coins and buys, refills the market and lands in the discard at turn end", () => {
    let s = startGame(2, 3);
    s = { ...s, pool: { ...s.pool, coin: 9, buys: BUY_LIMIT } };
    const seat = s.turn;
    const slot = s.market.findIndex((c) => c && CARDS[c.kind].cost <= 9)!;
    const kind = s.market[slot]!.kind;
    const before = s.marketDeck.length;
    s = applyAction(s, { type: "buy", seat, step: s.step, from: "market", slot });
    expect(s.pool.coin).toBe(9 - CARDS[kind].cost);
    expect(s.marketDeck.length).toBe(before - 1);
    expect(s.market[slot]).not.toBeNull();
    s = applyAction(s, { type: "buy", seat, step: s.step, from: "stock", slot: 0 });
    // the buy limit stops a third card
    expect(applyAction(s, { type: "buy", seat, step: s.step, from: "stock", slot: 0 })).toBe(s);
    s = end(s);
    expect(deckOf(s, seat).filter((c) => c.kind === kind || c.kind === "silver").length).toBeGreaterThanOrEqual(2);
    expect(s.turn).toBe((seat + 1) % 2);
    expect(s.players[seat].hand).toHaveLength(HAND_SIZE);
  });

  it("melting removes a hand card for good, and only with a melt allowance", () => {
    let s = startGame(2, 5);
    const seat = s.turn;
    const card = s.players[seat].hand[0];
    expect(applyAction({ ...s, pool: { ...s.pool, purge: 0 } }, { type: "purge", seat, step: s.step, cardId: card.id }).step).toBe(s.step);
    s = { ...s, pool: { ...s.pool, purge: 1 } };
    s = applyAction(s, { type: "purge", seat, step: s.step, cardId: card.id });
    expect(deckOf(s, seat).some((c) => c.id === card.id)).toBe(false);
    expect(s.melted).toBe(1);
  });

  it("ignores out-of-turn and stale actions", () => {
    const s = startGame(3, 9);
    const other = (s.turn + 1) % 3;
    expect(applyAction(s, { type: "end", seat: other, step: s.step })).toBe(s);
    expect(applyAction(s, { type: "end", seat: s.turn, step: s.step - 1 })).toBe(s);
  });

  it("a timeout plays out a sensible turn and passes it on", () => {
    const s = startGame(3, 11);
    const seat = s.turn;
    const t = applyAction(s, { type: "timeout", seat, step: s.step });
    expect(t.turn).toBe((seat + 1) % 3);
    expect(t.log.some((e) => e.kind === "timeout" && e.seat === seat)).toBe(true);
  });

  it("the game ends at the end of the round once someone reaches the goal — everyone gets the same turns", () => {
    for (const n of [2, 3, 4]) {
      const { state } = playOut(Array.from({ length: n }, (_, i) => [10, 4, 7, 1][i]), 300 + n);
      expect(state.phase).toBe("gameOver");
      expect(state.players.some((p) => p.stars >= GOAL_STARS) || state.round >= ROUND_CAP || state.orders.every((o) => !o)).toBe(true);
      const turns = state.log.filter((e) => e.kind === "turn");
      // the log keeps the recent past; the last full round has one turn per seat
      expect(new Set(turns.filter((e) => e.round === state.round).map((e) => e.seat)).size).toBe(n);
      expect(computeRankings(state)[0].rank).toBe(1);
    }
  });

  it("bots only make legal moves and the level ladder holds", () => {
    const s = startGame(3, 13);
    for (const lv of [1, 5, 10]) {
      const a = chooseBotAction(s, s.turn, lv)!;
      expect(applyAction(s, a)).not.toBe(s);
    }
    let strong = 0;
    let weak = 0;
    for (let g = 0; g < 40; g++) {
      const levels = g % 2 ? [10, 1] : [1, 10];
      const { state } = playOut(levels, 900 + g);
      state.players.forEach((p, seat) => (levels[seat] === 10 ? (strong += p.stars) : (weak += p.stars)));
    }
    expect(strong).toBeGreaterThan(weak);
  });
});
