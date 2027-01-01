import { describe, expect, it } from "vitest";
import {
  applyAction,
  canPlay,
  CATCH_PENALTY,
  computeRankings,
  handSizeFor,
  legalCards,
  oneView,
  startGame,
  type EngineAction,
  type GameState,
} from "./engine";
import { BLACK_JOKER, cardOf, COLOR_JOKER, HIDDEN, rankOf } from "./cards";
import { chooseBotAction, pendingBotSeat } from "./bot";
import { oneSecure } from "./secure";
import { oneCardStats } from "./stats";
import { playOut } from "./selfPlay";
import { oneCardSoundCues } from "./oneCardSound";
import { arrowBetween, jumpedSeat, seatSlot, turnOrder } from "./turnOrder";
import { seededRng } from "@/lib/rng";

const S = 0; // ♠
const H = 1; // ♥
const D = 2; // ♦
const C = 3; // ♣
const c = cardOf;

/** A hand-made table: seat 0 to move, top card given, deck as given (last = next draw). */
function table(hands: number[][], top: number, over: Partial<GameState> = {}): GameState {
  const s = startGame(Math.max(2, hands.length), 1);
  return {
    ...s,
    hands: hands.map((h) => [...h].sort((a, b) => a - b)),
    discard: [c(C, 9), top],
    deck: [c(D, 4), c(D, 5), c(D, 6), c(D, 8), c(D, 9), c(D, 10), c(H, 4), c(H, 5), c(H, 6), c(H, 8)],
    suit: top >= 52 ? null : Math.floor(top / 13),
    turn: 0,
    dir: 1,
    idleStreak: hands.map(() => 0),
    ...over,
  };
}

/** an action without its stage (filled in from the table), per union member */
type Loose<T> = T extends unknown ? Omit<T, "stage"> & { stage?: number } : never;
const act = (s: GameState, a: Loose<EngineAction>): GameState => {
  const next = applyAction(s, { ...a, stage: a.stage ?? s.stage } as EngineAction);
  if (next === s) throw new Error(`rejected ${JSON.stringify(a)}`);
  return next;
};
const play = (s: GameState, card: number, extra: { suit?: number; call?: boolean } = {}, seat = s.turn) => act(s, { type: "PLAY", seat, card, ...extra });
const draw = (s: GameState, seat = s.turn) => act(s, { type: "DRAW", seat });
const tick = (s: GameState) => applyAction(s, { type: "TIMEOUT", stage: s.stage });

describe("setup", () => {
  it("deals by player count from 54 (or 52) unique cards and opens on a plain number", () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8]) {
      for (const jokers of [true, false]) {
        const s = startGame(n, 77 + n, { jokers });
        const all = [...s.hands.flat(), ...s.deck, ...s.discard];
        expect(all.length).toBe(jokers ? 54 : 52);
        expect(new Set(all).size).toBe(all.length);
        for (const h of s.hands) expect(h.length).toBe(handSizeFor(n));
        expect(s.discard.length).toBe(1);
        expect([3, 4, 5, 6, 8, 9, 10]).toContain(rankOf(s.discard[0]));
        expect(s.suit).toBe(Math.floor(s.discard[0] / 13));
      }
    }
  });

  it("hand sizes: 7 for 2-4, 6 for 5-6, 5 for 7-8", () => {
    expect([2, 3, 4, 5, 6, 7, 8].map(handSizeFor)).toEqual([7, 7, 7, 6, 6, 5, 5]);
  });
});

describe("matching", () => {
  it("same suit or same rank; jokers always; anything on a joker", () => {
    const s = table([[c(H, 9), c(S, 5), c(C, 13), BLACK_JOKER], [c(D, 4)]], c(S, 9));
    expect(canPlay(s, c(H, 9))).toBe(true); // rank
    expect(canPlay(s, c(S, 5))).toBe(true); // suit
    expect(canPlay(s, c(C, 13))).toBe(false);
    expect(canPlay(s, BLACK_JOKER)).toBe(true);
    const j = table([[c(C, 13)], [c(D, 4)]], COLOR_JOKER, { pending: 0 });
    expect(canPlay(j, c(C, 13))).toBe(true);
  });

  it("only the player to move may play, and only legal cards", () => {
    const s = table([[c(H, 4)], [c(S, 4)]], c(S, 9));
    expect(applyAction(s, { type: "PLAY", seat: 0, stage: s.stage, card: c(H, 4) })).toBe(s);
    expect(applyAction(s, { type: "PLAY", seat: 1, stage: s.stage, card: c(S, 4) })).toBe(s);
    expect(applyAction(s, { type: "PLAY", seat: 0, stage: s.stage + 1, card: c(H, 4) })).toBe(s); // stale stage
  });
});

describe("attacks", () => {
  it("2 attacks for 2, A for 3, ♠A for 5, jokers 5 / 7 and the next player must answer", () => {
    for (const [card, power] of [
      [c(S, 2), 2],
      [c(S, 1), 5],
      [BLACK_JOKER, 5],
      [COLOR_JOKER, 7],
    ] as const) {
      const s = play(table([[card, c(D, 4)], [c(D, 5), c(D, 6)]], c(S, 9)), card);
      expect(s.pending).toBe(power);
      expect(s.turn).toBe(1);
    }
    const a = play(table([[c(H, 1), c(D, 4)], [c(D, 5)]], c(H, 9)), c(H, 1));
    expect(a.pending).toBe(3);
  });

  it("counters stack with an equal or stronger attack that still matches; weaker ones are refused", () => {
    let s = table([[c(H, 2), c(D, 4), c(D, 8)], [c(H, 1), c(S, 2), c(C, 2), c(D, 6)], [c(D, 7)]], c(H, 9));
    s = play(s, c(H, 2));
    expect(legalCards(s, 1).sort()).toEqual([c(H, 1), c(C, 2), c(S, 2)].sort((x, y) => x - y)); // ♥A by suit, 2s by rank
    s = play(s, c(H, 1));
    expect(s.pending).toBe(5);
    expect(s.attackPower).toBe(3);
    // seat 2 holds only a plain card: must take all five
    expect(legalCards(s, 2)).toEqual([]);
    s = draw(s);
    expect(s.hands[2].length).toBe(6);
    expect(s.pending).toBe(0);
    expect(s.turn).toBe(0);
    expect(s.log[0]).toMatchObject({ kind: "draw", reason: "attack", count: 5 });
  });

  it("a 2 can't answer an A, ♠A can answer ♥A by rank, a joker answers anything, nothing answers the color joker", () => {
    const onA = table([[c(H, 2), c(S, 1), BLACK_JOKER, c(D, 4)], [c(D, 5)]], c(H, 1), { pending: 3, attackPower: 3 });
    expect(canPlay(onA, c(H, 2))).toBe(false);
    expect(canPlay(onA, c(S, 1))).toBe(true);
    expect(canPlay(onA, BLACK_JOKER)).toBe(true);
    expect(canPlay(onA, c(D, 4))).toBe(false);
    const onColor = table([[c(S, 1), BLACK_JOKER], [c(D, 5)]], COLOR_JOKER, { pending: 7, attackPower: 7, suit: null });
    expect(canPlay(onColor, c(S, 1))).toBe(false);
    expect(canPlay(onColor, BLACK_JOKER)).toBe(false);
    const onBlack = table([[c(H, 1), c(S, 1), COLOR_JOKER], [c(D, 5)]], BLACK_JOKER, { pending: 5, attackPower: 5, suit: null });
    expect(canPlay(onBlack, c(H, 1))).toBe(false);
    expect(canPlay(onBlack, c(S, 1))).toBe(true); // any suit on a joker, power 5 ≥ 5
    expect(canPlay(onBlack, COLOR_JOKER)).toBe(true);
  });

  it("the 3 of the same suit blocks a (stacked) 2; another suit's 3 can't", () => {
    let s = table([[c(C, 2), c(D, 4), c(D, 8)], [c(S, 2), c(D, 6), c(D, 9)], [c(S, 3), c(C, 3), c(D, 7)]], c(C, 9));
    s = play(s, c(C, 2));
    s = play(s, c(S, 2));
    expect(s.pending).toBe(4);
    expect(canPlay(s, c(C, 3))).toBe(false);
    expect(canPlay(s, c(S, 3))).toBe(true);
    s = play(s, c(S, 3));
    expect(s.pending).toBe(0);
    expect(s.log[0]).toMatchObject({ kind: "play", effect: "block" });
    expect(s.turn).toBe(0);
  });

  it("plain cards, J, Q, K and 7 can't be played under attack", () => {
    const s = table([[c(S, 11), c(S, 12), c(S, 13), c(S, 7), c(S, 5)], [c(D, 5)]], c(S, 2), { pending: 2, attackPower: 2 });
    expect(legalCards(s, 0)).toEqual([]);
  });
});

describe("special cards", () => {
  it("J skips, Q reverses (3+ players), K plays again, 7 picks the suit", () => {
    const j = play(table([[c(S, 11), c(D, 4)], [c(D, 5)], [c(D, 6)]], c(S, 9)), c(S, 11));
    expect(j.turn).toBe(2);
    const q = play(table([[c(S, 12), c(D, 4)], [c(D, 5)], [c(D, 6)]], c(S, 9)), c(S, 12));
    expect(q.dir).toBe(-1);
    expect(q.turn).toBe(2);
    const k = play(table([[c(S, 13), c(D, 4)], [c(D, 5)], [c(D, 6)]], c(S, 9)), c(S, 13));
    expect(k.turn).toBe(0);
    const seven = play(table([[c(S, 7), c(D, 4)], [c(D, 5)], [c(D, 6)]], c(S, 9)), c(S, 7), { suit: H });
    expect(seven.suit).toBe(H);
    expect(canPlay(seven, c(H, 4))).toBe(true);
    expect(canPlay(seven, c(S, 4))).toBe(false);
    expect(canPlay(seven, c(C, 7))).toBe(true); // another 7 by rank
  });

  it("with two players Q and J both hand the turn straight back", () => {
    const q = play(table([[c(S, 12), c(D, 4)], [c(D, 5)]], c(S, 9)), c(S, 12));
    expect(q.turn).toBe(0);
    expect(q.dir).toBe(1);
    const j = play(table([[c(S, 11), c(D, 4)], [c(D, 5)]], c(S, 9)), c(S, 11));
    expect(j.turn).toBe(0);
  });

  it("drawing one ends the turn; the reason says whether a card could have been played", () => {
    const s = draw(table([[c(H, 4), c(S, 5)], [c(D, 5)]], c(S, 9)));
    expect(s.hands[0].length).toBe(3);
    expect(s.turn).toBe(1);
    expect(s.log[0]).toMatchObject({ kind: "draw", reason: "voluntary", count: 1 });
    const n = draw(table([[c(H, 4)], [c(D, 5)]], c(S, 9)));
    expect(n.log[0]).toMatchObject({ reason: "noplay" });
  });
});

describe("원카드 window", () => {
  const twoLeft = () => table([[c(S, 4), c(D, 4)], [c(D, 5), c(D, 6)], [c(D, 7), c(D, 8)]], c(S, 9));

  it("playing down to one card opens the window; CALL closes it safely", () => {
    let s = play(twoLeft(), c(S, 4));
    expect(s.phase).toBe("call");
    expect(s.call?.seat).toBe(0);
    expect(s.turn).toBe(1);
    expect(applyAction(s, { type: "PLAY", seat: 1, stage: s.stage, card: c(D, 4) })).toBe(s); // nobody plays meanwhile
    s = act(s, { type: "CALL", seat: 0 });
    expect(s.phase).toBe("play");
    expect(s.hands[0].length).toBe(1);
    expect(s.log[0]).toMatchObject({ kind: "call", seat: 0 });
  });

  it("CATCH by someone else first: the caller draws the penalty; only one of the two counts", () => {
    let s = play(twoLeft(), c(S, 4));
    const stage = s.stage;
    s = act(s, { type: "CATCH", seat: 2 });
    expect(s.hands[0].length).toBe(1 + CATCH_PENALTY);
    expect(s.phase).toBe("play");
    expect(applyAction(s, { type: "CALL", seat: 0, stage })).toBe(s); // too late
    expect(s.tally[2].catches).toBe(1);
    expect(s.tally[0].caught).toBe(1);
  });

  it("the caller can't catch themselves, and an unanswered window is safe on timeout", () => {
    let s = play(twoLeft(), c(S, 4));
    expect(applyAction(s, { type: "CATCH", seat: 0, stage: s.stage })).toBe(s);
    s = tick(s);
    expect(s.phase).toBe("play");
    expect(s.hands[0].length).toBe(1);
    expect(s.log[0]).toMatchObject({ kind: "safe" });
  });

  it("an armed play (call while playing) skips the window", () => {
    const s = play(twoLeft(), c(S, 4), { call: true });
    expect(s.phase).toBe("play");
    expect(s.log[0]).toMatchObject({ kind: "call", seat: 0 });
  });

  it("DECLINE keeps the window's timer (stage) and is refused twice", () => {
    const s = play(twoLeft(), c(S, 4));
    const d = act(s, { type: "DECLINE", seat: 1 });
    expect(d.stage).toBe(s.stage);
    expect(d.call?.passed).toEqual([1]);
    expect(applyAction(d, { type: "DECLINE", seat: 1, stage: d.stage })).toBe(d);
  });
});

describe("deck, bankruptcy, ending", () => {
  it("reshuffles the discard pile (all but the top) when the deck runs out", () => {
    const s = table([[c(H, 4)], [c(D, 5)]], c(S, 9), { deck: [], discard: [c(C, 4), c(C, 5), c(C, 6), c(S, 9)] });
    const d = draw(s);
    expect(d.discard).toEqual([c(S, 9)]);
    expect(d.deck.length + d.hands[0].length).toBe(2 + 1 + 1);
    expect(d.log.some((r) => r.kind === "reshuffle" && r.count === 3)).toBe(true);
  });

  it("an attack bigger than the cards left gives what there is", () => {
    const s = table([[c(H, 4)], [c(D, 5)]], c(S, 2), { pending: 6, attackPower: 2, deck: [c(D, 6)], discard: [c(S, 2)] });
    const d = draw(s);
    expect(d.log[0]).toMatchObject({ kind: "draw", count: 1, wanted: 6 });
  });

  it("reaching the bankruptcy limit knocks a player out; with two players the other wins", () => {
    const hand = [...Array.from({ length: 13 }, (_, i) => c(D, i + 1)), ...Array.from({ length: 5 }, (_, i) => c(C, i + 1))]; // 18 cards, +2 = 20
    const s = table([hand, [c(H, 9)]], c(S, 2), { pending: 2, attackPower: 2 });
    const d = draw(s);
    expect(d.broke).toEqual([0]);
    expect(d.phase).toBe("ended");
    expect(d.winner).toBe(1);
    expect(d.outcome?.reason).toBe("lastStanding");
    expect(computeRankings(d).find((r) => r.seat === 0)!.rank).toBe(2);
  });

  it("first mode: emptying the hand wins at once (even with an attack card)", () => {
    const s = play(table([[c(S, 2)], [c(D, 5)], [c(D, 6)]], c(S, 9)), c(S, 2));
    expect(s.phase).toBe("ended");
    expect(s.winner).toBe(0);
    const ranks = computeRankings(s);
    expect(ranks.find((r) => r.seat === 0)!.rank).toBe(1);
  });

  it("full mode: the first out takes 1st place and play goes on until one is left", () => {
    let s = table([[c(S, 4)], [c(S, 5), c(D, 5)], [c(H, 6), c(D, 6)]], c(S, 9), { options: { ...startGame(3, 1).options, mode: "full" } });
    s = play(s, c(S, 4));
    expect(s.phase).toBe("play");
    expect(s.out).toEqual([0]);
    expect(s.turn).toBe(1);
    s = play(s, c(S, 5)); // seat 1 down to one → window
    s = act(s, { type: "CALL", seat: 1 });
    expect(s.turn).toBe(2);
    s = draw(s);
    s = play(s, c(D, 5));
    expect(s.phase).toBe("ended");
    expect(s.out).toEqual([0, 1]);
    expect(s.winner).toBe(0);
    expect(computeRankings(s).map((r) => r.rank)).toEqual([1, 2, 3]);
  });

  it("timeout draws one (or takes the attack) and counts idle turns", () => {
    const s = tick(table([[c(H, 4)], [c(D, 5)]], c(S, 9)));
    expect(s.hands[0].length).toBe(2);
    expect(s.idleStreak[0]).toBe(1);
    expect(s.log[0]).toMatchObject({ reason: "timeout" });
    const a = tick(table([[c(H, 4)], [c(D, 5)]], c(S, 2), { pending: 2, attackPower: 2 }));
    expect(a.log[0]).toMatchObject({ reason: "attack", count: 2 });
  });
});

describe("views and the secure server", () => {
  it("hides other hands and the deck order, keeps counts; ended games show everything", () => {
    const s = startGame(4, 99);
    const v = oneView(s, 1);
    expect(v.hands[1]).toEqual(s.hands[1]);
    for (const seat of [0, 2, 3]) {
      expect(v.hands[seat].length).toBe(s.hands[seat].length);
      expect(v.hands[seat].every((x) => x === HIDDEN)).toBe(true);
    }
    expect(v.deck.every((x) => x === HIDDEN)).toBe(true);
    expect(v.seed).toBe(0);
    expect(v.rng).toBe(0);
    const { state } = playOut([5, 5, 5, 5], 3);
    expect(oneView(state, 0).hands[2]).toEqual(state.hands[2]);
  });

  it("parses client actions and refuses server-only ones", () => {
    const s = startGame(3, 5);
    expect(oneSecure.clientAction(s, 1, { type: "PLAY", stage: 0, card: 12, suit: 2, call: true })).toEqual({ type: "PLAY", seat: 1, stage: 0, card: 12, suit: 2, call: true });
    expect(oneSecure.clientAction(s, 1, { type: "PLAY", stage: 0, card: 99 })).toBeNull();
    expect(oneSecure.clientAction(s, 1, { type: "TIMEOUT", stage: 0 })).toBeNull();
    expect(oneSecure.clientAction(s, 1, { type: "DECLINE", stage: 0 })).toBeNull();
    expect(oneSecure.clientAction(s, 1, { type: "CATCH", stage: 0 })).toEqual({ type: "CATCH", seat: 1, stage: 0 });
  });
});

describe("bots", () => {
  it("always produce a legal move, at every level and table size", () => {
    for (const n of [2, 3, 5, 8]) {
      for (const lv of [1, 5, 10]) {
        const { state, steps } = playOut(Array(n).fill(lv), 300 + n * 10 + lv);
        expect(state.phase).toBe("ended");
        expect(steps).toBeLessThan(6000);
      }
    }
  });

  it("never read hidden cards: same move on two tables that differ only in other hands and the deck", () => {
    for (let k = 0; k < 30; k++) {
      const s = startGame(4, 500 + k);
      const seat = s.turn;
      const others = [...s.hands.flatMap((h, r) => (r === seat ? [] : h)), ...s.deck];
      const shuffled = [...others].reverse();
      let i = 0;
      const t: GameState = { ...s, hands: s.hands.map((h, r) => (r === seat ? h : h.map(() => shuffled[i++]).sort((a, b) => a - b))), deck: s.deck.map(() => shuffled[i++]) };
      for (const lv of [3, 8, 10]) {
        expect(chooseBotAction(t, seat, lv, seededRng(k))).toEqual(chooseBotAction(s, seat, lv, seededRng(k)));
        expect(chooseBotAction(oneView(s, seat), seat, lv, seededRng(k))).toEqual(chooseBotAction(s, seat, lv, seededRng(k)));
      }
    }
  });

  it("finish when they can, and answer an attack when holding a counter", () => {
    const win = table([[c(S, 5)], [c(D, 5), c(D, 6)]], c(S, 9));
    expect(chooseBotAction(win, 0, 5, seededRng(1))).toMatchObject({ type: "PLAY", card: c(S, 5) });
    let counters = 0;
    for (let k = 0; k < 50; k++) {
      const s = table([[c(S, 2), c(D, 4), c(H, 8), c(C, 10)], [c(D, 5)]], c(H, 2), { pending: 4, attackPower: 2 });
      if (chooseBotAction(s, 0, 8, seededRng(k))?.type === "PLAY") counters++;
    }
    expect(counters).toBeGreaterThan(45);
  });

  it("in the 원카드 window the caller bot goes first, then the others one at a time", () => {
    const s = play(table([[c(S, 4), c(D, 4)], [c(D, 5), c(D, 6)], [c(D, 7), c(D, 8)]], c(S, 9)), c(S, 4));
    expect(pendingBotSeat(s, new Set([0, 1, 2]))).toBe(0);
    expect(pendingBotSeat(s, new Set([1, 2]))).not.toBeNull();
    const a = chooseBotAction(s, 1, 10, seededRng(3));
    expect(["CATCH", "DECLINE"]).toContain(a?.type);
  });
});

describe("stats and sounds", () => {
  it("stats read the tally of a finished game", () => {
    const { state } = playOut([8, 8, 8], 42);
    const w = state.winner!;
    const st = oneCardStats(oneView(state, w), w);
    expect(st.gamesWon).toBe(1);
    expect(st.plays).toBeGreaterThan(0);
    expect(st[`wins_${state.seatCount}p`]).toBe(1);
  });

  it("an attack, a window and an end each have a cue", () => {
    const s = table([[c(S, 2), c(D, 4), c(H, 8)], [c(D, 5), c(D, 6)]], c(S, 9));
    expect(oneCardSoundCues(s, play(s, c(S, 2)))).toContainEqual({ name: "attack", arg: 2 });
    const w = table([[c(S, 4), c(D, 4)], [c(D, 5), c(D, 6)]], c(S, 9));
    expect(oneCardSoundCues(w, play(w, c(S, 4)))).toContain("alarm");
    const e = table([[c(S, 4)], [c(D, 5)]], c(S, 9), { viewer: 0 });
    expect(oneCardSoundCues(e, play(e, c(S, 4)))).toContain("victory");
  });
});

describe("turn order on the table", () => {
  const base = { ...startGame(5, 11), turn: 1, dir: 1 as 1 | -1 };
  it("lists everyone from the current player in the direction of play", () => {
    expect(turnOrder(base)).toEqual([1, 2, 3, 4, 0]);
    expect(turnOrder({ ...base, dir: -1 })).toEqual([1, 0, 4, 3, 2]);
  });
  it("leaves out players who finished or went bankrupt", () => {
    expect(turnOrder({ ...base, out: [2], broke: [4] })).toEqual([1, 3, 0]);
  });
  it("remembers who moved first", () => {
    const s = startGame(4, 77);
    expect(s.first).toBe(s.turn);
  });
  it("names the player a J jumped over", () => {
    const rec = { id: 1, turn: 1, kind: "play" as const, seat: 1, card: 10, effect: "skip" as const };
    expect(jumpedSeat(base, rec)).toBe(2);
    expect(jumpedSeat({ ...base, dir: -1 }, rec)).toBe(0);
    expect(jumpedSeat(base, { ...rec, effect: "normal" })).toBeNull();
  });
  it("seats every table size clockwise, with no two seats overlapping at 320 px", () => {
    for (let n = 2; n <= 8; n++) {
      const slots = Array.from({ length: n }, (_, seat) => seatSlot(n, 0, seat));
      const turn = (p: { x: number; y: number }) => (Math.atan2(p.y - 50, p.x - 50) - Math.PI / 2 + Math.PI * 4) % (Math.PI * 2);
      const angles = slots.map(turn).map((a, i) => (i === 0 ? 0 : a));
      expect([...angles].sort((a, b) => a - b)).toEqual(angles);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < i; j++) {
          const dx = (Math.abs(slots[i].x - slots[j].x) / 100) * 320;
          const dy = (Math.abs(slots[i].y - slots[j].y) / 100) * 372;
          expect(dx >= 0.245 * 320 || dy >= 54 + 12).toBe(true);
        }
    }
  });
  it("points the arrow the way the turn travels", () => {
    const [bottom, left] = [seatSlot(4, 0, 0), seatSlot(4, 0, 1)];
    const cw = arrowBetween(bottom, left, 1, 340, 372);
    expect(cw.x).toBeLessThan(50); // on the left side, heading up-left
    expect(Math.cos((cw.deg * Math.PI) / 180)).toBeLessThan(0);
    const back = arrowBetween(left, bottom, -1, 340, 372);
    expect(back.x).toBeCloseTo(cw.x);
    expect(Math.cos((back.deg * Math.PI) / 180)).toBeGreaterThan(0);
  });
});
