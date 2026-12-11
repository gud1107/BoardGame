import { describe, expect, it } from "vitest";
import {
  applyAction,
  bandView,
  chopIndex,
  computeRankings,
  handSize,
  legalClues,
  MAX_CUES,
  maxPossible,
  PART_IDS,
  pendingSeats,
  possibilities,
  reachable,
  scoreOf,
  slotOdds,
  startGame,
  type Card,
  type Clue,
  type GameState,
  type Part,
  type Slot,
} from "./engine";
import { chooseBotAction } from "./bot";
import { bandSecure } from "./secure";
import { blindfoldBandStats } from "./stats";
import { playOut } from "./selfPlay";
import { bandSoundCues } from "./blindfoldBandSound";
import { seededRng } from "@/lib/rng";

let nextId = 1000;
const card = (part: Part, num: number): Card => ({ id: nextId++, part, num });
const slot = (c: Card): Slot => ({ card: c, parts: [...PART_IDS], nums: [1, 2, 3, 4, 5], cued: false });
/** Replaces a seat's hand (test helper). */
function withHand(s: GameState, seat: number, cards: Card[]): GameState {
  return { ...s, hands: s.hands.map((h, i) => (i === seat ? cards.map(slot) : h)) };
}
const play = (s: GameState, index: number) => applyAction(s, { type: "PLAY", seat: s.current, stage: s.stage, index });
const discard = (s: GameState, index: number) => applyAction(s, { type: "DISCARD", seat: s.current, stage: s.stage, index });

describe("setup", () => {
  it("50 cards, 5 cards each for 2-3 players and 4 for 4-5, full cues", () => {
    for (const n of [2, 3, 4, 5]) {
      const s = startGame(n, 7);
      const inHands = s.hands.reduce((a, h) => a + h.length, 0);
      expect(inHands + s.deck.length).toBe(50);
      expect(s.hands.every((h) => h.length === handSize(n))).toBe(true);
      expect(s.deckLeft).toBe(s.deck.length);
      expect(s.cues).toBe(MAX_CUES);
      expect(s.mistakes).toBe(0);
      expect(s.current).toBe(0);
    }
    expect(handSize(3)).toBe(5);
    expect(handSize(4)).toBe(4);
  });

  it("same seed → same deal; options are clamped", () => {
    expect(startGame(3, 42).hands).toEqual(startGame(3, 42).hands);
    expect(startGame(3, 43).hands).not.toEqual(startGame(3, 42).hands);
    const s = startGame(9, 1, { mode: "nope" as never, turnSeconds: 7 as never });
    expect(s.seatCount).toBe(5);
    expect(s.options).toEqual({ mode: "rehearsal", turnSeconds: 45 });
  });
});

describe("turn actions", () => {
  it("a correct play goes on stage and draws; a wrong one is a 삑사리 and is discarded", () => {
    let s = withHand(startGame(3, 1), 0, [card("strings", 1), card("brass", 2), card("wind", 1), card("keys", 1), card("drums", 1)]);
    const deck = s.deckLeft;
    s = play(s, 0);
    expect(s.played.strings).toBe(1);
    expect(s.hands[0].length).toBe(5);
    expect(s.deckLeft).toBe(deck - 1);
    expect(s.current).toBe(1);
    expect(s.last).toMatchObject({ kind: "play", ok: true });
    s = withHand(s, 1, [card("brass", 3), card("brass", 1), card("wind", 1), card("keys", 1), card("drums", 1)]);
    s = play(s, 0);
    expect(s.mistakes).toBe(1);
    expect(s.discards.map((c) => `${c.part}${c.num}`)).toEqual(["brass3"]);
    expect(s.last).toMatchObject({ kind: "play", ok: false });
  });

  it("finishing a part (5) gives a cue back, capped at the max", () => {
    let s = startGame(2, 3);
    s = { ...s, played: { ...s.played, keys: 4 }, cues: 5 };
    s = withHand(s, 0, [card("keys", 5), card("wind", 1), card("wind", 2), card("wind", 3), card("wind", 4)]);
    s = play(s, 0);
    expect(s.played.keys).toBe(5);
    expect(s.cues).toBe(6);
    expect(s.last).toMatchObject({ finished: true });
  });

  it("putting a card away earns a cue, and is not allowed while cues are full", () => {
    let s = startGame(2, 4);
    expect(discard(s, 0)).toBe(s); // cues full
    s = { ...s, cues: 3 };
    const first = s.hands[0][0].card;
    s = discard(s, 0);
    expect(s.cues).toBe(4);
    expect(s.discards).toEqual([first]);
  });

  it("a cue marks every matching card (and rules the value out of the rest), costs a token; empty or self cues are illegal", () => {
    let s = withHand(startGame(2, 5), 1, [card("strings", 3), card("brass", 3), card("strings", 1), card("wind", 5), card("keys", 2)]);
    const cue = (target: number, clue: Clue) =>
      applyAction(s, { type: "CUE", seat: 0, stage: s.stage, target, clue });
    expect(cue(1, { kind: "num", num: 4 })).toBe(s); // touches nothing
    expect(cue(0, { kind: "num", num: 3 })).toBe(s); // self
    s = cue(1, { kind: "num", num: 3 });
    expect(s.cues).toBe(MAX_CUES - 1);
    const h = s.hands[1];
    expect(h[0].nums).toEqual([3]);
    expect(h[1].nums).toEqual([3]);
    expect(h[0].cued && h[1].cued).toBe(true);
    expect(h[2].nums).toEqual([1, 2, 4, 5]);
    expect(h[2].cued).toBe(false);
    expect(s.last).toMatchObject({ kind: "cue", target: 1, touched: [h[0].card.id, h[1].card.id] });
    expect(legalClues(s, 1).length).toBe(4 + 4); // strings/brass/wind/keys + 1/2/3/5
    // no tokens left → no cue
    const broke = { ...s, cues: 0, current: 1 };
    expect(applyAction(broke, { type: "CUE", seat: 1, stage: broke.stage, target: 0, clue: { kind: "num", num: broke.hands[0][0].card.num! } })).toBe(broke);
  });

  it("stale stages and out-of-turn moves are ignored", () => {
    const s = startGame(3, 6);
    expect(applyAction(s, { type: "PLAY", seat: 1, stage: s.stage, index: 0 })).toBe(s);
    expect(applyAction(s, { type: "PLAY", seat: 0, stage: s.stage + 1, index: 0 })).toBe(s);
    expect(applyAction(s, { type: "PLAY", seat: 0, stage: s.stage, index: 9 })).toBe(s);
  });
});

describe("ending", () => {
  it("the max 삑사리 stops the concert and keeps the score", () => {
    let s = startGame(2, 8, { mode: "concert" });
    s = { ...s, mistakes: 2, played: { ...s.played, strings: 3 } };
    s = withHand(s, 0, [card("brass", 4), card("wind", 1), card("wind", 2), card("wind", 3), card("wind", 4)]);
    s = play(s, 0);
    expect(s.phase).toBe("ended");
    expect(s.outcome).toEqual({ score: 3, won: false, reason: "mistakes" });
    expect(pendingSeats(s)).toEqual([]);
  });

  it("after the last card is drawn everyone (the drawer too) gets exactly one more turn", () => {
    let s = startGame(3, 9);
    s = { ...s, cues: 0, deck: s.deck.slice(0, 1), deckLeft: 1 };
    s = discard(s, 0); // seat 0 draws the last card
    expect(s.deckLeft).toBe(0);
    expect(s.finalTurns).toBe(3);
    const turns: number[] = [];
    while (s.phase === "play") {
      turns.push(s.current);
      s = discard({ ...s, cues: 0 }, 0);
    }
    expect(turns).toEqual([1, 2, 0]);
    expect(s.outcome?.reason).toBe("deck");
  });

  it("25 points ends at once; the goal decides the shared result", () => {
    let s = startGame(2, 10);
    s = { ...s, played: { strings: 5, brass: 5, wind: 5, keys: 5, drums: 4 } };
    s = withHand(s, 0, [card("drums", 5), card("wind", 1), card("wind", 2), card("wind", 3), card("wind", 4)]);
    s = play(s, 0);
    expect(s.outcome).toEqual({ score: 25, won: true, reason: "perfect" });
    expect(computeRankings(s).every((r) => r.rank === 1)).toBe(true);
    const lost = { ...s, outcome: { score: 9, won: false, reason: "deck" as const } };
    expect(computeRankings(lost).every((r) => r.rank === 2)).toBe(true);
  });

  it("all copies of a needed card thrown away cap that part", () => {
    const s = { ...startGame(2, 11), discards: [card("wind", 3), card("wind", 3)] };
    expect(reachable(s, "wind")).toBe(2);
    expect(maxPossible(s)).toBe(22);
  });
});

describe("timeout", () => {
  it("a silent seat puts away its oldest uncued card (or cues when cues are full) and builds an idle streak", () => {
    let s = { ...startGame(3, 12), cues: 4 };
    s = { ...s, hands: s.hands.map((h, i) => (i === 0 ? h.map((x, j) => (j === 0 ? { ...x, cued: true } : x)) : h)) };
    const chop = s.hands[0][1].card;
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.discards).toEqual([chop]);
    expect(s.idleStreak[0]).toBe(1);
    expect(s.last).toMatchObject({ kind: "discard", timeout: true });
    // cues full → cue the next player's newest card's number
    let t = startGame(3, 13);
    t = applyAction(t, { type: "TIMEOUT", stage: t.stage });
    expect(t.last).toMatchObject({ kind: "cue", seat: 0, target: 1, timeout: true });
    expect(t.cues).toBe(MAX_CUES - 1);
  });

  it("chopIndex is the oldest uncued slot", () => {
    const s = startGame(2, 14);
    const h = s.hands[0].map((x, i) => ({ ...x, cued: i < 2 }));
    expect(chopIndex(h)).toBe(2);
    expect(chopIndex(h.map((x) => ({ ...x, cued: true })))).toBe(-1);
  });
});

describe("knowledge + views", () => {
  it("the view hides my own cards, the deck, seed and rng but keeps my cue marks and teammates' cards", () => {
    let s = startGame(3, 15);
    s = applyAction(s, { type: "CUE", seat: 0, stage: s.stage, target: 1, clue: { kind: "num", num: s.hands[1][0].card.num! } });
    const v = bandView(s, 1);
    expect(v.seed).toBe(0);
    expect(v.rng).toBe(0);
    expect(v.deck).toEqual([]);
    expect(v.deckLeft).toBe(s.deckLeft);
    expect(v.hands[1].every((x) => x.card.part === null && x.card.num === null)).toBe(true);
    expect(v.hands[1][0].nums).toEqual(s.hands[1][0].nums);
    expect(v.hands[0]).toEqual(s.hands[0]);
    expect(v.hands[2]).toEqual(s.hands[2]);
    // none of my real card ids map to a visible identity anywhere in my view
    const json = JSON.stringify(v.hands[1]);
    expect(json).not.toMatch(/"part":"/);
  });

  it("odds use only what the seat can see: a '1' cue at the start is certainly playable", () => {
    let s = withHand(startGame(2, 16), 1, [card("strings", 1), card("brass", 1), card("wind", 4), card("keys", 2), card("drums", 3)]);
    s = applyAction(s, { type: "CUE", seat: 0, stage: s.stage, target: 1, clue: { kind: "num", num: 1 } });
    const v = bandView(s, 1);
    expect(slotOdds(v, 1, 0).play).toBe(1);
    expect(slotOdds(v, 1, 1).play).toBe(1);
    expect(slotOdds(v, 1, 2).play).toBe(0);
    // possibilities exclude cards the seat can see elsewhere
    const poss = possibilities(v, 1, 0);
    expect(poss.every((p) => p.num === 1)).toBe(true);
    expect(poss.reduce((a, p) => a + p.weight, 0)).toBeLessThanOrEqual(15);
  });

  it("bots decide from their own view only (same choice from the full state or the view)", () => {
    let s = startGame(4, 17);
    for (let k = 0; k < 12 && s.phase === "play"; k++) {
      const seat = s.current;
      const a = chooseBotAction(s, seat, 8, seededRng(k + 1));
      const b = chooseBotAction(bandView(s, seat), seat, 8, seededRng(k + 1));
      expect(a).toEqual(b);
      s = applyAction(s, a!);
    }
  });
});

describe("secure def", () => {
  it("parses only well-formed client moves (never TIMEOUT)", () => {
    const s = startGame(3, 18);
    expect(bandSecure.clientAction(s, 0, { type: "PLAY", stage: 0, index: 1 })).toEqual({ type: "PLAY", seat: 0, stage: 0, index: 1 });
    expect(bandSecure.clientAction(s, 0, { type: "CUE", stage: 0, target: 2, clue: { kind: "part", part: "brass" } })).toEqual({ type: "CUE", seat: 0, stage: 0, target: 2, clue: { kind: "part", part: "brass" } });
    expect(bandSecure.clientAction(s, 0, { type: "CUE", stage: 0, target: 2, clue: { kind: "part", part: "kazoo" } })).toBeNull();
    expect(bandSecure.clientAction(s, 0, { type: "CUE", stage: 0, target: 2, clue: { kind: "num", num: 6 } })).toBeNull();
    expect(bandSecure.clientAction(s, 0, { type: "TIMEOUT", stage: 0 })).toBeNull();
    expect(bandSecure.clientAction(s, 0, { type: "PLAY", stage: "0", index: 1 })).toBeNull();
    expect(bandSecure.view(s, 2).hands[2][0].card.num).toBeNull();
    expect(bandSecure.pendingBot(s, new Set([0]))).toBe(0);
    expect(bandSecure.pendingBot(s, new Set([1]))).toBeNull();
  });
});

describe("full games", () => {
  it("all-bot games finish for 2-5 players in both modes with legal moves and consistent scores", () => {
    for (const n of [2, 3, 4, 5])
      for (const mode of ["rehearsal", "concert"] as const) {
        const { state } = playOut(Array(n).fill(6), 100 + n, { mode });
        expect(state.phase).toBe("ended");
        expect(state.outcome!.score).toBe(scoreOf(state));
        const cards = state.hands.reduce((a, h) => a + h.length, 0) + state.deck.length + state.discards.length + scoreOf(state);
        expect(cards).toBe(50);
        const st = blindfoldBandStats(bandView(state, 0), 0);
        expect(st.maxScore).toBe(state.outcome!.score);
        expect(st.gamesWon).toBe(state.outcome!.won ? 1 : 0);
        expect(st[`wins_${n}p`]).toBe(st.gamesWon);
      }
  });

  it("sound cues: a correct play, a finished part and a 삑사리", () => {
    let s = startGame(2, 19);
    s = { ...s, played: { ...s.played, keys: 4 } };
    s = withHand(s, 0, [card("strings", 1), card("keys", 5), card("wind", 3), card("wind", 4), card("drums", 2)]);
    const a = play(s, 0);
    expect(bandSoundCues(s, a)).toEqual([{ name: "play", arg: 1 }]);
    const b = applyAction({ ...a, current: 0, hands: s.hands.slice() }, { type: "PLAY", seat: 0, stage: a.stage, index: 1 });
    expect(bandSoundCues(a, b)).toContainEqual({ name: "finish", arg: 35 });
    const c = play(withHand(b, b.current, [card("drums", 4), card("wind", 1), card("wind", 2), card("wind", 3), card("wind", 4)]), 0);
    expect(bandSoundCues(b, c)).toContain("misplay");
  });
});
