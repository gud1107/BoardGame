import { describe, expect, it } from "vitest";
import {
  applyAction,
  beats,
  computeRankings,
  exactBonus,
  handSize,
  legalCards,
  pendingSeats,
  roundScore,
  ROUNDS,
  startGame,
  TOPPINGS,
  winningIndex,
  type Card,
  type Play,
  type Suit,
  type TrickState,
} from "./engine";
import { chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";

let nextId = 1;
const c = (suit: Suit, rank: number): Card => ({ id: nextId++, suit, rank });
const plays = (...cards: Card[]): Play[] => cards.map((card, seat) => ({ seat, card }));

/** everyone bids 1 */
function bidAll(s: TrickState, bid = 1): TrickState {
  for (const seat of pendingSeats(s)) s = applyAction(s, { type: "bid", seat, step: s.step, bid });
  return s;
}

describe("midnight trick rules", () => {
  it("trump beats the led suit, otherwise the highest of the led suit wins", () => {
    const chickenDay = TOPPINGS.chicken;
    expect(winningIndex(plays(c("pizza", 9), c("pizza", 12), c("chicken", 1), c("ramen", 12)), chickenDay)).toBe(2);
    expect(winningIndex(plays(c("pizza", 9), c("pizza", 12), c("ramen", 12)), TOPPINGS.diet)).toBe(1);
    // an off-suit card never wins without trump
    expect(beats(c("ramen", 12), c("pizza", 2), "pizza", TOPPINGS.diet)).toBe(false);
  });

  it("🌙 dawn: the lowest card of the led suit wins", () => {
    expect(winningIndex(plays(c("pizza", 9), c("pizza", 2), c("ramen", 1)), TOPPINGS.dawn)).toBe(1);
  });

  it("exact bids pay a bonus that grows with the bid, doubled on 곱빼기", () => {
    expect(roundScore(0, 0, TOPPINGS.diet)).toBe(exactBonus(0));
    expect(roundScore(3, 3, TOPPINGS.diet)).toBe(3 + exactBonus(3));
    expect(roundScore(2, 3, TOPPINGS.diet)).toBe(3);
    expect(roundScore(2, 2, TOPPINGS.double)).toBe(2 + exactBonus(2) * 2);
  });

  it("deals growing hands and six distinct toppings", () => {
    const s = startGame(4, 7);
    expect(s.hands.every((h) => h.length === handSize(1))).toBe(true);
    expect(new Set(s.toppingOrder).size).toBe(ROUNDS);
    expect(s.phase).toBe("bid");
    expect(pendingSeats(s)).toEqual([0, 1, 2, 3]);
  });

  it("bids are simultaneous; play starts at the round's starter and must follow suit", () => {
    let s = startGame(3, 11);
    s = applyAction(s, { type: "bid", seat: 1, step: s.step, bid: 1 });
    expect(s.phase).toBe("bid");
    // a second bid from the same seat is ignored
    expect(applyAction(s, { type: "bid", seat: 1, step: s.step, bid: 2 })).toBe(s);
    s = bidAll(s);
    expect(s.phase).toBe("play");
    expect(pendingSeats(s)).toEqual([s.starter]);
    const lead = s.hands[s.starter][0];
    s = applyAction(s, { type: "play", seat: s.starter, step: s.step, cardId: lead.id });
    const next = s.turn;
    const legal = legalCards(s, next);
    if (s.hands[next].some((x) => x.suit === lead.suit)) expect(legal.every((x) => x.suit === lead.suit)).toBe(true);
    const illegal = s.hands[next].find((x) => !legal.includes(x));
    if (illegal) expect(applyAction(s, { type: "play", seat: next, step: s.step, cardId: illegal.id })).toBe(s);
    // out of turn is ignored
    const other = (next + 1) % 3;
    expect(applyAction(s, { type: "play", seat: other, step: s.step, cardId: s.hands[other][0].id })).toBe(s);
  });

  it("the trick winner leads next and round 2 deals after the last trick", () => {
    let s = bidAll(startGame(3, 5));
    for (let i = 0; i < 3; i++) s = applyAction(s, { type: "timeout", seat: s.turn, step: s.step });
    expect(s.lastTrick).not.toBeNull();
    expect(s.turn).toBe(s.lastTrick!.winner);
    expect(s.taken.reduce((a, b) => a + b, 0)).toBe(1);
    for (let i = 0; i < 3; i++) s = applyAction(s, { type: "timeout", seat: s.turn, step: s.step });
    expect(s.round).toBe(2);
    expect(s.phase).toBe("bid");
    expect(s.history).toHaveLength(1);
    expect(s.hands.every((h) => h.length === handSize(2))).toBe(true);
    expect(s.starter).toBe((s.firstStarter + 1) % 3);
  });

  it("timeouts bid and play automatically", () => {
    let s = startGame(4, 3);
    for (const seat of [0, 1, 2, 3]) s = applyAction(s, { type: "timeout", seat, step: s.step });
    expect(s.phase).toBe("play");
    expect(s.bids.every((b) => b !== null)).toBe(true);
    expect(s.log.filter((e) => e.kind === "timeout")).toHaveLength(4);
  });

  it("every table size plays to the end with consistent totals", () => {
    for (const n of [3, 4, 5, 6]) {
      const { state } = playOut(Array.from({ length: n }, (_, i) => 1 + ((i * 3) % 10)), 100 + n);
      expect(state.phase).toBe("gameOver");
      expect(state.history).toHaveLength(ROUNDS);
      state.history.forEach((h, r) => expect(h.taken.reduce((a, b) => a + b, 0)).toBe(handSize(r + 1)));
      const sum = state.history.reduce((a, h) => a + h.scores.reduce((x, y) => x + y, 0), 0);
      expect(state.totals.reduce((a, b) => a + b, 0)).toBe(sum);
      expect(computeRankings(state)[0].rank).toBe(1);
    }
  });

  it("bots only make legal moves and the level ladder holds", () => {
    const s = startGame(4, 9);
    for (const lv of [1, 5, 10]) {
      const a = chooseBotAction(s, 2, lv)!;
      expect(applyAction(s, a)).not.toBe(s);
    }
    let strong = 0;
    let weak = 0;
    for (let g = 0; g < 60; g++) {
      const levels = [10, 1, 10, 1];
      const { state } = playOut(g % 2 ? levels : [...levels].reverse(), 700 + g);
      const strongSeats = g % 2 ? [0, 2] : [1, 3];
      state.totals.forEach((t, seat) => (strongSeats.includes(seat) ? (strong += t) : (weak += t)));
    }
    expect(strong).toBeGreaterThan(weak);
  });
});
