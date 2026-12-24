import { describe, expect, it } from "vitest";
import {
  allPlays,
  applyAction,
  autoExchange,
  beats,
  bestCombo,
  cardId,
  cardPoints,
  COMPASS,
  computeRankings,
  DECK_SIZE,
  FOX,
  interpretations,
  pendingSeats,
  pointsOf,
  ROPE,
  startGame,
  TIGER,
  tigerView,
  wishForces,
  winnerSeats,
  type Combo,
  type GameState,
} from "./engine";
import { chooseBotAction, handCost } from "./bot";
import { tigerSecure } from "./secure";
import { tigerPassStats } from "./stats";
import { playOut } from "./selfPlay";

/** card id from a short code: "7s" = 7 of 🌸, "As" … suits s(🌸) m(🌿) a(🍁) w(❄️) */
function c(code: string): number {
  const special: Record<string, number> = { compass: COMPASS, rope: ROPE, fox: FOX, tiger: TIGER };
  if (special[code] !== undefined) return special[code];
  const suit = "smaw".indexOf(code.slice(-1));
  const r = code.slice(0, -1);
  const rank = r === "T" ? 10 : r === "J" ? 11 : r === "Q" ? 12 : r === "K" ? 13 : r === "A" ? 14 : Number(r);
  return cardId(suit, rank);
}
const cs = (s: string) => s.split(" ").filter(Boolean).map(c);

/** A play-phase state with hand-made hands; seat `turn` to move, empty table. */
function table(hands: string[], over: Partial<GameState> = {}): GameState {
  const s = startGame(4, 1);
  return {
    ...s,
    phase: "play",
    hands: hands.map(cs),
    pendingDeal: [[], [], [], []],
    grandDecided: [true, true, true, true],
    exchangeDone: [true, true, true, true],
    turn: 0,
    table: [],
    top: null,
    topSeat: -1,
    passes: 0,
    playedAny: [false, false, false, false],
    events: [],
    log: [],
    ...over,
  };
}

const play = (s: GameState, seat: number, cards: string, wish: number | null = null) => applyAction(s, { type: "PLAY", seat, stage: s.stage, cards: cs(cards), wish });
const pass = (s: GameState, seat: number) => applyAction(s, { type: "PASS", seat, stage: s.stage });
const one = (ids: number[], top: Combo | null = null) => bestCombo(ids, top);

describe("deal", () => {
  it("deals 56 distinct cards: 8 first, then 14 after the big-call phase", () => {
    let s = startGame(4, 42);
    expect(s.phase).toBe("grand");
    expect(s.hands.every((h) => h.length === 8)).toBe(true);
    expect(s.pendingDeal.every((h) => h.length === 6)).toBe(true);
    expect(new Set([...s.hands.flat(), ...s.pendingDeal.flat()]).size).toBe(DECK_SIZE);
    for (let p = 0; p < 4; p++) s = applyAction(s, { type: "GRAND", seat: p, call: p === 2 });
    expect(s.phase).toBe("exchange");
    expect(s.hands.every((h) => h.length === 14)).toBe(true);
    expect(s.calls).toEqual(["none", "none", "grand", "none"]);
  });

  it("is deterministic per seed", () => {
    expect(startGame(4, 9).hands).toEqual(startGame(4, 9).hands);
    expect(startGame(4, 9).hands).not.toEqual(startGame(4, 10).hands);
  });

  it("card points add up to 100", () => {
    expect(pointsOf(Array.from({ length: DECK_SIZE }, (_, i) => i))).toBe(100);
    expect(cardPoints(TIGER)).toBe(25);
    expect(cardPoints(FOX)).toBe(-25);
  });
});

describe("combinations", () => {
  it("reads singles, pairs, triples and rejects mixed sets", () => {
    expect(one(cs("7s"))).toMatchObject({ type: "single", rank: 7 });
    expect(one(cs("7s 7m"))).toMatchObject({ type: "pair", rank: 7 });
    expect(one(cs("7s fox"))).toMatchObject({ type: "pair", rank: 7 });
    expect(one(cs("Ks Km fox"))).toMatchObject({ type: "triple", rank: 13 });
    expect(one(cs("7s 8m"))).toBeNull();
    expect(one(cs("7s tiger"))).toBeNull();
    expect(one(cs("rope 2s"))).toBeNull();
    expect(one(cs("7s 7m 7a fox"))).toBeNull(); // no 🦊 four of a kind
  });

  it("full houses — the 🦊 takes the higher reading when ambiguous", () => {
    expect(one(cs("3s 3m 3a 5s 5m"))).toMatchObject({ type: "fullhouse", rank: 3 });
    expect(one(cs("3s 3m 5s 5m fox"))).toMatchObject({ type: "fullhouse", rank: 5 });
    expect(interpretations(cs("3s 3m 5s 5m fox"), null).map((x) => x.rank).sort()).toEqual([3, 5]);
    // must beat the 4-full on the table → only the 5-reading works
    const top = one(cs("4s 4m 4a 9s 9m"))!;
    expect(one(cs("3s 3m 5s 5m fox"), top)).toMatchObject({ rank: 5 });
    expect(one(cs("3s 3m 3a fox 5s"))).toMatchObject({ type: "fullhouse", rank: 3 });
  });

  it("straights: 🧭 as 1, 🦊 fills a gap or extends, never as 1", () => {
    expect(one(cs("compass 2s 3m 4a 5w"))).toMatchObject({ type: "straight", rank: 5, len: 5 });
    expect(one(cs("2s 3m fox 5a 6w"))).toMatchObject({ type: "straight", rank: 6 });
    expect(one(cs("2s 3m 4a 5w fox"))).toMatchObject({ type: "straight", rank: 6 }); // extends on top
    expect(one(cs("Ts Jm Qa Kw fox"))).toMatchObject({ type: "straight", rank: 14 });
    expect(one(cs("Js Qm Ka Aw fox"))).toMatchObject({ type: "straight", rank: 14 }); // only below
    expect(interpretations(cs("2s 3m 4a 5w fox"), null).map((x) => x.rank)).toEqual([6]); // not as 1
    expect(one(cs("2s 3m 5a 6w 8s"))).toBeNull();
  });

  it("stairs (consecutive pairs), with one 🦊", () => {
    expect(one(cs("4s 4m 5s 5m"))).toMatchObject({ type: "stairs", rank: 5, len: 4 });
    expect(one(cs("4s 4m 5s fox 6a 6w"))).toMatchObject({ type: "stairs", rank: 6, len: 6 });
    expect(one(cs("4s 4m 6s 6m"))).toBeNull();
  });

  it("bombs: four of a kind < straight flush; longer flush wins", () => {
    const quad9 = one(cs("9s 9m 9a 9w"))!;
    const quadK = one(cs("Ks Km Ka Kw"))!;
    const sf5 = one(cs("2s 3s 4s 5s 6s"))!;
    const sf6 = one(cs("2m 3m 4m 5m 6m 7m"))!;
    expect(quad9.type).toBe("bomb4");
    expect(sf5.type).toBe("bombSF");
    expect(beats(quadK, quad9)).toBe(true);
    expect(beats(sf5, quadK)).toBe(true);
    expect(beats(quadK, sf5)).toBe(false);
    expect(beats(sf6, one(cs("9a Ta Ja Qa Ka"))!)).toBe(true);
    expect(beats(quad9, one(cs("tiger"))!)).toBe(true);
    expect(beats(one(cs("tiger"))!, quad9)).toBe(false);
  });

  it("🦊 single is ½ above the card it covers, can't cover the 🐯; 🐯 beats everything else", () => {
    const ace = one(cs("As"))!;
    expect(one([FOX], ace)).toMatchObject({ rank: 14.5 });
    expect(one([FOX], null)).toMatchObject({ rank: 1.5 });
    expect(one([FOX], one([TIGER])!)).toBeNull();
    expect(beats(one([TIGER])!, one([FOX], ace)!)).toBe(true);
    expect(beats(one(cs("2s"))!, one([FOX], null)!)).toBe(true);
    expect(beats(one(cs("7s 7m"))!, one(cs("6s 6m 6a"))!)).toBe(false); // shape must match
  });

  it("allPlays finds every shape and respects the table", () => {
    const hand = cs("compass 2s 3m 4a 5w 5s 9s 9m Ks Km Ka fox tiger rope");
    const lead = allPlays(hand, null);
    const types = new Set(lead.map((x) => x.type));
    for (const t of ["single", "pair", "triple", "fullhouse", "straight", "rope"]) expect(types.has(t as never)).toBe(true);
    const onPair = allPlays(hand, one(cs("8a 8w"))!);
    expect(onPair.every((x) => x.type === "pair" && x.rank > 8)).toBe(true);
    expect(onPair.map((x) => x.rank)).toContain(13);
  });
});

describe("exchange", () => {
  it("passes one card to each player and the 🧭 holder leads", () => {
    let s = startGame(4, 7);
    for (let p = 0; p < 4; p++) s = applyAction(s, { type: "GRAND", seat: p, call: false });
    const before = s.hands.map((h) => [...h]);
    const gifts = before.map((h) => autoExchange(h));
    for (let p = 0; p < 4; p++) s = applyAction(s, { type: "EXCHANGE", seat: p, cards: gifts[p] });
    expect(s.phase).toBe("play");
    expect(s.hands[1]).toContain(gifts[0][0]); // 0 → next
    expect(s.hands[2]).toContain(gifts[0][1]); // 0 → partner
    expect(s.hands[3]).toContain(gifts[0][2]); // 0 → previous
    expect(s.received[1]![0]).toBe(gifts[0][0]);
    expect(s.hands.every((h) => h.length === 14)).toBe(true);
    expect(s.hands[s.turn]).toContain(COMPASS);
  });

  it("rejects passing cards you don't hold", () => {
    let s = startGame(4, 7);
    for (let p = 0; p < 4; p++) s = applyAction(s, { type: "GRAND", seat: p, call: false });
    const foreign = s.hands[1].slice(0, 3);
    expect(applyAction(s, { type: "EXCHANGE", seat: 0, cards: foreign })).toBe(s);
  });
});

describe("tricks", () => {
  it("everyone else passing gives the trick to the last player, who leads again", () => {
    let s = table(["5s 9m", "6s 2m", "Ks 3m", "4s 2a"]);
    s = play(s, 0, "5s");
    s = play(s, 1, "6s");
    s = play(s, 2, "Ks");
    s = pass(s, 3);
    s = pass(s, 0);
    expect(s.top).not.toBeNull();
    s = pass(s, 1);
    expect(s.top).toBeNull();
    expect(s.won[2]).toEqual(cs("5s 6s Ks"));
    expect(s.turn).toBe(2);
  });

  it("can't pass while leading; can play again after passing in the same trick", () => {
    let s = table(["5s 9m Qs", "6s 2m", "7s 3m", "4s 2a"]);
    expect(pass(s, 0)).toBe(s);
    s = play(s, 0, "5s");
    s = play(s, 1, "6s");
    s = pass(s, 2);
    s = pass(s, 3);
    s = play(s, 0, "9m");
    expect(s.topSeat).toBe(0);
  });

  it("a player who goes out keeps their unbeaten trick; the lead moves on", () => {
    let s = table(["As", "6s 2m", "7s 3m", "4s 2a"]);
    s = play(s, 0, "As");
    expect(s.out).toEqual([0]);
    expect(s.turn).toBe(1);
    s = pass(s, 1);
    s = pass(s, 2);
    s = pass(s, 3);
    expect(s.won[0]).toEqual(cs("As"));
    expect(s.turn).toBe(1);
  });

  it("🪢 hands the lead to the partner (or past them when they are out)", () => {
    let s = table(["rope 5s", "6s 2m", "7s 3m", "4s 2a"]);
    s = play(s, 0, "rope");
    expect(s.turn).toBe(2);
    expect(s.top).toBeNull();
    let t = table(["rope 5s", "6s 2m", "", "4s 2a"], { out: [2] });
    t = play(t, 0, "rope");
    expect(t.turn).toBe(3);
    // never on top of a play
    let u = table(["5s 9m", "rope 2m", "7s 3m", "4s 2a"]);
    u = play(u, 0, "5s");
    expect(play(u, 1, "rope")).toBe(u);
  });

  it("a 🐯 trick waits for its winner to hand it to an opponent", () => {
    let s = table(["tiger 2s", "Ks 2m", "7s 3m", "4s 2a"]);
    s = play(s, 0, "tiger");
    s = pass(s, 1);
    s = pass(s, 2);
    s = pass(s, 3);
    expect(s.phase).toBe("gift");
    expect(pendingSeats(s)).toEqual([0]);
    expect(applyAction(s, { type: "GIFT", seat: 0, stage: s.stage, to: 2 })).toBe(s); // not the partner
    s = applyAction(s, { type: "GIFT", seat: 0, stage: s.stage, to: 3 });
    expect(s.phase).toBe("play");
    expect(s.won[3]).toContain(TIGER);
    expect(s.turn).toBe(0);
  });
});

describe("🧭 wish", () => {
  it("forces the next player who can to play the wished rank; passing is refused", () => {
    let s = table(["compass 2s", "8s Km", "3m 4m", "4s 2a"]);
    s = play(s, 0, "compass", 8);
    expect(s.wish).toBe(8);
    expect(wishForces(s, 1)).toBe(true);
    expect(pass(s, 1)).toBe(s);
    expect(play(s, 1, "Km")).toBe(s);
    s = play(s, 1, "8s");
    expect(s.wish).toBeNull();
  });

  it("doesn't force a player who can't beat the table with it, and bombs stay optional", () => {
    let s = table(["compass 9s", "Ks 4m", "8s 8m 8a 8w 3s", "4s 2a"]);
    s = play(s, 0, "compass", 8);
    s = play(s, 1, "Ks"); // K on top: seat 2's 8 can't beat it as a single
    expect(wishForces(s, 2)).toBe(false);
    s = pass(s, 2);
    expect(s.wish).toBe(8);
    expect(s.turn).toBe(3);
  });

  it("a leader holding the wished rank must lead it", () => {
    const s = table(["9s 5s", "8s 6m", "3m 4m", "4s 2a"], { wish: 5, wishBy: 2 });
    expect(play(s, 0, "9s")).toBe(s);
    expect(play(s, 0, "5s")).not.toBe(s);
  });
});

describe("💣 bombs", () => {
  it("can be played out of turn on top of a play, never onto an empty table", () => {
    let s = table(["As 2m", "3s 3m 3a 3w 5s", "7s 9m", "4s 2a"]);
    const early = applyAction(s, { type: "PLAY", seat: 1, stage: s.stage, cards: cs("3s 3m 3a 3w") });
    expect(early).toBe(s);
    s = play(s, 0, "As");
    s = applyAction(s, { type: "PLAY", seat: 1, stage: s.stage, cards: cs("3s 3m 3a 3w") });
    expect(s.top?.type).toBe("bomb4");
    expect(s.topSeat).toBe(1);
    expect(s.turn).toBe(2);
    // a non-bomb out of turn is refused
    expect(applyAction(s, { type: "PLAY", seat: 0, stage: s.stage, cards: cs("2m") })).toBe(s);
  });
});

describe("round end", () => {
  it("쌍봉 등정: partners finishing 1-2 score 200 and the round stops", () => {
    let s = table(["As", "2s 3m", "Ks", "4s 5a"], { turn: 0 });
    s = play(s, 0, "As");
    s = pass(s, 1);
    s = pass(s, 2);
    s = pass(s, 3);
    expect(s.turn).toBe(1);
    s = play(s, 1, "2s");
    s = play(s, 2, "Ks");
    expect(s.phase).toBe("roundEnd");
    expect(s.roundResult?.doubleTeam).toBe(0);
    expect(s.scores).toEqual([200, 0]);
  });

  it("the last player's hand goes to the other team and their tricks to the first finisher; calls pay ±", () => {
    let s = table(["As", "Ks", "Qs", "5s Tm"], { calls: ["small", "none", "none", "small"], won: [[], cs("Km"), cs("5m"), cs("Ka")] });
    s = play(s, 0, "As"); // seat 0 out first (call made)
    s = pass(s, 1);
    s = pass(s, 2);
    s = pass(s, 3);
    s = play(s, 1, "Ks"); // out 2nd
    s = pass(s, 2);
    s = pass(s, 3);
    s = play(s, 2, "Qs"); // out 3rd → round ends, seat 3 last
    expect(s.phase).toBe("roundEnd");
    const r = s.roundResult!;
    expect(r.order).toEqual([0, 1, 2, 3]);
    // team 0: A(0) + Qs trick(0) + seat 2's 5m(5) + seat 3's tricks Ka(10) → first finisher (seat 0) = 15
    // team 1: Km(10) + Ks trick(10) + seat 3's hand 5s+Tm (15) goes to team 0
    expect(r.cardPoints).toEqual([5 + 10 + 15, 10 + 10]);
    expect(r.callPoints).toEqual([100, -100]);
  });

  it("the game ends when a team reaches the target with a lead; ties play on", () => {
    let s = table(["As", "2s 3m", "Ks", "4s 5a"], { scores: [400, 0], options: { target: 500, turnSeconds: 30 } });
    s = play(s, 0, "As");
    s = pass(s, 1);
    s = pass(s, 2);
    s = pass(s, 3);
    s = play(s, 1, "2s");
    s = play(s, 2, "Ks");
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.phase).toBe("ended");
    expect(s.outcome?.winnerTeam).toBe(0);
    expect(winnerSeats(s)).toEqual([0, 2]);
    expect(computeRankings(s).map((x) => x.rank)).toEqual([1, 2, 1, 2]);

    let t = table(["As", "2s 3m", "Ks", "4s 5a"], { scores: [400, 600], options: { target: 500, turnSeconds: 30 } });
    t = play(t, 0, "As");
    t = pass(t, 1);
    t = pass(t, 2);
    t = pass(t, 3);
    t = play(t, 1, "2s");
    t = play(t, 2, "Ks");
    expect(t.scores).toEqual([600, 600]);
    t = applyAction(t, { type: "TIMEOUT", stage: t.stage });
    expect(t.phase).toBe("grand"); // tie → another round
    expect(t.round).toBe(2);
  });
});

describe("calls", () => {
  it("a small call is allowed only before your first card", () => {
    const fresh = table(["5s 9m 2s 3s 4s 6m 7m 8m Tm Jm Qm Km Am 2w", "6s 2m", "7s 3m", "4s 2a"]);
    const called = applyAction(fresh, { type: "CALL", seat: 0 });
    expect(called.calls[0]).toBe("small");
    expect(applyAction(called, { type: "CALL", seat: 0 })).toBe(called);
    const after = play(fresh, 0, "5s");
    expect(applyAction(after, { type: "CALL", seat: 0 })).toBe(after);
  });
});

describe("views", () => {
  it("hide other hands, the undealt six and others' pass cards", () => {
    let s = startGame(4, 3);
    const v0 = tigerView(s, 0);
    expect(v0.hands[0]).toEqual(s.hands[0]);
    expect(v0.hands[1].every((x) => x === -1)).toBe(true);
    expect(v0.pendingDeal.flat().every((x) => x === -1)).toBe(true);
    expect(v0.seed).toBe(0);
    expect(v0.rng).toBe(0);
    for (let p = 0; p < 4; p++) s = applyAction(s, { type: "GRAND", seat: p, call: false });
    s = applyAction(s, { type: "EXCHANGE", seat: 1, cards: autoExchange(s.hands[1]) });
    expect(tigerView(s, 0).exchange[1]).toBeNull();
    expect(tigerView(s, 1).exchange[1]).not.toBeNull();
  });
});

describe("secure match", () => {
  it("parses client actions and never accepts TIMEOUT from a device", () => {
    const s = startGame(4, 5);
    expect(tigerSecure.clientAction(s, 0, { type: "TIMEOUT", stage: 0 })).toBeNull();
    expect(tigerSecure.clientAction(s, 0, { type: "PLAY", stage: 1, cards: [99] })).toBeNull();
    expect(tigerSecure.clientAction(s, 0, { type: "GRAND", call: true })).toEqual({ type: "GRAND", seat: 0, call: true });
    expect(tigerSecure.clientAction(s, 9, { type: "CALL" })).toBeNull();
    expect(tigerSecure.pendingBot(s, new Set([2]))).toBe(2);
  });
});

describe("timeouts", () => {
  it("auto-decide every pending phase so a table never stalls", () => {
    let s = startGame(4, 11);
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage }); // grand
    expect(s.phase).toBe("exchange");
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage }); // exchange
    expect(s.phase).toBe("play");
    const lead = s.turn;
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage }); // leader plays lowest single
    expect(s.top).not.toBeNull();
    expect(s.idleStreak[lead]).toBe(2); // exchange + play (a declined big call isn't idle)
  });
});

describe("bots + self-play", () => {
  it("handCost prefers organised hands", () => {
    expect(handCost(cs("2s 3m 4a 5w 6s"))).toBeLessThan(handCost(cs("2s 4m 7a 9w Js")));
    expect(handCost([])).toBeLessThan(0);
  });

  it("bots only ever make legal moves and full games finish with sane scores", () => {
    for (let g = 0; g < 6; g++) {
      const { state } = playOut([g % 10 + 1, 8, (g * 3) % 10 + 1, 5], 300 + g, { target: 300 });
      expect(state.phase).toBe("ended");
      for (const r of state.history) {
        if (r.doubleTeam === null) expect(r.cardPoints[0] + r.cardPoints[1]).toBe(100);
        else expect(r.cardPoints[r.doubleTeam]).toBe(200);
      }
      const sum = state.history.reduce((acc, r) => [acc[0] + r.total[0], acc[1] + r.total[1]], [0, 0]);
      expect(sum).toEqual(state.scores);
      const stats = tigerPassStats(state, 0);
      expect(stats.rounds).toBe(state.history.length);
      expect(stats.gamesWon).toBe(state.outcome!.winnerTeam === 0 ? 1 : 0);
    }
  });

  it("a bot never peeks: its choice is identical from the full state and from its own view", () => {
    let s = startGame(4, 21);
    for (let p = 0; p < 4; p++) s = applyAction(s, { type: "GRAND", seat: p, call: false });
    const seq = () => {
      let x = 0.37;
      return () => (x = (x * 9301 + 49297) % 233280) / 233280;
    };
    expect(chooseBotAction(s, 1, 8, seq())).toEqual(chooseBotAction(tigerView(s, 1), 1, 8, seq()));
  });
});
