import { describe, expect, it } from "vitest";
import {
  applyAction,
  caveView,
  collapseChance,
  computeRankings,
  HAZARD_COPIES,
  HAZARD_IDS,
  insideSeats,
  pendingSeats,
  RELICS,
  scoreOf,
  spotlightOf,
  startGame,
  TUNING,
  type Card,
  type GameState,
} from "./engine";
import { chooseBotAction } from "./bot";
import { caveSecure } from "./secure";
import { dokkaebiCaveStats } from "./stats";
import { playOut } from "./selfPlay";
import { caveSoundCues } from "./dokkaebiCaveSound";

/** Puts `cards` on top of the deck (test helper — the real deck order comes from the rng). */
function stack(s: GameState, cards: Card[]): GameState {
  return { ...s, deck: [...cards, ...s.deck] };
}
const choose = (s: GameState, seat: number, deeper: boolean) => applyAction(s, { type: "CHOOSE", seat, stage: s.stage, deeper });
const everyone = (s: GameState, deeper: (seat: number) => boolean) => insideSeats(s).reduce((acc, seat) => choose(acc, seat, deeper(seat)), s);

describe("setup", () => {
  it("first night deck: 15 gems + 15 hazards + 2 bonks + 1 relic, first card already turned over", () => {
    const s = startGame(4, 1);
    expect(s.night).toBe(1);
    expect(s.path.length).toBe(1);
    expect(s.deck.length + s.path.length).toBe(TUNING.gems.length + HAZARD_IDS.length * HAZARD_COPIES + TUNING.bonks + 1);
    expect(s.status.every((st) => st === "inside")).toBe(true);
    expect(s.talisman.every(Boolean)).toBe(true);
    expect(pendingSeats(s)).toEqual([0, 1, 2, 3]);
  });

  it("same seed → same game; options are clamped", () => {
    expect(startGame(3, 9).deck).toEqual(startGame(3, 9).deck);
    const s = startGame(12, 1, { nights: 4 as 5, chooseSeconds: 99 as 15 });
    expect(s.seatCount).toBe(8);
    expect(s.options).toEqual({ nights: 5, chooseSeconds: 15 });
    expect(startGame(3, 1, { nights: 3 }).relicPool.map((r) => RELICS[r].value)).toEqual([8]);
  });
});

describe("a step", () => {
  it("gems split evenly among those inside; the remainder stays on the path", () => {
    let s = startGame(3, 2);
    s = { ...s, path: [], pathGems: 0, pouch: [0, 0, 0] };
    s = stack(s, [{ kind: "gem", v: 11 }]);
    s = everyone(s, () => true);
    expect(s.pouch).toEqual([3, 3, 3]);
    expect(s.pathGems).toBe(2);
    expect(s.last?.cardShare).toBe(3);
  });

  it("leavers bank their pouch and split the path; a lone leaver also takes the relics", () => {
    let s = startGame(3, 3);
    s = { ...s, path: [], pathGems: 5, pathRelics: [0], pouch: [4, 6, 2] };
    s = stack(s, [{ kind: "gem", v: 4 }]);
    s = everyone(s, (seat) => seat !== 1);
    expect(s.status[1]).toBe("camp");
    expect(s.chest[1]).toBe(6 + 5);
    expect(s.relics[1]).toEqual([0]);
    expect(s.pathRelics).toEqual([]);
    // the next card went to the two still inside
    expect(s.pouch[0]).toBe(4 + 2);
    expect(s.pouch[2]).toBe(2 + 2);
  });

  it("two leavers split the path and leave the relic behind", () => {
    let s = startGame(3, 4);
    s = { ...s, path: [], pathGems: 5, pathRelics: [0], pouch: [1, 1, 1] };
    s = stack(s, [{ kind: "gem", v: 3 }]);
    s = everyone(s, (seat) => seat === 2);
    expect(s.chest[0]).toBe(1 + 2);
    expect(s.chest[1]).toBe(1 + 2);
    expect(s.pathGems).toBe(1);
    expect(s.pathRelics).toEqual([0]);
    expect(s.relics[0]).toEqual([]);
  });

  it("🔨 뚝딱 doubles the path gems (at least +2)", () => {
    let s = startGame(2, 5);
    s = { ...s, path: [], pathGems: 3 };
    s = stack(s, [{ kind: "bonk" }, { kind: "bonk" }]);
    s = everyone(s, () => true);
    expect(s.pathGems).toBe(6);
    s = { ...s, pathGems: 0 };
    s = everyone(s, () => true);
    expect(s.pathGems).toBe(2);
  });

  it("a hazard seen twice collapses the cave: pouches lost, 🧧 keeps half once, the copy leaves the game", () => {
    let s = startGame(3, 6);
    s = { ...s, path: [{ kind: "hazard", h: "bats" }], pouch: [9, 7, 0], talisman: [true, false, true] };
    expect(collapseChance(s)).toBeGreaterThan(0);
    s = stack(s, [{ kind: "hazard", h: "bats" }]);
    const night = s.night;
    s = everyone(s, () => true);
    expect(s.history[0].bust).toBe("bats");
    expect(s.chest).toEqual([4, 0, 0]);
    expect(s.talisman).toEqual([false, false, true]);
    expect(s.history[0].seats.map((x) => x.status)).toEqual(["saved", "busted", "busted"]);
    expect(s.removed).toEqual(["bats"]);
    expect(s.phase).toBe("review");
    for (let seat = 0; seat < 3; seat++) s = applyAction(s, { type: "READY", seat, stage: s.stage });
    expect(s.night).toBe(night + 1);
    expect(s.deck.concat(s.path).filter((c) => c.kind === "hazard" && c.h === "bats").length).toBe(HAZARD_COPIES - 1);
  });

  it("relics left on the path when the night ends are lost; unrevealed relics come back next night", () => {
    let s = startGame(2, 7);
    s = { ...s, path: [], pathRelics: [0], relicPool: [] };
    s = everyone(s, () => false);
    expect(s.relics[0]).toEqual([]);
    expect(s.history[0].lostRelics).toEqual([0]);
    expect(s.relicPool).toEqual([]);
    let t = startGame(2, 8);
    t = { ...t, path: [], deck: t.deck.filter((c) => c.kind !== "relic"), relicPool: [0] };
    t = everyone(t, () => false);
    t = applyAction(t, { type: "TIMEOUT", stage: t.stage });
    expect(t.relicPool).toEqual([0, 1]);
  });

  it("deck running out walks everyone out with their pouch", () => {
    let s = startGame(2, 9);
    s = { ...s, deck: [], pouch: [5, 3] };
    s = everyone(s, () => true);
    expect(s.chest).toEqual([5, 3]);
    expect(s.last?.exhausted).toBe(true);
  });

  it("TIMEOUT walks silent seats back and counts idle streaks; stale / wrong-phase actions are ignored", () => {
    let s = startGame(3, 10);
    s = choose(s, 0, true);
    const stage = s.stage;
    s = applyAction(s, { type: "TIMEOUT", stage });
    expect(s.idleStreak).toEqual([0, 1, 1]);
    expect(s.status[1]).not.toBe("inside");
    expect(applyAction(s, { type: "CHOOSE", seat: 0, stage, deeper: true })).toBe(s);
    expect(applyAction(s, { type: "READY", seat: 0, stage: s.stage })).toBe(s);
    expect(applyAction(s, { type: "CHOOSE", seat: 1, stage: s.stage, deeper: true })).toBe(s);
  });
});

describe("pick-up spotlight (teaches who the path belongs to)", () => {
  it("a lone leaver taking a relic is a solo jackpot with its own fanfare", () => {
    let s = startGame(3, 21);
    s = { ...s, path: [], pathGems: 4, pathRelics: [1] };
    s = stack(s, [{ kind: "gem", v: 2 }]);
    const next = everyone(s, (seat) => seat !== 0);
    expect(spotlightOf(next.last)).toEqual({ seats: [0], share: 4, relics: [1], solo: true });
    const cues = caveSoundCues(s, next);
    expect(cues).toContain("jackpot");
    expect(cues).not.toContain("leave");
  });

  it("several leavers splitting path gems get a shared pick-up; leaving an empty path is no spotlight", () => {
    let s = startGame(3, 22);
    s = { ...s, path: [], pathGems: 6, pathRelics: [0] };
    s = stack(s, [{ kind: "gem", v: 3 }]);
    const shared = everyone(s, (seat) => seat === 2);
    expect(spotlightOf(shared.last)).toEqual({ seats: [0, 1], share: 3, relics: [], solo: false });
    expect(caveSoundCues(s, shared)).toContain("pickup");
    let e = startGame(3, 23);
    e = { ...e, path: [], pathGems: 0, pathRelics: [] };
    e = stack(e, [{ kind: "gem", v: 3 }]);
    const empty = everyone(e, (seat) => seat === 2);
    expect(spotlightOf(empty.last)).toBeNull();
    expect(caveSoundCues(e, empty)).toContain("leave");
  });
});

describe("views and the secure def", () => {
  it("a view has no seed/rng, a sorted deck with the same make-up, and only my own choice", () => {
    let s = startGame(4, 11);
    s = choose(s, 2, false);
    const v = caveView(s, 1);
    expect(v.seed).toBe(0);
    expect(v.rng).toBe(0);
    expect(v.viewer).toBe(1);
    expect(v.choices).toEqual([null, null, null, null]);
    expect(v.submitted[2]).toBe(true);
    expect(caveView(s, 2).choices[2]).toBe(false);
    expect([...v.deck].sort().length).toBe(s.deck.length);
    expect(collapseChance(v)).toBe(collapseChance(s));
    expect(JSON.stringify(v.deck)).not.toBe(JSON.stringify(s.deck));
  });

  it("bots decide from their own view only", () => {
    let s = startGame(4, 12);
    s = everyone(s, () => true);
    const seqA = [0.3, 0.6, 0.1, 0.9, 0.5];
    const seqB = [...seqA];
    const rA = () => seqA.push(seqA.shift()!) && seqA[0];
    const rB = () => seqB.push(seqB.shift()!) && seqB[0];
    for (const lv of [1, 5, 10]) expect(chooseBotAction(s, 1, lv, rA)).toEqual(chooseBotAction(caveView(s, 1), 1, lv, rB));
  });

  it("parses client actions and rejects TIMEOUT / bad shapes", () => {
    const s = startGame(4, 1);
    expect(caveSecure.clientAction(s, 1, { type: "TIMEOUT", stage: 1 })).toBeNull();
    expect(caveSecure.clientAction(s, 1, { type: "CHOOSE", stage: 1, deeper: "yes" })).toBeNull();
    expect(caveSecure.clientAction(s, 9, { type: "CHOOSE", stage: 1, deeper: true })).toBeNull();
    expect(caveSecure.clientAction(s, 1, { type: "CHOOSE", stage: 1, deeper: true, seat: 0 })).toEqual({ type: "CHOOSE", seat: 1, stage: 1, deeper: true });
    expect(caveSecure.clientAction(s, 2, { type: "READY", stage: 3 })).toEqual({ type: "READY", seat: 2, stage: 3 });
  });
});

describe("whole games", () => {
  it.each([2, 3, 5, 8])("%ip bots finish 5 nights; scores, rankings and stats agree", (n) => {
    const { state, steps } = playOut(Array.from({ length: n }, (_, i) => 1 + ((i * 3) % 10)), 300 + n);
    expect(state.phase).toBe("ended");
    expect(state.history.length).toBe(5);
    expect(steps).toBeLessThan(5000);
    const banked = state.history.reduce((a, h) => a + h.seats.reduce((b, x) => b + x.banked, 0), 0);
    expect(state.chest.reduce((a, b) => a + b, 0)).toBe(banked);
    const ranks = computeRankings(state);
    expect(ranks[0].rank).toBe(1);
    expect(state.outcome!.winners).toContain(ranks[0].seat);
    const st = dokkaebiCaveStats(state, 0);
    expect(st.maxScore).toBe(scoreOf(state, 0));
    expect(st.relics).toBe(state.relics[0].length);
  });

  it("a 3-night game ends after night 3 and uses the three biggest relics", () => {
    const { state } = playOut([6, 6, 6], 42, { nights: 3 });
    expect(state.history.length).toBe(3);
    const seen = new Set(state.relics.flat().concat(state.history.flatMap((h) => h.lostRelics), state.relicPool));
    for (const r of seen) expect(r).toBeGreaterThanOrEqual(2);
  });

  it("everyone READY skips the review timer", () => {
    let s = startGame(3, 13);
    s = everyone(s, () => false);
    expect(s.phase).toBe("review");
    for (let seat = 0; seat < 3; seat++) s = applyAction(s, { type: "READY", seat, stage: s.stage });
    expect(s.night).toBe(2);
    expect(s.phase).toBe("choose");
  });
});
