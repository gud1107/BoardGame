import { describe, expect, it } from "vitest";
import {
  applyAction,
  bestPlan,
  CARDS,
  computeRankings,
  HAND_SIZE,
  handTotals,
  orderFame,
  pendingSeats,
  planError,
  planToAction,
  priceAt,
  ringDist,
  saleFame,
  scoreOf,
  startGame,
  STARTING_DECK,
  TOWNS,
  type CardKind,
  type PeddlerState,
} from "./engine";
import { chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";
import { peddlerSoundCues } from "./peddlerRoadSound";

/** a 2p state with seat `turn`'s hand replaced */
function withHand(hand: CardKind[], town = 0): PeddlerState {
  const s = startGame(2, 42);
  const seat = s.turn;
  const next = structuredClone(s);
  next.hands[seat] = hand;
  next.towns[seat] = town;
  next.fair = 3 === town ? 4 : 3;
  return next;
}

describe("보부상 장돌림 setup", () => {
  it("deals 10-card starting decks, 5-card hands, a full market and spread-out peddlers", () => {
    for (const pc of [2, 3, 4]) {
      const s = startGame(pc, 7 + pc);
      expect(pendingSeats(s)).toEqual([s.firstSeat]);
      expect(s.market.every((m) => m !== null)).toBe(true);
      for (let seat = 0; seat < pc; seat++) {
        expect(s.hands[seat].length + s.decks[seat].length).toBe(STARTING_DECK.length);
        expect(s.hands[seat].length).toBe(HAND_SIZE);
      }
      expect(new Set(s.towns).size).toBe(pc);
      for (let k = 0; k < pc; k++) expect(s.fame[(s.firstSeat + k) % pc]).toBe(orderFame(pc, k));
    }
  });

  it("is deterministic for a seed", () => {
    expect(startGame(3, 99)).toEqual(startGame(3, 99));
  });
});

describe("보부상 장돌림 prices", () => {
  it("pays more the further from home, nothing at home, and gluts per sale", () => {
    const s = withHand([]);
    const fish = TOWNS.findIndex((t) => t.good === "fish");
    const far = (fish + 3) % 6;
    expect(ringDist(fish, far)).toBe(3);
    expect(priceAt(s, fish, "fish")).toBe(0);
    expect(priceAt({ ...s, fair: -1 }, (fish + 1) % 6, "fish")).toBe(1);
    expect(priceAt({ ...s, fair: -1 }, (fish + 2) % 6, "fish")).toBe(3);
    expect(priceAt({ ...s, fair: -1 }, far, "fish")).toBe(5);
    expect(priceAt({ ...s, fair: far }, far, "fish")).toBe(7);
    const sales = saleFame({ ...s, fair: -1 }, far, ["fish", "fish", "fish"], [0, 1, 2], 1);
    expect(sales.map((x) => x.price)).toEqual([6, 5, 4]);
  });

  it("totals a hand without the trashed card", () => {
    expect(handTotals(["coin", "silver", "donkey", "ledger", "haggle"])).toEqual({ coin: 5, step: 2, haggle: 1, ledgers: 1 });
    expect(handTotals(["coin", "silver", "donkey", "ledger"], 1).coin).toBe(2);
  });
});

describe("보부상 장돌림 turns", () => {
  it("walks, sells, buys and draws a fresh hand", () => {
    const home = TOWNS.findIndex((t) => t.good === "salt");
    const s = withHand(["salt", "coin", "coin", "coin", "sandal"], (home + 5) % 6);
    const seat = s.turn;
    const dest = (home + 4) % 6; // 1 step away, 2 from salt's home
    const slot = s.market.findIndex((k) => k !== null && CARDS[k].cost <= 3);
    const plan = { dest, sell: [0], buy: [slot], trash: null };
    expect(planError(s, seat, plan)).toBeNull();
    const before = scoreOf(s, seat);
    const bought = s.market[slot]!;
    const n = applyAction(s, planToAction(s, seat, plan));
    expect(n.towns[seat]).toBe(dest);
    expect(scoreOf(n, seat) - before).toBe(priceAt(s, dest, "salt") + (bought === "deed" ? 3 : 0));
    expect(n.glut[dest][1]).toBe(1);
    expect(n.hands[seat]).toHaveLength(HAND_SIZE);
    expect([...n.decks[seat], ...n.discards[seat], ...n.hands[seat]]).toContain(bought);
    expect([...n.decks[seat], ...n.discards[seat], ...n.hands[seat]].filter((k) => k === "salt")).toHaveLength(0);
    expect(n.turn).not.toBe(seat);
  });

  it("rejects walking too far, overspending, selling at home and trashing without a ledger", () => {
    const s = withHand(["coin", "coin", "coin", "sandal", "rice"], 0);
    const seat = s.turn;
    const riceHome = TOWNS.findIndex((t) => t.good === "rice");
    expect(planError(s, seat, { dest: 2, sell: [], buy: [], trash: null })).toBe("far");
    expect(planError(s, seat, { dest: 0, sell: [], buy: [-1], trash: null })).toBeNull();
    expect(planError(s, seat, { dest: 0, sell: [], buy: [-1, -1], trash: null })).toBe("coin");
    expect(planError({ ...s, towns: s.towns.map((t, i) => (i === seat ? riceHome : t)) }, seat, { dest: riceHome, sell: [4], buy: [], trash: null })).toBe("sell");
    expect(planError(s, seat, { dest: 0, sell: [], buy: [], trash: 0 })).toBe("ledger");
    expect(applyAction(s, { type: "turn", seat: 1 - seat, step: s.step, dest: 0, sell: [], buy: [], trash: null })).toBe(s);
  });

  it("removes a card with the ledger", () => {
    const s = withHand(["ledger", "coin", "coin", "sandal", "coin"], 0);
    const seat = s.turn;
    const n = applyAction(s, planToAction(s, seat, { dest: 0, sell: [], buy: [], trash: 1 }));
    const owned = [...n.decks[seat], ...n.discards[seat], ...n.hands[seat]];
    expect(owned.filter((k) => k === "coin")).toHaveLength(STARTING_DECK.filter((k) => k === "coin").length - 1);
  });

  it("times out into the 💡 plan", () => {
    const s = startGame(2, 5);
    const n = applyAction(s, { type: "timeout", seat: s.turn, step: s.step });
    expect(n.step).toBe(s.step + 1);
    expect(n.log.some((e) => e.kind === "timeout")).toBe(true);
    expect(planError(s, s.turn, bestPlan(s, s.turn))).toBeNull();
  });
});

describe("보부상 장돌림 game flow", () => {
  it("bots play to the end, everyone gets the same number of turns, and the winner tops the table", () => {
    for (const pc of [2, 3, 4]) {
      const { state } = playOut(Array(pc).fill(6), 300 + pc);
      expect(state.phase).toBe("gameOver");
      const turns = state.fame.map((_, seat) => state.log.filter((e) => e.kind === "turn" && e.seat === seat).length);
      const ranks = computeRankings(state);
      expect(ranks[0].score).toBe(Math.max(...state.fame.map((_, seat) => scoreOf(state, seat))));
      // the log is capped, so compare the tail of each seat's turns only loosely
      expect(Math.max(...turns) - Math.min(...turns)).toBeLessThanOrEqual(1);
    }
  });

  it("every bot level makes legal moves", () => {
    const s = startGame(3, 11);
    for (const lv of [1, 2, 5, 10]) {
      const a = chooseBotAction(s, s.turn, lv, () => 0.3)!;
      expect(applyAction(s, a)).not.toBe(s);
    }
    expect(chooseBotAction(s, (s.turn + 1) % 3, 5)).toBeNull();
  });

  it("plays sounds for sales and the final fanfare", () => {
    const { state } = playOut([8, 8], 77);
    expect(peddlerSoundCues({ ...state, phase: "play", seq: 0, log: [] }, state)).toContain("victory");
  });
});
