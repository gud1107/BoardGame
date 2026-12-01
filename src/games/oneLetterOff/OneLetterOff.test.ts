import { describe, expect, it } from "vitest";
import { isPureHangulWord } from "@/games/piecesOfLanguage/hangul";
import {
  actError,
  applyAction,
  composeError,
  computeRankings,
  guessError,
  oneView,
  pendingSeats,
  solveGain,
  startGame,
  type Act,
  type GameState,
} from "./engine";
import { CATEGORIES, PUZZLES, VOCAB, diffIndex, puzzlePool } from "./puzzles";
import { botThink, chooseBotAction } from "./bot";
import { oneLetterSecure } from "./secure";
import { oneLetterStats } from "./stats";
import { playOut } from "./selfPlay";

/** All solvers act at once (others pass). */
function step(s: GameState, acts: Record<number, Act>): GameState {
  let n = s;
  for (const seat of pendingSeats(s)) n = applyAction(n, { type: "ACT", seat, stage: n.stage, act: acts[seat] ?? { kind: "pass" } });
  return n;
}
function readyAll(s: GameState): GameState {
  let n = s;
  for (const seat of pendingSeats(s)) n = applyAction(n, { type: "READY", seat, stage: n.stage });
  return n;
}

describe("puzzle bank", () => {
  it("every pair differs in exactly one syllable and is pure Hangul", () => {
    for (const p of PUZZLES) {
      expect(isPureHangulWord(p.answer) && isPureHangulWord(p.shown), p.answer).toBe(true);
      expect(diffIndex(p.answer, p.shown), `${p.answer}/${p.shown}`).toBeGreaterThanOrEqual(0);
      expect(CATEGORIES).toContain(p.category);
    }
  });

  it("has no duplicate answers or puzzles", () => {
    expect(new Set(PUZZLES.map((p) => p.answer)).size).toBe(PUZZLES.length);
    expect(new Set(PUZZLES.map((p) => p.shown)).size).toBe(PUZZLES.length);
  });

  it("no other puzzle answer of the same category fits a puzzle (unfair ambiguity)", () => {
    for (const p of PUZZLES) {
      const rivals = PUZZLES.filter((q) => q.answer !== p.answer && q.category === p.category && diffIndex(p.shown, q.answer) >= 0);
      expect(rivals.map((q) => q.answer), p.shown).toEqual([]);
    }
  });

  it("every difficulty has enough puzzles for 7 rounds", () => {
    for (const d of ["easy", "normal", "hard"] as const) expect(puzzlePool(d).length).toBeGreaterThanOrEqual(14);
  });

  it("bot vocabulary contains every answer", () => {
    const words = new Set(VOCAB.map((v) => v.word));
    for (const p of PUZZLES) expect(words.has(p.answer)).toBe(true);
  });
});

describe("rules", () => {
  const base = () => startGame(3, 42);

  it("starts an auto round with a puzzle and every seat solving", () => {
    const s = base();
    expect(s.phase).toBe("step");
    expect(s.setter).toBe(-1);
    expect(s.puzzle.shown.length).toBeGreaterThanOrEqual(3);
    expect(diffIndex(s.puzzle.answer, s.puzzle.shown)).toBe(s.puzzle.pos);
    expect(pendingSeats(s)).toEqual([0, 1, 2]);
    expect(s.maxSteps).toBe(s.puzzle.shown.length + 3);
  });

  it("guess validation: same length, exactly one syllable changed", () => {
    expect(guessError("디버거", "햄버거")).toBeNull();
    expect(guessError("디버거", "햄버")).not.toBeNull();
    expect(guessError("디버거", "햄버고")).not.toBeNull();
    expect(guessError("디버거", "디버거")).not.toBeNull();
    expect(guessError("디버거", "hamburger")).not.toBeNull();
  });

  it("a probe tells the seat privately; others only learn success/failure", () => {
    let s = base();
    const { pos } = s.puzzle;
    const miss = (pos + 1) % s.puzzle.shown.length;
    s = step(s, { 0: { kind: "probe", pos }, 1: { kind: "probe", pos: miss } });
    expect(s.phase).toBe("reveal");
    expect(s.found).toEqual([true, false, false]);
    expect(s.events.find((e) => e.seat === 0)).toEqual({ seat: 0, kind: "probe", ok: true });
    const v0 = oneView(s, 0);
    const v1 = oneView(s, 1);
    const v2 = oneView(s, 2);
    expect(v0.puzzle.pos).toBe(pos);
    expect(v0.puzzle.answer).toBe("");
    expect(v1.puzzle.pos).toBe(-1);
    expect(v1.probes[1]).toEqual([miss]);
    expect(v2.probes[0]).toEqual([]);
    expect(v2.probes[1]).toEqual([]);
    expect(JSON.stringify(v2.events)).not.toContain('"pos"');
  });

  it("other seats' views don't change when the hidden answer, position or probes change", () => {
    const s = step(base(), { 0: { kind: "probe", pos: 0 }, 1: { kind: "hint" } });
    const twisted: GameState = { ...s, seed: 999, used: [1, 2, 3], puzzle: { ...s.puzzle, answer: "가나다", pos: 2 }, probes: [[2], s.probes[1], []], hints: [[], [{ kind: "cat", value: "동물" }], []] };
    // seat 2 found nothing and took no hint: its view must be identical either way
    expect(JSON.stringify(oneView(twisted, 2))).toBe(JSON.stringify(oneView({ ...s, found: twisted.found }, 2)));
  });

  it("a correct guess ends the round with step-based points; a wrong one costs a point and is public", () => {
    let s = base();
    // give seat 1 a point first so the −1 shows
    s = { ...s, scores: [0, 3, 0] };
    const answer = s.puzzle.answer;
    const wrongWord = s.puzzle.shown.slice(0, s.puzzle.pos) + (s.puzzle.shown[s.puzzle.pos] === "가" ? "나" : "가") + s.puzzle.shown.slice(s.puzzle.pos + 1);
    s = step(s, { 0: { kind: "guess", word: answer }, 1: { kind: "guess", word: wrongWord } });
    expect(s.roundOver).toBe(true);
    expect(s.scores).toEqual([solveGain(1), 2, 0]);
    expect(s.wrong).toEqual([wrongWord]);
    s = readyAll(s);
    expect(s.phase).toBe("roundEnd");
    expect(oneView(s, 2).puzzle.answer).toBe(answer);
    expect(s.history[0].solvers).toEqual([0]);
    s = readyAll(s);
    expect(s.round).toBe(2);
    expect(s.phase).toBe("step");
  });

  it("the same wrong word can't be shouted twice; probes can't repeat", () => {
    let s = base();
    const p = s.puzzle;
    const other = (p.pos + 1) % p.shown.length;
    const w = p.shown.slice(0, other) + (p.shown[other] === "가" ? "나" : "가") + p.shown.slice(other + 1);
    s = readyAll(step(s, { 0: { kind: "guess", word: w }, 1: { kind: "probe", pos: other } }));
    expect(actError(s, 2, { kind: "guess", word: w })).not.toBeNull();
    expect(actError(s, 1, { kind: "probe", pos: other })).not.toBeNull();
  });

  it("whispers: first the category, then the changed letter's initial — only to the taker", () => {
    let s = base();
    s = readyAll(step(s, { 0: { kind: "hint" } }));
    s = step(s, { 0: { kind: "hint" } });
    expect(s.hints[0].map((h) => h.kind)).toEqual(["cat", "cho"]);
    expect(s.hints[0][0].value).toBe(s.puzzle.category);
    expect(oneView(s, 1).hints[0]).toEqual([]);
    expect(actError(readyAll(s), 0, { kind: "hint" })).not.toBeNull();
  });

  it("timeouts pass for idle seats and the round ends unsolved after maxSteps", () => {
    let s = base();
    const max = s.maxSteps;
    for (let i = 0; i < max; i++) {
      s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
      if (i < max - 1) s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    }
    expect(s.roundOver).toBe(true);
    expect(s.solvedBy).toEqual([]);
    expect(s.idleStreak).toEqual([max, max, max]);
  });

  it("rotate mode: each seat composes once, setter scores the goldilocks band", () => {
    let s = startGame(3, 7, { setter: "rotate" });
    expect(s.totalRounds).toBe(3);
    expect(s.phase).toBe("compose");
    expect(s.setter).toBe(0);
    expect(composeError(s, 0, "햄버거", 0, "햄", "음식")).not.toBeNull();
    s = applyAction(s, { type: "COMPOSE", seat: 0, stage: s.stage, answer: "햄버거", pos: 0, syllable: "디", category: "음식" });
    expect(s.puzzle.shown).toBe("디버거");
    expect(pendingSeats(s)).toEqual([1, 2]);
    expect(oneView(s, 1).puzzle.answer).toBe("");
    expect(oneView(s, 0).puzzle.answer).toBe("햄버거");
    // two empty steps, then a solve at step 3 → setter +4
    s = readyAll(step(s, {}));
    s = readyAll(step(s, {}));
    s = step(s, { 1: { kind: "guess", word: "햄버거" } });
    expect(s.scores).toEqual([4, solveGain(3), 0]);
    s = readyAll(readyAll(s));
    expect(s.setter).toBe(1);
  });

  it("rotate mode falls back to auto with 2 players; compose timeout auto-picks", () => {
    expect(startGame(2, 1, { setter: "rotate" }).setter).toBe(-1);
    let s = startGame(4, 1, { setter: "rotate" });
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.phase).toBe("step");
    expect(s.autoComposed).toBe(true);
    expect(s.idleStreak[0]).toBe(1);
  });

  it("rankings share ranks on ties", () => {
    expect(computeRankings({ seatCount: 3, scores: [5, 9, 5] })).toEqual([
      { seat: 1, rank: 1 },
      { seat: 0, rank: 2 },
      { seat: 2, rank: 2 },
    ]);
  });
});

describe("secure def", () => {
  it("parses client actions and rejects server-only ones", () => {
    const s = startGame(2, 3);
    expect(oneLetterSecure.clientAction(s, 0, { type: "ACT", stage: s.stage, act: { kind: "probe", pos: 1 } })).toEqual({ type: "ACT", seat: 0, stage: s.stage, act: { kind: "probe", pos: 1 } });
    expect(oneLetterSecure.clientAction(s, 0, { type: "TIMEOUT", stage: s.stage })).toBeNull();
    expect(oneLetterSecure.clientAction(s, 0, { type: "ACT", stage: s.stage, act: { kind: "probe", pos: "1" } })).toBeNull();
    expect(oneLetterSecure.view(s, 1).seed).toBe(0);
  });
});

describe("bots", () => {
  it("only use their own view (hidden answer changes don't change a fresh bot's first move)", () => {
    const s = startGame(3, 11);
    const a = chooseBotAction(s, 1, 5, () => 0.3);
    const b = chooseBotAction({ ...s, puzzle: { ...s.puzzle, answer: "가나다" } }, 1, 5, () => 0.3);
    expect(a).toEqual(b);
  });

  it("finish every game and produce stats", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { state } = playOut([3, 6, 9], seed);
      expect(state.phase).toBe("ended");
      expect(state.history.length).toBe(state.totalRounds);
      const st = oneLetterStats(oneView(state, 0), 0);
      expect(st.roundsPlayed).toBe(state.totalRounds);
    }
    const { state } = playOut([5, 5, 5, 5], 3, { setter: "rotate" });
    expect(state.phase).toBe("ended");
    expect(state.history.length).toBe(4);
  });

  it("think: knowing the position narrows candidates", () => {
    const s = startGame(2, 5);
    const v = oneView({ ...s, found: [true, false] }, 0);
    const t = botThink(v, 0, 10);
    expect(t.knownPos).toBe(s.puzzle.pos);
    expect(t.candidates.every((c) => c.pos === s.puzzle.pos)).toBe(true);
  });

  it("balance report (self-play)", () => {
    const games = 300;
    let winsHi = 0;
    let stepsSum = 0;
    let rounds = 0;
    let unsolved = 0;
    let early = 0;
    for (let seed = 1; seed <= games; seed++) {
      const { state } = playOut(seed % 2 ? [10, 2] : [2, 10], seed);
      const hi = seed % 2 ? 0 : 1;
      if (state.outcome!.winners.length === 1 && state.outcome!.winners[0] === hi) winsHi++;
      for (const r of state.history) {
        rounds++;
        stepsSum += r.steps;
        if (r.solvers.length === 0) unsolved++;
        if (r.solvers.length && r.steps <= 2) early++;
      }
    }
    let seat0 = 0;
    for (let seed = 1; seed <= games; seed++) {
      const { state } = playOut([5, 5, 5], seed);
      if (state.outcome!.winners.includes(0)) seat0++;
    }
    const report = { lv10vs2: winsHi / games, avgSteps: stepsSum / rounds, unsolved: unsolved / rounds, solvedBy2: early / rounds, seat0of3: seat0 / games };
    console.log("one-letter-off balance", report);
    expect(report.lv10vs2).toBeGreaterThan(0.65);
    expect(report.avgSteps).toBeGreaterThan(2);
    expect(report.unsolved).toBeLessThan(0.3);
  });
});
