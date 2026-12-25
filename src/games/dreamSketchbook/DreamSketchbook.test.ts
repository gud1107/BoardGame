import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import CardArt from "./CardArt";
import { CARDS, CARD_COUNT, CLUE_MAX, autoClue, cardWords, clueFit, clueKnownToBots, clueProblem, normalizeClue } from "./cards";
import {
  GHOST_OWNER,
  HAND_SIZE,
  applyAction,
  computeRankings,
  dsView,
  isLegal,
  othersOf,
  pendingSeats,
  revealDurationMs,
  scoreRound,
  stageDurationMs,
  startGame,
  tableSize,
  winnerSeats,
  type EngineAction,
  type GameState,
} from "./engine";
import { chooseBotAction, chooseStory } from "./bot";
import { dreamSecure } from "./secure";
import { playOut } from "./selfPlay";
import { dreamSketchbookStats } from "./stats";
import { dreamSoundCues, DREAM_SKETCHBOOK_SUITE } from "./dreamSketchbookSound";

const must = (s: GameState, a: EngineAction): GameState => {
  const next = applyAction(s, a);
  expect(next, JSON.stringify(a)).not.toBe(s);
  return next;
};

/** story → pick → vote with fixed choices; returns the state at the vote phase */
function toVote(s: GameState): GameState {
  const t = s.teller;
  s = must(s, { type: "TELL", seat: t, step: s.step, card: s.hands[t][0], clue: "잠 못 드는 밤" });
  for (const seat of othersOf(s)) {
    const k = s.seatCount === 3 ? 2 : 1;
    s = must(s, { type: "PICK", seat, step: s.step, cards: s.hands[seat].slice(0, k) });
  }
  expect(s.phase).toBe("vote");
  return s;
}

describe("cards", () => {
  it("has 96 distinct cards with words", () => {
    expect(CARD_COUNT).toBe(96);
    const keys = new Set(CARDS.map((c) => `${c.bg}|${c.subject}|${c.mod}|${c.extra}`));
    expect(keys.size).toBe(CARD_COUNT);
    for (let id = 0; id < CARD_COUNT; id++) {
      expect(cardWords(id).length).toBeGreaterThan(2);
      expect(autoClue(id).length).toBeGreaterThan(0);
      expect(clueProblem(autoClue(id))).toBeNull();
      expect(clueFit(id, autoClue(id))).toBeGreaterThan(0);
    }
  });

  it("paints every card as SVG", () => {
    for (let id = 0; id < CARD_COUNT; id++) {
      const svg = renderToStaticMarkup(createElement(CardArt, { id }));
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).not.toContain("NaN");
      expect(svg).not.toContain("undefined");
    }
  });

  it("checks clues", () => {
    expect(clueProblem("")).not.toBeNull();
    expect(clueProblem("   ")).not.toBeNull();
    expect(clueProblem("가".repeat(CLUE_MAX + 1))).not.toBeNull();
    expect(clueProblem("가".repeat(CLUE_MAX))).toBeNull();
    expect(clueProblem("잠 못 드는 밤 🌙")).toBeNull();
    expect(normalizeClue("  별   밤  ")).toBe("별 밤");
    expect(clueKnownToBots("고래")).toBe("exact");
    expect(clueKnownToBots("뷁뚫쏽")).toBe("unknown");
  });
});

describe("setup + flow", () => {
  it("deals 6 cards each, no duplicates, everyone tells equally often", () => {
    for (const n of [3, 4, 5, 6, 7, 8]) {
      const s = startGame(n, 42 + n, { laps: 2 });
      expect(s.totalRounds).toBe(n * 2);
      const all = [...s.deck, ...s.hands.flat()];
      expect(new Set(all).size).toBe(CARD_COUNT);
      expect(all).toHaveLength(CARD_COUNT);
      for (const h of s.hands) expect(h).toHaveLength(HAND_SIZE);
      const tellers = Array.from({ length: s.totalRounds }, (_, r) => (s.firstTeller + r) % n);
      for (let seat = 0; seat < n; seat++) expect(tellers.filter((t) => t === seat)).toHaveLength(2);
      expect(s.swapsLeft.every((x) => x === 2)).toBe(true);
    }
  });

  it("clamps bad options and player counts", () => {
    const s = startGame(99, 1, { laps: 7 as never, storySeconds: 5 as never });
    expect(s.seatCount).toBe(8);
    expect(s.options.laps).toBe(2);
    expect(s.options.storySeconds).toBe(90);
    expect(startGame(1, 1).seatCount).toBe(3);
  });

  it("runs story → pick → vote → reveal → next round", () => {
    let s = startGame(4, 7);
    expect(pendingSeats(s)).toEqual([s.teller]);
    s = toVote(s);
    expect(s.table).toHaveLength(tableSize(4));
    const tellerCard = s.tellerCard!;
    for (const seat of othersOf(s)) {
      const mine = s.submissions[seat]!;
      const target = s.table.find((c) => !mine.includes(c))!;
      s = must(s, { type: "VOTE", seat, step: s.step, card: target });
    }
    expect(s.phase).toBe("reveal");
    expect(s.last!.tellerCard).toBe(tellerCard);
    expect(stageDurationMs(s)).toBe(revealDurationMs(4));
    const round = s.round;
    s = must(s, { type: "TIMEOUT", step: s.step });
    expect(s.phase).toBe("story");
    expect(s.round).toBe(round + 1);
    for (const h of s.hands) expect(h).toHaveLength(HAND_SIZE);
  });

  it("3 players add two cards each plus one ownerless dream-pile card (6 on the table)", () => {
    let s = startGame(3, 9);
    s = toVote(s);
    expect(s.table).toHaveLength(6);
    expect(s.ghost).not.toBeNull();
    expect(s.table).toContain(s.ghost);
    expect(dsView(s, othersOf(s)[0]).ghost).toBeNull();
    // both voters pick the dream-pile card: none found, nobody gets decoy points for it
    const [a, b] = othersOf(s);
    let r = must(s, { type: "VOTE", seat: a, step: s.step, card: s.ghost! });
    r = must(r, { type: "VOTE", seat: b, step: r.step, card: s.ghost! });
    expect(r.last!.outcome).toBe("none");
    expect(r.last!.decoyVotes).toEqual([0, 0, 0]);
    expect(r.last!.table.find((t) => t.card === s.ghost)!.owner).toBe(GHOST_OWNER);
    expect(dsView(r, a).ghost).toBe(s.ghost);
    expect(startGame(4, 9).ghost).toBeNull();
    const seat = othersOf(s)[0];
    expect(isLegal(s, { type: "VOTE", seat, step: s.step, card: s.submissions[seat]![1] })).toBe(false);
  });

  it("rejects illegal moves", () => {
    let s = startGame(4, 11);
    const t = s.teller;
    const other = othersOf(s)[0];
    expect(isLegal(s, { type: "TELL", seat: other, step: s.step, card: s.hands[other][0], clue: "별" })).toBe(false);
    expect(isLegal(s, { type: "TELL", seat: t, step: s.step, card: s.hands[other][0], clue: "별" })).toBe(false);
    expect(isLegal(s, { type: "TELL", seat: t, step: s.step, card: s.hands[t][0], clue: "" })).toBe(false);
    expect(isLegal(s, { type: "TELL", seat: t, step: s.step + 1, card: s.hands[t][0], clue: "별" })).toBe(false);
    expect(isLegal(s, { type: "SWAP", seat: other, step: s.step, card: s.hands[other][0] })).toBe(false);
    s = must(s, { type: "TELL", seat: t, step: s.step, card: s.hands[t][0], clue: "별" });
    expect(isLegal(s, { type: "PICK", seat: t, step: s.step, cards: [s.hands[t][0]] })).toBe(false);
    expect(isLegal(s, { type: "PICK", seat: other, step: s.step, cards: [s.hands[other][0], s.hands[other][1]] })).toBe(false);
    expect(isLegal(s, { type: "VOTE", seat: other, step: s.step, card: s.tellerCard! })).toBe(false);
    s = must(s, { type: "PICK", seat: other, step: s.step, cards: [s.hands[other][0]] });
    expect(isLegal(s, { type: "PICK", seat: other, step: s.step, cards: [s.hands[other][0]] })).toBe(false);
    expect(isLegal(s, { type: "SWAP", seat: other, step: s.step, card: s.hands[other][0] })).toBe(false);
  });

  it("swaps replace one card and spend a token", () => {
    let s = startGame(4, 13, { laps: 1 });
    const t = s.teller;
    const old = s.hands[t][2];
    s = must(s, { type: "SWAP", seat: t, step: s.step, card: old });
    expect(s.hands[t]).toHaveLength(HAND_SIZE);
    expect(s.hands[t]).not.toContain(old);
    expect(s.discard).toContain(old);
    expect(s.swapsLeft[t]).toBe(0);
    expect(s.step).toBe(0);
    expect(isLegal(s, { type: "SWAP", seat: t, step: s.step, card: s.hands[t][0] })).toBe(false);
  });

  it("story timeout tells automatically and the teller scores 0", () => {
    let s = startGame(4, 15);
    const t = s.teller;
    s = must(s, { type: "TIMEOUT", step: s.step });
    expect(s.phase).toBe("pick");
    expect(s.autoClue).toBe(true);
    expect(s.idleStreak[t]).toBe(1);
    expect(s.clue).toBe(autoClue(s.tellerCard!));
    // nobody submits → random auto picks
    s = must(s, { type: "TIMEOUT", step: s.step });
    expect(s.phase).toBe("vote");
    for (const seat of othersOf(s)) expect(s.submissions[seat]).toHaveLength(1);
    // one finds, one misses, one doesn't vote → split, but the auto teller gets 0
    const [a, b] = othersOf(s);
    s = must(s, { type: "VOTE", seat: a, step: s.step, card: s.tellerCard! });
    const decoy = s.table.find((c) => c !== s.tellerCard && !s.submissions[b]!.includes(c))!;
    s = must(s, { type: "VOTE", seat: b, step: s.step, card: decoy });
    s = must(s, { type: "TIMEOUT", step: s.step });
    expect(s.last!.outcome).toBe("split");
    expect(s.last!.gained[t]).toBe(0);
    expect(s.last!.gained[a]).toBeGreaterThanOrEqual(3);
  });

  it("reshuffles the discard pile when the deck runs out", () => {
    const { state, steps } = playOut([5, 5, 5, 5, 5, 5, 5, 5], 21, { laps: 3 });
    expect(state.phase).toBe("ended");
    expect(steps).toBeGreaterThan(24 * 3);
    expect(state.history).toHaveLength(24);
  });

  it("finishes all-bot games at every size without an illegal move", () => {
    for (const n of [3, 4, 5, 6, 7, 8]) {
      for (const lv of [1, 5, 10]) {
        const { state } = playOut(Array(n).fill(lv), 100 * n + lv, { laps: 1 });
        expect(state.phase).toBe("ended");
        expect(state.history).toHaveLength(n);
        expect(winnerSeats(state).length).toBeGreaterThan(0);
        expect(state.scores.reduce((a, b) => a + b, 0)).toBe(state.history.reduce((a, r) => a + r.gained.reduce((x, y) => x + y, 0), 0));
      }
    }
  });
});

describe("scoring (rulebook §5)", () => {
  const owners = new Map<number, number>([
    [10, 0],
    [11, 1],
    [12, 2],
    [13, 3],
  ]);
  it("split: teller +3, finders +3, decoy owners +1 per vote", () => {
    const r = scoreRound(4, 0, 10, owners, [null, 10, 11, 11], false);
    expect(r.outcome).toBe("split");
    expect(r.gained).toEqual([3, 3 + 2, 0, 0]);
    expect(r.decoyVotes).toEqual([0, 2, 0, 0]);
  });
  it("all found: teller 0, others +2", () => {
    const r = scoreRound(4, 0, 10, owners, [null, 10, 10, 10], false);
    expect(r.outcome).toBe("all");
    expect(r.gained).toEqual([0, 2, 2, 2]);
  });
  it("none found: teller 0, others +2 plus decoy votes", () => {
    const r = scoreRound(4, 0, 10, owners, [null, 12, 13, 11], false);
    expect(r.outcome).toBe("none");
    expect(r.gained).toEqual([0, 3, 3, 3]);
  });
  it("a non-voter still gets the +2 but is outside V", () => {
    const r = scoreRound(4, 0, 10, owners, [null, 10, 10, null], false);
    expect(r.outcome).toBe("all");
    expect(r.gained).toEqual([0, 2, 2, 2]);
  });
  it("no votes → nobody scores; auto story → teller 0", () => {
    expect(scoreRound(4, 0, 10, owners, [null, null, null, null], false)).toMatchObject({ outcome: "novote", gained: [0, 0, 0, 0] });
    expect(scoreRound(4, 0, 10, owners, [null, 10, 11, 11], true).gained[0]).toBe(0);
  });
  it("ties break on finds → decoy votes → teller points", () => {
    const base = { seatCount: 3, scores: [10, 10, 10] };
    const r = computeRankings({ ...base, tally: { 0: { finds: 1 }, 1: { finds: 2 }, 2: { finds: 2, decoyVotes: 1 } } });
    expect(r.map((x) => x.seat)).toEqual([2, 1, 0]);
    const same = computeRankings({ ...base, tally: {} });
    expect(same.every((x) => x.rank === 1)).toBe(true);
  });
});

describe("views + secure", () => {
  it("hides hands, the teller card, submissions and votes until the reveal", () => {
    let s = startGame(4, 31);
    const t = s.teller;
    const [a, b] = othersOf(s);
    s = must(s, { type: "TELL", seat: t, step: s.step, card: s.hands[t][0], clue: "별" });
    s = must(s, { type: "PICK", seat: a, step: s.step, cards: [s.hands[a][0]] });
    const va = dsView(s, a);
    expect(va.deck).toEqual([]);
    expect(va.rng).toBe(0);
    expect(va.seed).toBe(0);
    expect(va.hands[t]).toEqual([]);
    expect(va.hands[a]).toEqual(s.hands[a]);
    expect(va.tellerCard).toBeNull();
    expect(va.submissions[a]).toEqual(s.submissions[a]);
    expect(dsView(s, b).submissions[a]).toEqual([]);
    expect(dsView(s, t).tellerCard).toBe(s.tellerCard);
    for (const seat of othersOf(s)) if (seat !== a) s = must(s, { type: "PICK", seat, step: s.step, cards: [s.hands[seat][0]] });
    s = must(s, { type: "VOTE", seat: a, step: s.step, card: s.tellerCard! });
    expect(dsView(s, b).votes[a]).toBe(-1);
    expect(dsView(s, a).votes[a]).toBe(s.tellerCard);
    expect(JSON.stringify(dsView(s, b))).not.toContain(`"tellerCard":${s.tellerCard}`);
    for (const seat of othersOf(s)) if (seat !== a) s = must(s, { type: "VOTE", seat, step: s.step, card: s.table.find((c) => !s.submissions[seat]!.includes(c))! });
    expect(s.phase).toBe("reveal");
    expect(dsView(s, b).tellerCard).toBe(s.tellerCard);
    expect(dsView(s, b).votes[a]).toBe(s.tellerCard);
  });

  it("bots only use what their own view shows", () => {
    let s = startGame(5, 41);
    for (let i = 0; i < 40 && s.phase !== "ended"; i++) {
      const seat = pendingSeats(s)[0];
      if (seat === undefined) {
        s = must(s, { type: "TIMEOUT", step: s.step });
        continue;
      }
      const mv = chooseBotAction(dsView(s, seat), seat, 7, () => 0.3)!;
      expect(isLegal(s, mv), JSON.stringify(mv)).toBe(true);
      s = applyAction(s, mv);
    }
  });

  it("validates client actions and keys the timer on the phase step", () => {
    const s = startGame(4, 51);
    const def = dreamSecure;
    expect(def.stageKey(s)).toBe("0");
    expect(def.timeoutAction?.(s)).toEqual({ type: "TIMEOUT", step: 0 });
    const ok = def.clientAction(s, s.teller, { type: "TELL", seat: 99, step: 0, card: s.hands[s.teller][0], clue: "별" });
    expect(ok).toMatchObject({ seat: s.teller });
    expect(def.clientAction(s, 0, { type: "PICK", seat: 0, step: 0, cards: [1, 2, 3] })).toBeNull();
    expect(def.clientAction(s, 0, { type: "TIMEOUT", step: 0 })).toBeNull();
    expect(def.clientAction(s, 0, { type: "VOTE", seat: 0, step: 0, card: 999 })).toBeNull();
  });

  it("stats read only the viewer's own tallies", () => {
    const { state } = playOut([5, 5, 5, 5], 61, { laps: 1 });
    const view = dsView(state, 0);
    const st = dreamSketchbookStats(view, 0);
    expect(st.tellRounds).toBe(1);
    expect(st.maxScore).toBe(state.scores[0]);
  });
});

describe("bot + sound", () => {
  it("high-level tellers pick shared words, low-level ones obvious ones", () => {
    const s = startGame(5, 71);
    const hand = s.hands[0];
    const hi = chooseStory(hand, 10, () => 0.5, 5);
    const lo = chooseStory(hand, 1, () => 0.5, 5);
    expect(hand).toContain(hi.card);
    expect(hand).toContain(lo.card);
    expect(clueProblem(hi.clue)).toBeNull();
  });

  it("cues the right sounds for phase changes", () => {
    let s = startGame(4, 81);
    const me = othersOf(s)[0];
    const t = s.teller;
    let prev = dsView(s, me);
    s = must(s, { type: "TELL", seat: t, step: s.step, card: s.hands[t][0], clue: "별" });
    let next = dsView(s, me);
    expect(dreamSoundCues(prev, next)).toEqual(["tell"]);
    prev = next;
    const other = othersOf(s).find((x) => x !== me)!;
    s = must(s, { type: "PICK", seat: other, step: s.step, cards: [s.hands[other][0]] });
    next = dsView(s, me);
    expect(dreamSoundCues(prev, next)).toEqual(["otherSubmit"]);
    prev = next;
    s = must(s, { type: "PICK", seat: me, step: s.step, cards: [s.hands[me][0]] });
    next = dsView(s, me);
    expect(dreamSoundCues(prev, next)).toEqual([]);
    expect(DREAM_SKETCHBOOK_SUITE.bpm).toBe(72);
  });
});
