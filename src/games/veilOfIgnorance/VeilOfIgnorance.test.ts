import { describe, expect, it } from "vitest";
import {
  applyAction,
  computeRankings,
  countBill,
  creedPoints,
  enact,
  hintSize,
  lawsFor,
  MAX_PLAYERS,
  MIN_PLAYERS,
  pendingSeats,
  presentClasses,
  stageDurationMs,
  startGame,
  START_VOICES,
  VEIL_SCHEDULE,
  veilView,
  winnerSeats,
  GENERATIONS,
  LIFE_MS,
  type Ballot,
  type GameState,
  type Side,
} from "./engine";
import { CLASSES, COMPOSITION, CREEDS, ERAS, LAWS, LAW_SLOTS, REVOLT_GAP, lawOf, societyOf } from "./society";
import { billValues, chooseBotAction } from "./bot";
import { creedLean, profileOf, selfLean } from "./profile";
import { playOut } from "./selfPlay";
import { veilSecure } from "./secure";
import { veilSoundCues } from "./veilOfIgnoranceSound";
import { veilStats } from "./stats";

const vote = (s: GameState, seat: number, a: Side = 0, b: Side = 0, loud: -1 | 0 | 1 = -1) => applyAction(s, { type: "VOTE", seat, stage: s.stage, sides: [a, b], loud });
const timeout = (s: GameState) => applyAction(s, { type: "TIMEOUT", stage: s.stage });
const believe = (n: number, seed: number, creed = 0, options = {}) => {
  let s = startGame(n, seed, options);
  for (let i = 0; i < n; i++) s = applyAction(s, { type: "CREED", seat: i, stage: s.stage, creed });
  return s;
};
const votes = (s: GameState, a: Side, b: Side) => {
  let x = s;
  for (let i = 0; i < s.seatCount; i++) x = vote(x, i, a, b);
  return x;
};
const id = (name: string) => LAWS.find((l) => l.name === name)!.id;

describe("cards", () => {
  it("every law helps someone and hurts someone, in every village size it is dealt to", () => {
    for (const l of LAWS) {
      expect(Math.max(...l.deltas), l.name).toBeGreaterThan(0);
      expect(Math.min(...l.deltas), l.name).toBeLessThan(0);
    }
    expect(new Set(LAWS.map((l) => l.name)).size).toBe(LAWS.length);
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
      expect(COMPOSITION[n].reduce((a, b) => a + b, 0)).toBe(n);
      expect(COMPOSITION[n][0]).toBe(1); // always exactly one rich person…
      expect(COMPOSITION[n][4]).toBe(1); // …and one at the bottom
      expect(lawsFor(COMPOSITION[n]).length).toBeGreaterThanOrEqual(2 * 6);
    }
    expect(ERAS.length - 1).toBeGreaterThanOrEqual(5); // no era repeats in a 6-generation game
  });
});

describe("society", () => {
  const five = COMPOSITION[5];
  it("adds laws and era to the base income and never goes below 0", () => {
    expect(societyOf(five, [], 0).income).toEqual([10, 7, 5, 3, 1]);
    expect(societyOf(five, [id("누진세")], 0).income).toEqual([6, 5, 5, 5, 4]);
    expect(societyOf(five, [id("민간 병원")], 0).income[4]).toBe(0);
  });
  it("a gap of REVOLT_GAP starts a revolution: the top class gets 0, everyone else loses 1", () => {
    const s = societyOf(five, [id("가업 세습")], 0); // 15 vs 0
    expect(s.gap).toBe(15);
    expect(s.gap).toBeGreaterThanOrEqual(REVOLT_GAP);
    expect(s.revolt).toBe(true);
    expect(s.before).toEqual([15, 7, 4, 2, 0]);
    expect(s.income).toEqual([0, 6, 3, 1, 0]);
    expect(societyOf(five, [id("규제 폐지")], 0).revolt).toBe(false); // 13 vs 1
  });
  it("classes nobody is born into never count", () => {
    const three = COMPOSITION[3];
    const s = societyOf(three, [id("자유 무역")], 0); // merchants would earn 11 but there are none
    expect(s.max).toBe(12);
    expect(s.avg).toBeCloseTo((12 + 6 + 0) / 3);
  });
  it("creeds read the society that people actually lived in", () => {
    const start = societyOf(five, [], 0);
    expect(CREEDS.map((c) => c.met(start))).toEqual([false, false, false, false, false]);
    const taxed = societyOf(five, [id("누진세")], 0);
    expect(CREEDS[0].met(taxed)).toBe(true);
    expect(CREEDS[2].met(taxed)).toBe(true);
    expect(CREEDS[3].met(taxed)).toBe(false);
    const free = societyOf(five, [id("규제 폐지")], 0);
    expect(CREEDS[3].met(free)).toBe(true);
    expect(CREEDS[4].met(free)).toBe(true);
    expect(CREEDS[4].met(societyOf(five, [id("가업 세습")], 0))).toBe(false); // revolution
  });
});

describe("flow", () => {
  it("creed → vote → life → … → ended, with the promised veil each generation", () => {
    for (const generations of GENERATIONS) {
      let s = believe(5, 7, 1, { generations });
      for (let g = 0; g < generations; g++) {
        expect(s.phase).toBe("vote");
        expect(s.gen).toBe(g);
        expect(s.veil).toBe(VEIL_SCHEDULE[generations][g]);
        expect(lawOf(s.bills[0]).lean).not.toBe(lawOf(s.bills[1]).lean);
        s = votes(s, 1, -1);
        expect(s.phase).toBe("life");
        expect(stageDurationMs(s)).toBe(LIFE_MS);
        s = timeout(s);
      }
      expect(s.phase).toBe("ended");
      expect(stageDurationMs(s)).toBe(0);
      expect(timeout(s)).toBe(s);
    }
  });

  it("clamps bad options and player counts", () => {
    const s = startGame(99, 3, { generations: 50 as never, voteSeconds: 1 as never });
    expect(s.seatCount).toBe(8);
    expect(s.options).toEqual({ generations: 5, voteSeconds: 60 });
    expect(startGame(1, 3).seatCount).toBe(3);
  });

  it("births match the public composition and every hint contains the truth", () => {
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
      let s = believe(n, 100 + n);
      while (s.phase !== "ended") {
        const count = CLASSES.map((c) => s.born.filter((b) => b === c.id).length);
        expect(count).toEqual([...COMPOSITION[n]]);
        const classes = presentClasses(s.comp).length;
        s.hints.forEach((h, seat) => {
          expect(h).toContain(s.born[seat]);
          expect(h).toHaveLength(hintSize(s.veil, classes));
          expect(new Set(h).size).toBe(h.length);
          expect(h.every((c) => s.comp[c] > 0)).toBe(true);
        });
        s = timeout(votes(s, 1, 1));
      }
    }
    expect([0, 1, 2, 3].map((v) => hintSize(v as 0, 5))).toEqual([5, 3, 2, 1]);
    expect([0, 1, 2, 3].map((v) => hintSize(v as 0, 3))).toEqual([3, 2, 2, 1]);
  });

  it("people voting at the same moment never reject each other", () => {
    const s = believe(4, 21);
    const stage = s.stage;
    const a = applyAction(s, { type: "VOTE", seat: 0, stage, sides: [1, 0], loud: -1 });
    const b = applyAction(a, { type: "VOTE", seat: 1, stage, sides: [-1, 0], loud: -1 });
    expect(pendingSeats(b)).toEqual([2, 3]);
    expect(b.stage).toBe(stage); // the clock is not restarted by a vote either
    expect(b.seq).toBe(s.seq + 2);
  });

  it("rejects double votes, stale stages and voices with nothing to amplify", () => {
    const s = believe(3, 5);
    const one = vote(s, 0, 1, 0);
    expect(vote(one, 0, -1, 0)).toBe(one);
    expect(applyAction(s, { type: "VOTE", seat: 1, stage: s.stage - 1, sides: [1, 1], loud: -1 })).toBe(s);
    expect(vote(s, 1, 0, 1, 0)).toBe(s); // voice on an abstained bill
    expect(vote(s, 3, 1, 1)).toBe(s); // no such seat
    expect(applyAction(s, { type: "CREED", seat: 0, stage: s.stage, creed: 2 })).toBe(s);
  });

  it("no voice left → the shout is refused, not silently weakened", () => {
    const s = { ...believe(3, 5), voices: [0, 2, 2] };
    expect(vote(s, 0, 1, 1, 0)).toBe(s);
    expect(vote(s, 0, 1, 1, -1)).not.toBe(s);
  });

  it("a voice counts double, a tie is a rejection, abstaining counts for nobody", () => {
    const b = (a: Side, loud: -1 | 0 | 1 = -1): Ballot => ({ sides: [a, 0], loud });
    expect(countBill([b(1), b(-1)], 0)).toEqual({ yes: 1, no: 1, passed: false });
    expect(countBill([b(1, 0), b(-1)], 0)).toEqual({ yes: 2, no: 1, passed: true });
    expect(countBill([b(1), b(0), b(0), null], 0)).toEqual({ yes: 1, no: 0, passed: true });
    expect(countBill([b(0), null], 0).passed).toBe(false);
  });

  it("the law book keeps the newest four", () => {
    expect(enact([1, 2, 3], [4])).toEqual({ laws: [1, 2, 3, 4], dropped: [] });
    expect(enact([1, 2, 3, 4], [5, 6])).toEqual({ laws: [3, 4, 5, 6], dropped: [1, 2] });
    let s = believe(5, 9, 0, { generations: 6 });
    while (s.phase !== "ended") {
      s = timeout(votes(s, 1, 1));
      expect(s.laws.length).toBeLessThanOrEqual(LAW_SLOTS);
    }
  });

  it("timeouts: random creeds, abstained ballots, idle streaks that reset on a move", () => {
    let s = timeout(startGame(3, 4));
    expect(s.phase).toBe("vote");
    expect(s.creeds.every((c) => c >= 0 && c < CREEDS.length)).toBe(true);
    s = vote(s, 0, 1, 1);
    s = timeout(s);
    expect(s.phase).toBe("life");
    expect(s.idleStreak).toEqual([0, 2, 2]);
    expect(s.history[0].ballots[1]).toEqual({ sides: [0, 0], loud: -1 });
    expect(s.history[0].passed).toEqual([true, true]); // one vote for, none against
    expect(timeout(s).idleStreak).toEqual([0, 2, 2]); // watching a reveal is not idling
  });

  it("whoever lived the lowest class gains a voice, except in the last generation", () => {
    let s = believe(5, 33, 0, { generations: 4 });
    for (let g = 0; g < 4; g++) {
      const poor = s.born.indexOf(4);
      const before = s.voices[poor];
      s = votes(s, -1, -1);
      expect(s.voices[poor]).toBe(before + (g < 3 ? 1 : 0));
      expect(s.history[0].heard).toEqual(g < 3 ? [poor] : []);
      s = timeout(s);
    }
    expect(s.voices.reduce((a, b) => a + b, 0)).toBe(5 * START_VOICES + 3);
  });
});

describe("scoring", () => {
  it("total = incomes + creed points + unspent voices", () => {
    for (let g = 0; g < 30; g++) {
      const s = playOut([5, 5, 5, 5], 300 + g);
      for (const r of computeRankings(s)) {
        const wealth = s.history.reduce((a, h) => a + h.incomes[r.seat], 0);
        const creed = CREEDS[s.creeds[r.seat]];
        const kept = s.history.filter((h) => creed.met(h.society)).length * creed.points;
        expect(r).toMatchObject({ wealth, creed: kept, total: wealth + kept + s.voices[r.seat] });
        expect(creedPoints(s, s.creeds[r.seat])).toBe(kept);
      }
      expect(winnerSeats(s).length).toBeGreaterThan(0);
    }
  });

  it("ties go to creed points, then to the harder lives, then share the rank", () => {
    const s = playOut([5, 5, 5], 11);
    const flat = { ...s, wealth: [10, 10, 10], voices: [1, 1, 1], history: [] };
    expect(computeRankings(flat).map((r) => r.rank)).toEqual([1, 1, 1]);
    const lived = { ...flat, creeds: [3, 3, 3], history: s.history.slice(0, 1) };
    const rows = computeRankings(lived);
    const luck = rows.map((r) => r.luck);
    expect(luck).toEqual([...luck].sort((a, b) => a - b));
  });
});

describe("what each player may see", () => {
  it("never leaks births, decks, creeds, hints or running votes", () => {
    let s = believe(5, 77, 2);
    s = applyAction(s, { type: "VOTE", seat: 1, stage: s.stage, sides: [1, -1], loud: 0 });
    const v = veilView(s, 0);
    expect(v.born).toEqual([]);
    expect(v.lawDeck).toEqual([]);
    expect(v.eraDeck).toEqual([]);
    expect([v.seed, v.rng]).toEqual([0, 0]);
    expect(v.creeds).toEqual([2, -1, -1, -1, -1]);
    expect(v.hints[0]).toEqual(s.hints[0]);
    expect(v.hints.slice(1)).toEqual([[], [], [], []]);
    expect(v.ballots[1]).toEqual({ sides: [0, 0], loud: -1 });
    expect(v.voices).toEqual(Array(5).fill(START_VOICES)); // the spent voice is hidden too
    expect(veilView(s, 1).ballots[1]).toEqual({ sides: [1, -1], loud: 0 });
    expect(veilView(s, 1).voices[1]).toBe(START_VOICES - 1);
  });

  it("shows births after the vote and creeds only at the end", () => {
    let s = votes(believe(4, 8, 3), 1, 1);
    expect(veilView(s, 2).history[0].born).toEqual(s.born);
    expect(veilView(s, 2).creeds).toEqual([-1, -1, 3, -1]);
    expect(veilView(s, 2).born).toEqual([]);
    while (s.phase !== "ended") s = s.phase === "vote" ? votes(s, 0, 0) : timeout(s);
    expect(veilView(s, 2).creeds).toEqual([3, 3, 3, 3]);
  });

  it("the server only accepts well-formed actions for the caller's own seat", () => {
    const s = believe(3, 2);
    const ok = { type: "VOTE", stage: s.stage, sides: [1, -1], loud: 1, seat: 2 };
    expect(veilSecure.clientAction(s, 0, ok)).toEqual({ ...ok, seat: 0 });
    for (const bad of [null, "x", { type: "TIMEOUT", stage: s.stage }, { ...ok, sides: [1] }, { ...ok, sides: [2, 0] }, { ...ok, loud: 2 }, { ...ok, stage: "1" }, { type: "CREED", stage: 0, creed: "0" }]) {
      expect(veilSecure.clientAction(s, 0, bad)).toBeNull();
    }
    expect(applyAction(startGame(3, 1), { type: "CREED", seat: 0, stage: 0, creed: 9 })).toEqual(startGame(3, 1));
  });
});

describe("bots", () => {
  it("finish every village size at every level", () => {
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) for (const lv of [1, 5, 10]) expect(playOut(Array(n).fill(lv), n * 10 + lv).phase).toBe("ended");
  });

  it("decide the same from the full state as from their own view", () => {
    const s = believe(5, 41, 1);
    const rng = () => 0.37;
    expect(chooseBotAction(s, 3, 8, rng)).toEqual(chooseBotAction(veilView(s, 3), 3, 8, rng));
    expect(billValues(veilView(s, 3), 3, 8)).toHaveLength(2);
  });

  it("under the thick veil only the creed speaks; a known birth brings self-interest in", () => {
    const s = believe(5, 41, 0);
    const v: GameState = { ...veilView(s, 0), veil: 0, hints: [[0, 1, 2, 3, 4], [], [], [], []], laws: [], era: 0, bills: [id("규제 폐지"), id("무상 의료")] };
    const [cut, care] = billValues(v, 0, 10);
    expect(cut).toBeLessThan(-2); // deregulation drops the farmer below 3 — this creed says no
    expect(care).toBeGreaterThan(2);
    const rich = { ...v, veil: 3 as const, hints: [[0], [], [], [], []] };
    expect(billValues(rich, 0, 10)[0]).toBeGreaterThan(cut + 2); // knowing they'll be rich pulls the other way
    const nobody = { ...v, creeds: [-1, -1, -1, -1, -1] };
    expect(billValues(nobody, 0, 10)[0]).toBeCloseTo(0, 5); // without a creed the thick veil leaves nothing to gain
  });
});

describe("philosophy card", () => {
  it("reads leanings from the numbers on the card", () => {
    const five = COMPOSITION[5];
    expect(creedLean(0, id("무상 의료"), five)).toBe(1);
    expect(creedLean(2, id("감세"), five)).toBe(-1);
    expect(creedLean(3, id("감세"), five)).toBe(1);
    expect(creedLean(3, id("대운하"), five)).toBe(0);
    expect(creedLean(4, id("상속세"), five)).toBe(-1);
    const g = { hints: [[0], [4]], veil: 3 as const };
    expect(selfLean(g, 0, id("감세"), five)).toBe(1);
    expect(selfLean(g, 1, id("감세"), five)).toBe(-1);
    expect(selfLean({ ...g, veil: 0 }, 0, id("감세"), five)).toBe(0);
  });

  it("someone who never chose is a silent citizen; every profile adds up", () => {
    let s = believe(4, 15);
    while (s.phase !== "ended") s = timeout(s);
    expect(profileOf(s, 0).title).toBe("침묵하는 시민");
    const titles = new Set<string>();
    for (let g = 0; g < 80; g++) {
      const p = playOut([4, 7, 9, 2, 6], 600 + g);
      for (let seat = 0; seat < 5; seat++) {
        const x = profileOf(p, seat);
        titles.add(x.icon);
        expect(x.votes).toBeLessThanOrEqual(p.history.length * 2);
        expect(x.creedYes + x.creedNo).toBeLessThanOrEqual(x.votes);
        expect(x.facts.length).toBeGreaterThan(0);
      }
    }
    expect(titles.size).toBeGreaterThanOrEqual(5); // the card isn't always the same one
  });

  it("stats count what happened", () => {
    const s = playOut([6, 6, 6, 6, 6], 91);
    const all = [0, 1, 2, 3, 4].map((seat) => veilStats(s, seat));
    expect(all.reduce((a, d) => a + d.gamesWon, 0)).toBe(winnerSeats(s).length);
    expect(all.reduce((a, d) => a + d.richLives, 0)).toBe(5);
    expect(all.reduce((a, d) => a + d.sickLives, 0)).toBe(5);
    for (const d of all) expect(Object.values(d).every(Number.isFinite)).toBe(true);
  });
});

describe("sound cues", () => {
  it("others' ballots tock, mine doesn't, a missed vote buzzes, a new generation rings", () => {
    const s = believe(3, 6);
    const v = veilView(s, 0);
    expect(veilSoundCues(v, veilView(vote(s, 1, 1, 1), 0))).toEqual(["otherSeal"]);
    expect(veilSoundCues(v, veilView(vote(s, 0, 1, 1), 0))).toEqual([]);
    const missed = timeout(s);
    expect(veilSoundCues(v, veilView(missed, 0))).toEqual(["timeout"]);
    expect(veilSoundCues(veilView(missed, 0), veilView(timeout(missed), 0))).toEqual(["nextGen"]);
    expect(veilSoundCues(v, v)).toEqual([]);
  });
});
