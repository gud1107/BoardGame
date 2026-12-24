import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import {
  applyAction,
  computeRankings,
  djOf,
  freqView,
  listenersOf,
  listenRoundsLeft,
  pendingSeats,
  scoreDj,
  scoreNeedle,
  stageDurationMs,
  startGame,
  TARGET_MAX,
  TARGET_MIN,
  winnerSeats,
  zoneOf,
  REVEAL_MS,
  type GameState,
} from "./engine";
import { chooseBotAction, chooseClue, readClue } from "./bot";
import { autoClue, clueKnowledge, clueProblem, poleStem, SPECTRUMS, spectrumOf } from "./spectrums";
import { freqSecure } from "./secure";
import { freqSoundCues } from "./mindFrequencySound";
import { playOut } from "./selfPlay";
import { mindFrequencyStats } from "./stats";

const clue = (s: GameState, text = spectrumOf(s.offer[0]).words[0][0], card = s.offer[0]) => applyAction(s, { type: "CLUE", seat: s.dj, stage: s.stage, card, clue: text });
const tune = (s: GameState, seat: number, pos: number, boost = false) => applyAction(s, { type: "TUNE", seat, stage: s.stage, pos, boost });
const timeout = (s: GameState) => applyAction(s, { type: "TIMEOUT", stage: s.stage });

describe("채널 카드 · 단어 사전", () => {
  it("every card has a sane lexicon whose words are all legal clues on that card", () => {
    expect(SPECTRUMS.length).toBeGreaterThanOrEqual(40);
    SPECTRUMS.forEach((c, i) => {
      expect(c.id).toBe(i);
      expect(c.words.length, c.left).toBeGreaterThanOrEqual(8);
      const keys = new Set<string>();
      for (const [w, p] of c.words) {
        expect(clueProblem(c, w), `${c.left}↔${c.right}: ${w}`).toBeNull();
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(100);
        expect(keys.has(w), `${w} twice on ${c.left}`).toBe(false);
        keys.add(w);
      }
      // the lexicon spans the dial so bots can point anywhere
      const ps = c.words.map(([, p]) => p);
      expect(Math.min(...ps), c.left).toBeLessThanOrEqual(15);
      expect(Math.max(...ps), c.left).toBeGreaterThanOrEqual(85);
    });
  });

  it("clue rules: length, digits, pole stems, position words, profanity", () => {
    const hot = SPECTRUMS[0]; // 차가운 ↔ 뜨거운
    expect(clueProblem(hot, "")).not.toBeNull();
    expect(clueProblem(hot, "   ")).not.toBeNull();
    expect(clueProblem(hot, "사우나")).toBeNull();
    expect(clueProblem(hot, "  사우나   찜질방 ")).toBeNull(); // collapsed → 7 chars
    expect(clueProblem(hot, "가나다라마바사아자차카타파")).not.toBeNull(); // 13
    expect(clueProblem(hot, "73도")).not.toBeNull();
    expect(clueProblem(hot, "뜨거움")).not.toBeNull();
    expect(clueProblem(hot, "아주 차가워")).not.toBeNull();
    expect(clueProblem(hot, "중간")).not.toBeNull();
    expect(clueProblem(hot, "가 운 데")).not.toBeNull();
    expect(clueProblem(hot, "중간고사")).toBeNull(); // only exact position words are banned
    expect(clueProblem(hot, "시발")).not.toBeNull();
    expect(poleStem("큰")).toBe("큰");
    expect(poleStem("차가운")).toBe("차가");
  });

  it("bots read exact, partial and unknown clues differently", () => {
    const hot = SPECTRUMS[0];
    expect(clueKnowledge(hot, "사우나")).toEqual({ kind: "exact", pos: 86 });
    expect(clueKnowledge(hot, "용암")).toEqual({ kind: "exact", pos: 97 });
    expect(clueKnowledge(hot, "라면").kind).toBe("partial"); // shares text with 라면 국물
    expect(clueKnowledge(hot, "고양이").kind).toBe("unknown");
    expect(readClue(hot, "고양이").center).toBe(50);
    expect(autoClue(hot, 87)).toBe("사우나");
  });
});

describe("setup + round flow", () => {
  it("starts in the DJ stage with two offered cards and a target in range", () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = startGame(5, seed, { laps: 2 });
      expect(s.totalRounds).toBe(10);
      expect(s.phase).toBe("clue");
      expect(s.offer).toHaveLength(2);
      expect(new Set(s.offer).size).toBe(2);
      expect(s.target).toBeGreaterThanOrEqual(TARGET_MIN);
      expect(s.target).toBeLessThanOrEqual(TARGET_MAX);
      expect(s.dj).toBe(s.firstDj);
      expect(pendingSeats(s)).toEqual([s.dj]);
      expect(s.boostsLeft).toEqual([2, 2, 2, 2, 2]);
    }
  });

  it("clamps bad options and player counts", () => {
    const s = startGame(99, 3, { laps: 7 as never, clueSeconds: 1 as never, tuneSeconds: 2 as never });
    expect(s.seatCount).toBe(8);
    expect(s.options).toEqual({ laps: 2, clueSeconds: 60, tuneSeconds: 30 });
    expect(startGame(1, 3).seatCount).toBe(2);
  });

  it("only the DJ may send a legal clue for an offered card; the other card goes under the deck", () => {
    const s = startGame(4, 11);
    const listener = listenersOf(s)[0];
    expect(applyAction(s, { type: "CLUE", seat: listener, stage: s.stage, card: s.offer[0], clue: "사우나" })).toBe(s);
    const notOffered = [...Array(SPECTRUMS.length).keys()].find((i) => !s.offer.includes(i))!;
    expect(applyAction(s, { type: "CLUE", seat: s.dj, stage: s.stage, card: notOffered, clue: "사우나" })).toBe(s);
    expect(applyAction(s, { type: "CLUE", seat: s.dj, stage: s.stage, card: s.offer[0], clue: "50" })).toBe(s);
    expect(applyAction(s, { type: "CLUE", seat: s.dj, stage: s.stage + 1, card: s.offer[0], clue: "사우나" })).toBe(s);
    const other = s.offer[1];
    const n = clue(s, "  한겨울   밤 ", s.offer[0]);
    expect(n.phase).toBe("tune");
    expect(n.clue).toBe("한겨울 밤");
    expect(n.card).toBe(s.offer[0]);
    expect(n.deck[n.deck.length - 1]).toBe(other);
    expect(pendingSeats(n).sort()).toEqual(listenersOf(s).sort());
  });

  it("listeners lock once; the DJ can't tune; boosts need a chip; all locked → reveal", () => {
    let s = clue(startGame(3, 5, { laps: 1 }));
    const [a, b] = listenersOf(s);
    expect(tune(s, s.dj, 50)).toBe(s);
    expect(tune(s, a, 101)).toBe(s);
    expect(tune(s, a, 10.5)).toBe(s);
    s = tune(s, a, 40, true);
    expect(s.boostsLeft[a]).toBe(0);
    expect(tune(s, a, 41)).toBe(s);
    expect(s.phase).toBe("tune");
    const before = s;
    s = tune(s, b, 60);
    expect(s.phase).toBe("reveal");
    expect(s.last!.needles.map((n) => n.seat).sort()).toEqual([a, b].sort());
    expect(stageDurationMs(s)).toBe(REVEAL_MS);
    // a boost without chips is refused
    const noChip = { ...before, boostsLeft: before.boostsLeft.map(() => 0) };
    expect(tune(noChip, b, 60, true)).toBe(noChip);
  });

  it("reveal timeout starts the next round with the next DJ; the last one ends the game", () => {
    let s = startGame(3, 21, { laps: 1 });
    const djs: number[] = [];
    for (let r = 0; r < 3; r++) {
      djs.push(s.dj);
      expect(s.dj).toBe(djOf(s, r));
      s = clue(s);
      for (const seat of listenersOf(s)) s = tune(s, seat, 50);
      expect(s.phase).toBe("reveal");
      s = timeout(s);
    }
    expect(s.phase).toBe("ended");
    expect(new Set(djs).size).toBe(3);
    expect(stageDurationMs(s)).toBe(0);
    expect(timeout(s)).toBe(s);
  });

  it("a DJ timeout auto-sends the nearest word, counts as idle and scores the DJ 0", () => {
    let s = startGame(3, 8, { laps: 1 });
    const dj = s.dj;
    const target = s.target;
    s = timeout(s);
    expect(s.phase).toBe("tune");
    expect(s.autoClue).toBe(true);
    expect(s.clue).toBe(autoClue(spectrumOf(s.card!), target));
    expect(s.idleStreak[dj]).toBe(1);
    for (const seat of listenersOf(s)) s = tune(s, seat, target);
    expect(s.last!.djPoints).toBe(0);
    expect(s.scores[dj]).toBe(0);
  });

  it("a tune timeout scores missing needles 0 and marks them idle", () => {
    let s = clue(startGame(4, 9, { laps: 1 }));
    const [a, b, c] = listenersOf(s);
    s = tune(s, a, s.target);
    s = timeout(s);
    expect(s.phase).toBe("reveal");
    const byseat = Object.fromEntries(s.last!.needles.map((n) => [n.seat, n]));
    expect(byseat[b].pos).toBeNull();
    expect(byseat[c].points).toBe(0);
    expect(s.idleStreak[b]).toBe(1);
    expect(s.idleStreak[a]).toBe(0);
    expect(s.last!.allTuned).toBe(false); // missing needles block the bonus
    expect(s.last!.djPoints).toBe(4); // average over locked needles only
  });
});

describe("scoring", () => {
  it("zone edges", () => {
    expect([0, 3, 4, 8, 9, 14, 15, 20, 21, 80].map((d) => zoneOf(d).points)).toEqual([4, 4, 3, 3, 2, 2, 1, 1, 0, 0]);
  });
  it("boost doubles, a boosted miss costs 1, totals never go below 0", () => {
    expect(scoreNeedle(50, 52, true)).toEqual({ dist: 2, base: 4, points: 8 });
    expect(scoreNeedle(50, 90, true)).toEqual({ dist: 40, base: 0, points: -1 });
    expect(scoreNeedle(50, null, true)).toEqual({ dist: null, base: 0, points: 0 });
    let s = clue(startGame(2, 4, { laps: 1 }));
    const l = listenersOf(s)[0];
    const far = s.target > 50 ? 0 : 100;
    s = tune(s, l, far, true);
    expect(s.scores[l]).toBe(0);
  });
  it("DJ: rounded average of base points + all-tuned bonus", () => {
    expect(scoreDj([{ pos: 1, base: 4 }, { pos: 1, base: 3 }, { pos: 1, base: 2 }], false)).toEqual({ points: 4, allTuned: true });
    expect(scoreDj([{ pos: 1, base: 4 }, { pos: 1, base: 1 }], false)).toEqual({ points: 3, allTuned: false }); // 2.5 → 3
    expect(scoreDj([{ pos: 1, base: 1 }, { pos: 1, base: 0 }], false)).toEqual({ points: 1, allTuned: false }); // 0.5 → 1
    expect(scoreDj([{ pos: 1, base: 4 }], true)).toEqual({ points: 0, allTuned: false });
    expect(scoreDj([{ pos: null, base: 0 }], false)).toEqual({ points: 0, allTuned: false });
  });
  it("rankings: score, then perfects, then DJ points, else shared", () => {
    const base = { seatCount: 4, scores: [10, 10, 10, 3], tally: { 0: { perfects: 1, djPoints: 2 }, 1: { perfects: 2, djPoints: 0 }, 2: { perfects: 1, djPoints: 2 } } };
    const r = computeRankings(base);
    expect(r.map((x) => [x.seat, x.rank])).toEqual([
      [1, 1],
      [0, 2],
      [2, 2],
      [3, 4],
    ]);
    // tiebreak #3: smaller total miss distance
    const tied = computeRankings({ seatCount: 2, scores: [9, 9], tally: { 0: { distSum: 40 }, 1: { distSum: 25 } } });
    expect(tied.map((x) => [x.seat, x.rank])).toEqual([
      [1, 1],
      [0, 2],
    ]);
  });
});

describe("views (hidden information)", () => {
  it("non-DJs never see the target, offer, deck or other needles before the reveal", () => {
    let s = startGame(4, 13);
    const l = listenersOf(s);
    const lv = freqView(s, l[0]);
    expect(lv.target).toBe(-1);
    expect(lv.offer).toEqual([]);
    expect(lv.deck).toEqual([]);
    expect(lv.rng).toBe(0);
    expect(lv.seed).toBe(0);
    const dv = freqView(s, s.dj);
    expect(dv.target).toBe(s.target);
    expect(dv.offer).toEqual(s.offer);
    expect(dv.deck).toEqual([]);
    s = clue(s);
    s = tune(s, l[0], 33, true);
    const other = freqView(s, l[1]);
    expect(other.tunes[l[0]]).toEqual({ pos: -1, boost: false });
    expect(other.target).toBe(-1);
    expect(freqView(s, l[0]).tunes[l[0]]).toEqual({ pos: 33, boost: true });
    expect(freqView(s, s.dj).tunes[l[0]]!.pos).toBe(-1);
    s = tune(tune(s, l[1], 40), l[2], 60);
    const open = freqView(s, l[1]);
    expect(open.phase).toBe("reveal");
    expect(open.target).toBe(s.target);
    expect(open.tunes[l[0]]).toEqual({ pos: 33, boost: true });
  });

  it("bots act from their view only and always make legal moves", () => {
    for (let seed = 1; seed < 6; seed++) {
      const { state } = playOut([1, 4, 7, 10, 2, 9], seed, { laps: 2 });
      expect(state.phase).toBe("ended");
      expect(state.history).toHaveLength(12);
      const djCount = Array(6).fill(0);
      for (const h of state.history) djCount[h.dj]++;
      expect(djCount).toEqual([2, 2, 2, 2, 2, 2]);
      expect(state.boostsLeft.every((b) => b === 0)).toBe(true); // bots spend every chip
      expect(winnerSeats(state).length).toBeGreaterThanOrEqual(1);
    }
  });

  it("a bot DJ picks a nearby lexicon word; a bot listener lands near a known clue", () => {
    const rng = seededRng(4);
    const { card, clue: c } = chooseClue([0, 5], 87, 10, rng);
    expect(clueProblem(spectrumOf(card), c)).toBeNull();
    const pos = spectrumOf(card).words.find(([w]) => w === c)![1];
    expect(Math.abs(pos - 87)).toBeLessThanOrEqual(6);
    let s = startGame(2, 30);
    s = { ...s, offer: [0, 1], target: 86 };
    s = applyAction(s, { type: "CLUE", seat: s.dj, stage: s.stage, card: 0, clue: "사우나" });
    const l = listenersOf(s)[0];
    const picks: number[] = [];
    for (let i = 0; i < 40; i++) {
      const a = chooseBotAction(s, l, 10, seededRng(i));
      expect(a?.type).toBe("TUNE");
      if (a?.type === "TUNE") picks.push(a.pos);
    }
    const avg = picks.reduce((x, y) => x + y, 0) / picks.length;
    expect(Math.abs(avg - 86)).toBeLessThan(4);
    expect(chooseBotAction(s, s.dj, 10)).toBeNull();
  });

  it("listenRoundsLeft counts rounds where the seat is not DJ", () => {
    const s = startGame(3, 2, { laps: 2 });
    expect(listenRoundsLeft(s, 0, 0)).toBe(4);
    expect(listenRoundsLeft(s, s.dj, s.totalRounds - 1)).toBe(djOf(s, s.totalRounds - 1) === s.dj ? 0 : 1);
  });
});

describe("secure match + sounds + stats", () => {
  it("parses client actions strictly and never accepts a client TIMEOUT", () => {
    const s = startGame(3, 1);
    expect(freqSecure.clientAction(s, 0, { type: "TIMEOUT", stage: 0 })).toBeNull();
    expect(freqSecure.clientAction(s, 0, { type: "TUNE", stage: 0, pos: 101 })).toBeNull();
    expect(freqSecure.clientAction(s, 0, { type: "TUNE", stage: 0, pos: 5, boost: "yes" })).toEqual({ type: "TUNE", seat: 0, stage: 0, pos: 5, boost: false });
    expect(freqSecure.clientAction(s, 9, { type: "TUNE", stage: 0, pos: 5 })).toBeNull();
    expect(freqSecure.clientAction(s, 1, { type: "CLUE", stage: 0, card: 2, clue: "x".repeat(200) })).toBeNull();
    expect(freqSecure.clientAction(s, 1, { type: "CLUE", stage: 0, card: 2, clue: "사우나" })).toEqual({ type: "CLUE", seat: 1, stage: 0, card: 2, clue: "사우나" });
    expect(freqSecure.timeoutAction({ ...s, phase: "ended" })).toBeNull();
    expect(freqSecure.pendingBot(s, new Set([s.dj]))).toBe(s.dj);
    expect(freqSecure.view(s, (s.dj + 1) % 3).target).toBe(-1);
  });

  it("cue classifier: on air, someone else locked, sweep, next round", () => {
    let s = startGame(3, 6, { laps: 1 });
    const [a, b] = listenersOf(s);
    const t = clue(s);
    expect(freqSoundCues(s, t)).toEqual(["onAir"]);
    const t2 = tune(t, a, 10);
    expect(freqSoundCues(freqView(t, b), freqView(t2, b))).toEqual(["otherLock"]);
    expect(freqSoundCues(freqView(t, a), freqView(t2, a))).toEqual([]); // my own lock clicked locally
    const r = tune(t2, b, 20);
    expect(freqSoundCues(t2, r)).toEqual(["sweep"]);
    expect(freqSoundCues(r, timeout(r))).toEqual(["nextRound"]);
    s = timeout(startGame(3, 6));
    expect(freqSoundCues(startGame(3, 6), s)).toEqual(["timeout"]);
  });

  it("stats come from the finished view", () => {
    const { state } = playOut([8, 8, 8, 8], 77, { laps: 1 });
    const total = [0, 1, 2, 3].reduce((a, seat) => a + mindFrequencyStats(state, seat).gamesWon, 0);
    expect(total).toBeGreaterThanOrEqual(1);
    const st = mindFrequencyStats(freqView(state, 2), 2);
    expect(st.maxScore).toBe(state.scores[2]);
    expect(st.djRounds).toBe(1);
    expect(st.tuned).toBe(3);
    expect(st.wins_4p).toBe(st.gamesWon);
  });
});
