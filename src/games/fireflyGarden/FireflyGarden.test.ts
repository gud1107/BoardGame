import { describe, expect, it } from "vitest";
import { CARD_TYPES, DECK, WISHES, cardType, type CardTypeId } from "./cards";
import {
  applyAction,
  canAfford,
  commissionAwards,
  COMPOST_DRAW,
  computeRankings,
  emptyGarden,
  gardenSize,
  gardenView,
  HAND_LIMIT,
  NIGHT_DRAW,
  payLegal,
  pendingSeats,
  powerGain,
  runningScore,
  scoreRow,
  SEED_CAP,
  START_HAND,
  startGame,
  STROLL_TAKE,
  suggestPay,
  tuckedCount,
  wishVp,
  type EngineAction,
  type GameState,
  type Garden,
} from "./engine";
import { chooseBotAction, scoredActions } from "./bot";
import { gardenSecure } from "./secure";
import { fireflyGardenStats } from "./stats";
import { playOut } from "./selfPlay";
import { gardenSoundCuesFor } from "./fireflyGardenSound";

/** First card id of a type that isn't in `exclude`. */
const idOf = (t: CardTypeId, exclude: number[] = []) => DECK.findIndex((x, i) => x === t && !exclude.includes(i));

/** A started game past the wish phase, with seat 0 to act. */
function ready(n = 2, seed = 1): GameState {
  let s = startGame(n, seed);
  for (let seat = 0; seat < n; seat++) s = applyAction(s, { type: "WISH", seat, stage: s.stage, wish: s.wishOffer[seat][0] });
  return { ...s, current: 0, roundStart: 0, turnsThisRound: 0 };
}

/** Hand-builds seat state: hand, garden, seeds (test helper; keeps counts in sync). */
function rig(s: GameState, seat: number, p: { hand?: number[]; garden?: Garden; seeds?: number }): GameState {
  const used = new Set<number>([...(p.hand ?? []), ...(p.garden ? Object.values(p.garden).flat().map((x) => x.c) : [])]);
  const hands = s.hands.map((h, i) => (i === seat && p.hand ? [...p.hand] : h.filter((c) => !used.has(c))));
  const next: GameState = {
    ...s,
    hands,
    handCounts: hands.map((h) => h.length),
    deck: s.deck.filter((c) => !used.has(c)),
    path: s.path.map((c) => (c !== null && used.has(c) ? null : c)),
    gardens: s.gardens.map((g, i) => (i === seat && p.garden ? p.garden : g)),
    seeds: s.seeds.map((x, i) => (i === seat && p.seeds !== undefined ? p.seeds : x)),
  };
  next.deckCount = next.deck.length;
  return next;
}
const planted = (c: number, tucked: number[] = []) => ({ c, tucked, used: 0 });
type ActIn = EngineAction extends infer A ? (A extends EngineAction ? Omit<A, "stage"> : never) : never;
const act = (s: GameState, a: ActIn) => applyAction(s, { ...a, stage: s.stage } as EngineAction);

describe("catalog", () => {
  it("83 cards, 33 types, every card has text, a zone and a sane cost", () => {
    expect(DECK.length).toBe(83);
    expect(Object.keys(CARD_TYPES).length).toBe(33);
    for (const ct of Object.values(CARD_TYPES)) {
      expect(ct.text.length).toBeGreaterThan(0);
      expect(ct.cost).toBeGreaterThanOrEqual(0);
      expect(ct.cost).toBeLessThanOrEqual(6);
      expect([1, 2]).toContain(ct.seed);
    }
  });
});

describe("setup", () => {
  it("deals 6 cards + 2 seeds + 2 wishes each, 3-card path, 2 commissions, wish phase first", () => {
    const s = startGame(4, 42);
    expect(s.phase).toBe("wish");
    expect(s.hands.every((h) => h.length === START_HAND)).toBe(true);
    expect(s.seeds).toEqual([2, 2, 2, 2]);
    expect(s.wishOffer.every((w) => w.length === 2 && w[0] !== w[1])).toBe(true);
    expect(s.path.every((c) => c !== null)).toBe(true);
    expect(new Set(s.commissions).size).toBe(2);
    const all = [...s.deck, ...s.hands.flat(), ...(s.path as number[])];
    expect(new Set(all).size).toBe(DECK.length);
    expect(pendingSeats(s)).toEqual([0, 1, 2, 3]);
  });

  it("same seed → same game; options are clamped", () => {
    expect(startGame(3, 7)).toEqual(startGame(3, 7));
    const s = startGame(9, 1, { rounds: 99 as 10, turnSeconds: 5 as 30 });
    expect(s.seatCount).toBe(5);
    expect(s.options).toEqual({ rounds: 10, turnSeconds: 45 });
    expect(startGame(1, 1, { rounds: 7 }).options.rounds).toBe(7);
  });

  it("wish phase: everyone picks secretly, timeout keeps the first offer, then the round starter acts", () => {
    let s = startGame(3, 5);
    s = act(s, { type: "WISH", seat: 1, wish: s.wishOffer[1][1] });
    expect(s.phase).toBe("wish");
    expect(act(s, { type: "WISH", seat: 1, wish: s.wishOffer[1][0] })).toBe(s); // only once
    expect(act(s, { type: "WISH", seat: 0, wish: "meadow" === s.wishOffer[0][0] || "meadow" === s.wishOffer[0][1] ? "pond" : "meadow" })).toBe(s); // not offered
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.phase).toBe("turn");
    expect(s.wish[0]).toBe(s.wishOffer[0][0]);
    expect(s.wish[1]).toBe(s.wishOffer[1][1]);
    expect(s.idleStreak).toEqual([1, 0, 1]);
    expect(s.current).toBe(s.roundStart);
  });
});

describe("planting and paying", () => {
  it("pays with hand cards by seed value + tokens; every paid card must be needed", () => {
    const tulip = idOf("tulip"); // cost 3
    const heron = idOf("heron"); // seed 2
    const d1 = idOf("dandelion");
    const d2 = idOf("dandelion", [d1]);
    let s = rig(ready(), 0, { hand: [tulip, heron, d1, d2], seeds: 1 });
    expect(payLegal(s, 0, tulip, [heron, d1], 0)).toBe(true);
    expect(payLegal(s, 0, tulip, [heron], 1)).toBe(true);
    expect(payLegal(s, 0, tulip, [heron, d1, d2], 0)).toBe(false); // d2 not needed
    expect(payLegal(s, 0, tulip, [heron, d1], 1)).toBe(false); // token not needed
    expect(payLegal(s, 0, tulip, [d1], 1)).toBe(false); // short
    expect(payLegal(s, 0, tulip, [tulip, d1], 0)).toBe(false); // can't pay with itself
    s = act(s, { type: "PLANT", seat: 0, card: tulip, pay: [heron], seeds: 1 });
    expect(s.gardens[0].meadow.map((p) => p.c)).toEqual([tulip]);
    expect(s.hands[0]).toEqual([d1, d2]);
    expect(s.seeds[0]).toBe(0);
    expect(s.discard).toContain(heron);
    expect(s.current).toBe(1);
  });

  it("canAfford / suggestPay find the cheapest legal payment", () => {
    const owl = idOf("owl"); // cost 6
    const hand = [owl, idOf("tulip"), idOf("lotus"), idOf("dandelion")];
    const s = rig(ready(), 0, { hand, seeds: 1 });
    expect(canAfford(s, 0, owl)).toBe(true); // 2 + 2 + 1 + 1 token = 6
    const p = suggestPay(s, 0, owl)!;
    expect(payLegal(s, 0, owl, p.pay, p.seeds)).toBe(true);
    expect(canAfford(rig(s, 0, { seeds: 0 }), 0, owl)).toBe(false);
  });

  it("🌱 powers fire once on planting (민들레 draws, 산토끼 +2 seeds capped at 8, 고라니 counts groves)", () => {
    const dand = idOf("dandelion");
    let s = rig(ready(), 0, { hand: [dand], seeds: 0 });
    const deck0 = s.deckCount;
    s = act(s, { type: "PLANT", seat: 0, card: dand, pay: [], seeds: 0 });
    expect(s.hands[0].length).toBe(1);
    expect(s.deckCount).toBe(deck0 - 1);
    const rabbit = idOf("rabbit");
    const filler = idOf("tulip");
    let r = rig(ready(), 0, { hand: [rabbit, filler], seeds: 7 });
    r = act(r, { type: "PLANT", seat: 0, card: rabbit, pay: [filler], seeds: 0 });
    expect(r.seeds[0]).toBe(SEED_CAP);
    const deer = idOf("deer");
    const g = emptyGarden();
    g.grove = [planted(idOf("pine")), planted(idOf("fox"))];
    let d = rig(ready(), 0, { hand: [deer], garden: g, seeds: 3 });
    d = act(d, { type: "PLANT", seat: 0, card: deer, pay: [], seeds: 3 });
    expect(d.seeds[0]).toBe(3); // 3 groves incl. itself, cap 3
  });

  it("🦔 고슴도치 tucks one hand card for free, even under itself", () => {
    const hog = idOf("hedgehog");
    const x = idOf("dandelion");
    let s = rig(ready(), 0, { hand: [hog, x], seeds: 3 });
    s = act(s, { type: "PLANT", seat: 0, card: hog, pay: [], seeds: 3, tuck: { card: x, host: hog } });
    expect(s.gardens[0].grove[0].tucked).toEqual([x]);
    expect(s.hands[0]).toEqual([]);
    // a non-hedgehog can't carry a tuck
    const t = rig(ready(), 0, { hand: [idOf("dandelion"), idOf("strider")], seeds: 0 });
    expect(act(t, { type: "PLANT", seat: 0, card: idOf("dandelion"), pay: [], seeds: 0, tuck: { card: idOf("strider"), host: idOf("dandelion") } })).toBe(t);
  });

  it("only the current seat may act; stale stages are ignored", () => {
    const s = ready();
    const c = s.hands[1][0];
    expect(act(s, { type: "STROLL", seat: 1, picks: ["deck", "deck", "deck"] })).toBe(s);
    expect(applyAction(s, { type: "PLANT", seat: 0, stage: s.stage - 1, card: c, pay: [], seeds: 0 })).toBe(s);
  });
});

describe("stroll", () => {
  it("takes 3 from path and/or deck, refills the path, fires my 🔦 and others' 👀", () => {
    const lady = idOf("ladybug");
    const minnow = idOf("minnow");
    const spider = idOf("spider");
    const g0 = emptyGarden();
    g0.meadow = [planted(lady)];
    g0.pond = [planted(minnow)];
    const g1 = emptyGarden();
    g1.grove = [planted(spider)];
    let s = rig(rig(ready(), 0, { hand: [], garden: g0 }), 1, { garden: g1 });
    const path = [...s.path];
    s = act(s, { type: "STROLL", seat: 0, picks: [0, "deck", 2] });
    expect(s.hands[0]).toContain(path[0]);
    expect(s.hands[0]).toContain(path[2]);
    expect(s.hands[0].length).toBe(STROLL_TAKE + 1); // + 송사리
    expect(s.tokens[0]).toBe(1); // 무당벌레
    expect(s.tokens[1]).toBe(1); // 거미
    expect(s.path.every((c) => c !== null)).toBe(true);
    // 거미 is once per round
    const s2 = act(s, { type: "STROLL", seat: 1, picks: ["deck", "deck", "deck"] });
    expect(s2.tokens[1]).toBe(1);
  });

  it("rejects duplicate path picks and wrong counts; stops at the hand limit", () => {
    const s = ready();
    expect(act(s, { type: "STROLL", seat: 0, picks: [0, 0, "deck"] })).toBe(s);
    expect(act(s, { type: "STROLL", seat: 0, picks: ["deck"] })).toBe(s);
    const full = rig(s, 0, { hand: s.deck.slice(0, HAND_LIMIT - 1) });
    const after = act(full, { type: "STROLL", seat: 0, picks: ["deck", "deck", "deck"] });
    expect(after.hands[0].length).toBe(HAND_LIMIT);
    expect(after.events.some((e) => e.k === "full" && e.seat === 0)).toBe(true);
  });
});

describe("compost", () => {
  it("tucks 1–3 cards, 🍂 fires once per host per action, then draws 2; each compost is 1 🌟 at the end", () => {
    const zel = idOf("zelkova"); // 🍂 card + 🌟1
    const a = idOf("dandelion");
    const b = idOf("dandelion", [a]);
    const c = idOf("strider");
    const g = emptyGarden();
    g.grove = [planted(zel)];
    let s = rig(ready(), 0, { hand: [a, b, c], garden: g });
    s = act(s, { type: "COMPOST", seat: 0, tucks: [{ card: a, host: zel }, { card: b, host: zel }, { card: c, host: zel }] });
    expect(s.gardens[0].grove[0].tucked.length).toBe(3);
    expect(s.tokens[0]).toBe(1); // once, not 3×
    expect(s.hands[0].length).toBe(1 + COMPOST_DRAW);
    expect(tuckedCount(s.gardens[0])).toBe(3);
    expect(scoreRow(s, 0).compost).toBe(3);
  });

  it("needs a planted card, at most 3, and cards from my hand", () => {
    const s = ready();
    expect(act(s, { type: "COMPOST", seat: 0, tucks: [{ card: s.hands[0][0], host: s.hands[0][1] }] })).toBe(s);
    const g = emptyGarden();
    g.meadow = [planted(idOf("tulip"))];
    const r = rig(s, 0, { garden: g });
    const h = r.hands[0];
    expect(act(r, { type: "COMPOST", seat: 0, tucks: h.slice(0, 4).map((card) => ({ card, host: idOf("tulip") })) })).toBe(r);
    expect(act(r, { type: "COMPOST", seat: 0, tucks: [{ card: r.hands[1][0], host: idOf("tulip") }] })).toBe(r);
  });
});

describe("night", () => {
  it("after everyone's turn: base draw, 🌙 powers, path withers, next seat starts", () => {
    const sun = idOf("sunflower");
    const bee = idOf("bee");
    const tulip = idOf("tulip");
    const g = emptyGarden();
    g.meadow = [planted(tulip), planted(bee), planted(sun)];
    let s = rig(ready(2), 0, { garden: g, seeds: 0 });
    const hand0 = s.hands[0].length;
    const firstPath = s.path[0];
    s = act(s, { type: "STROLL", seat: 0, picks: ["deck", "deck", "deck"] });
    s = act(s, { type: "STROLL", seat: 1, picks: ["deck", "deck", "deck"] });
    expect(s.round).toBe(2);
    expect(s.roundStart).toBe(1);
    expect(s.current).toBe(1);
    expect(s.seeds[0]).toBe(1); // 해바라기
    expect(s.tokens[0]).toBe(2); // 꿀벌: 튤립 + 해바라기 양옆
    expect(s.hands[0].length).toBe(hand0 + STROLL_TAKE + NIGHT_DRAW);
    expect(s.path).not.toContain(firstPath === null ? -99 : firstPath);
    expect(s.events.some((e) => e.k === "night")).toBe(true);
  });

  it("conditional powers: 나비 needs all three zones, 송이버섯 needs compost, 여우 catches up", () => {
    const bf = idOf("butterfly");
    const g = emptyGarden();
    g.meadow = [planted(bf)];
    const s = rig(ready(2), 0, { garden: g });
    expect(powerGain(s, 0, cardType(bf).power, s.gardens[0].meadow[0]).vp).toBe(0);
    g.pond = [planted(idOf("strider"))];
    g.grove = [planted(idOf("pine"))];
    expect(powerGain(rig(s, 0, { garden: g }), 0, cardType(bf).power, g.meadow[0]).vp).toBe(1);
    const mt = idOf("matsutake");
    expect(powerGain(s, 0, cardType(mt).power, planted(mt)).vp).toBe(0);
    expect(powerGain(s, 0, cardType(mt).power, planted(mt, [-1])).vp).toBe(1);
    const fox = idOf("fox");
    const gf = emptyGarden();
    gf.grove = [planted(fox)];
    const behind = rig(rig(ready(3), 0, { garden: gf }), 1, { garden: { ...emptyGarden(), meadow: [planted(idOf("heron"))] } });
    expect(powerGain(behind, 0, cardType(fox).power, gf.grove[0]).vp).toBeGreaterThanOrEqual(1);
    const ahead = { ...behind, tokens: [50, 0, 0] };
    expect(powerGain(ahead, 0, cardType(fox).power, gf.grove[0]).vp).toBe(0);
  });

  it("ends after the last night with a full score breakdown", () => {
    const { state } = playOut([5, 5, 5], 77, { rounds: 7 });
    expect(state.phase).toBe("ended");
    expect(state.round).toBe(7);
    for (let seat = 0; seat < 3; seat++) {
      const r = state.outcome!.scores[seat];
      expect(r.total).toBe(r.printed + r.tokens + r.compost + r.endPowers + r.wish + r.commissions);
    }
    expect(state.outcome!.winners.length).toBeGreaterThanOrEqual(1);
    expect(pendingSeats(state)).toEqual([]);
  });
});

describe("scoring", () => {
  it("wishes pay 5 / 9 at their tiers", () => {
    const g = emptyGarden();
    g.pond = [0, 1, 2, 3].map(() => planted(-1));
    expect(wishVp("pond", g)).toBe(WISHES.pond.tiers[0][1]);
    g.pond = [0, 1, 2, 3, 4, 5].map(() => planted(-1));
    expect(wishVp("pond", g)).toBe(9);
    expect(wishVp("meadow", g)).toBe(0);
    expect(wishVp("even", g)).toBe(0);
  });

  it("commissions: 1st 6 / 2nd 3, ties split (floored), need at least 1; 2 players 5 / 2", () => {
    const mk = (counts: number[]) => {
      const s = startGame(counts.length, 3);
      return { ...s, gardens: counts.map((n) => ({ ...emptyGarden(), pond: Array.from({ length: n }, () => planted(idOf("strider"))) })) };
    };
    expect(commissionAwards("pond", mk([3, 1, 0]))).toEqual([6, 3, 0]);
    expect(commissionAwards("pond", mk([2, 2, 1]))).toEqual([4, 4, 0]);
    expect(commissionAwards("pond", mk([1, 0, 0]))).toEqual([6, 0, 0]);
    expect(commissionAwards("pond", mk([2, 1, 1]))).toEqual([6, 1, 1]);
    expect(commissionAwards("pond", mk([2, 3]))).toEqual([2, 5]);
    expect(commissionAwards("pond", mk([0, 0]))).toEqual([0, 0]);
  });

  it("ranking ties break on garden size, then seeds + hand", () => {
    const s = startGame(3, 9);
    const scores = [10, 10, 10].map((total) => ({ printed: total, tokens: 0, compost: 0, endPowers: 0, wish: 0, commissions: 0, total }));
    const g1 = { ...emptyGarden(), meadow: [planted(idOf("dandelion"))] };
    const t = { ...s, gardens: [emptyGarden(), g1, emptyGarden()], seeds: [5, 0, 0], handCounts: [0, 0, 0] };
    const r = computeRankings(t, scores);
    expect(r.map((x) => [x.seat, x.rank])).toEqual([
      [1, 1],
      [0, 2],
      [2, 3],
    ]);
  });
});

describe("timeouts and views", () => {
  it("a silent turn strolls blind from the deck and counts idle", () => {
    const s = ready();
    const t = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(t.hands[0].length).toBe(s.hands[0].length + STROLL_TAKE);
    expect(t.idleStreak[0]).toBe(1);
    expect(t.events.some((e) => e.k === "timeout")).toBe(true);
    expect(applyAction(t, { type: "TIMEOUT", stage: s.stage })).toBe(t); // stale
  });

  it("gardenView hides rng, deck, others' hands/wishes, compost faces and blind draws", () => {
    let s = ready(3);
    s = act(s, { type: "STROLL", seat: 0, picks: [1, "deck", "deck"] });
    const v = gardenView(s, 1);
    expect(v.seed).toBe(0);
    expect(v.rng).toBe(0);
    expect(v.deck).toEqual([]);
    expect(v.discard).toEqual([]);
    expect(v.hands[0]).toEqual([]);
    expect(v.hands[1]).toEqual(s.hands[1]);
    expect(v.handCounts).toEqual(s.handCounts);
    expect(v.wish[0]).toBeNull();
    expect(v.wishOffer[0]).toEqual([]);
    const ev = v.events.find((e) => e.k === "stroll")!;
    expect(ev.k === "stroll" && ev.took.slice(1)).toEqual([-1, -1]);
    expect(ev.k === "stroll" && ev.took[0]).toBeGreaterThanOrEqual(0);
    const own = gardenView(s, 0).events.find((e) => e.k === "stroll")!;
    expect(own.k === "stroll" && own.took.every((c) => c >= 0)).toBe(true);
    const { state } = playOut([3, 3], 5, { rounds: 7 });
    expect(gardenView(state, 0).wish[1]).toBe(state.wish[1]); // revealed at the end
  });
});

describe("bots, secure, stats, sounds", () => {
  it("bots only make legal moves and finish 2–5 player games", () => {
    for (const n of [2, 3, 4, 5]) {
      const { state, steps } = playOut(Array.from({ length: n }, (_, i) => 1 + ((i * 3) % 10)), 100 + n);
      expect(state.phase).toBe("ended");
      expect(steps).toBeGreaterThan(n * 10);
      for (let seat = 0; seat < n; seat++) expect(gardenSize(state.gardens[seat])).toBeGreaterThan(0);
    }
  });

  it("bots decide from their own view (same move whatever is hidden)", () => {
    const s = ready(3, 11);
    const a = chooseBotAction(s, 0, 10, () => 0.5);
    const hiddenSwap = { ...s, deck: [...s.deck].reverse(), hands: s.hands.map((h, i) => (i === 0 ? h : [...h].reverse())) };
    expect(chooseBotAction(hiddenSwap, 0, 10, () => 0.5)).toEqual(a);
    expect(scoredActions(s, 0, 8).length).toBeGreaterThan(2);
  });

  it("secure def parses client actions and rejects junk / TIMEOUT", () => {
    const s = ready();
    expect(gardenSecure.clientAction(s, 0, { type: "STROLL", stage: s.stage, picks: ["deck", 0, 1] })).toEqual({ type: "STROLL", seat: 0, stage: s.stage, picks: ["deck", 0, 1] });
    expect(gardenSecure.clientAction(s, 0, { type: "PLANT", stage: s.stage, card: 3, pay: [1, 2], seeds: 0 })).toMatchObject({ type: "PLANT", card: 3, tuck: null });
    expect(gardenSecure.clientAction(s, 0, { type: "COMPOST", stage: s.stage, tucks: [{ card: 1, host: 2 }] })).toMatchObject({ type: "COMPOST" });
    expect(gardenSecure.clientAction(s, 0, { type: "WISH", stage: s.stage, wish: "nope" })).toBeNull();
    expect(gardenSecure.clientAction(s, 0, { type: "TIMEOUT", stage: s.stage })).toBeNull();
    expect(gardenSecure.clientAction(s, 0, { type: "STROLL", stage: s.stage, picks: ["deck", "deck", "deck", "deck"] })).toBeNull();
    expect(gardenSecure.clientAction(s, 9, { type: "STROLL", stage: s.stage, picks: [] })).toBeNull();
  });

  it("stats keys come out of a finished game", () => {
    const { state } = playOut([6, 6, 6, 6], 31);
    const st = fireflyGardenStats(gardenView(state, 2), 2);
    expect(st.maxScore).toBe(state.outcome!.scores[2].total);
    expect(st.planted).toBeGreaterThan(0);
    expect(st.wins_4p).toBe(state.outcome!.winners.includes(2) ? 1 : 0);
    expect(runningScore(state, 2)).toBeLessThanOrEqual(st.maxScore + 0);
  });

  it("sound cues: my plant, others' stroll, night glow, final fanfare", () => {
    const tulip = idOf("tulip");
    const s = rig(ready(), 0, { hand: [tulip, idOf("heron")], seeds: 1 });
    const t = act(s, { type: "PLANT", seat: 0, card: tulip, pay: [idOf("heron")], seeds: 1 });
    expect(gardenSoundCuesFor(0)(s, t)).toEqual(expect.arrayContaining(["plant", "pay"]));
    expect(gardenSoundCuesFor(1)(s, t)).toContain("plantOther");
    const u = act(t, { type: "STROLL", seat: 1, picks: ["deck", "deck", "deck"] });
    expect(gardenSoundCuesFor(0)(t, u)).toEqual(expect.arrayContaining(["strollOther", "night"]));
    const { state } = playOut([4, 4], 3, { rounds: 7 });
    const before = { ...state, phase: "turn" as const, evSeq: state.evSeq };
    const cue = gardenSoundCuesFor(0)(before, state);
    expect(cue.some((c) => c === "victory" || c === "defeat")).toBe(true);
  });
});
