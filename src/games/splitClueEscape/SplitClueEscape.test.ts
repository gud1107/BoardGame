import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import {
  addMinutes,
  answerOf,
  applyAction,
  computeRankings,
  deadline,
  DIFFICULTY,
  doorCode,
  hintTexts,
  holdingsOf,
  isStateSyncStale,
  makeCodeClueSet,
  maxHints,
  normalizeOptions,
  solveWirePage,
  startGame,
  stars,
  type Difficulty,
  type EscapeState,
} from "./engine";
import { botClueLines, botOperatorPlan, wrongAnswer } from "./bot";
import { playOut } from "./selfPlay";
import { escapeSoundCues } from "./splitClueEscapeSound";
import { splitClueEscapeStatDetails } from "./stats";

const DIFFS: Difficulty[] = ["easy", "normal", "hard"];
const answer = (s: EscapeState, value = answerOf(s, s.stage), at = 1000) => applyAction(s, { type: "answer", seat: s.puzzles[s.stage].operator, stage: s.stage, value, at });

describe("setup", () => {
  it("is deterministic per seed and always ends with the door", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const a = startGame(3, seed, { difficulty: "normal" });
      const b = startGame(3, seed, { difficulty: "normal" });
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(a.puzzles).toHaveLength(6);
      expect(a.puzzles[5].kind).toBe("door");
      expect(new Set(a.puzzles.map((p) => p.kind)).size).toBe(6);
    }
  });

  it("gives the operator role to human seats only (when there are humans)", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = startGame(4, seed, {}, [1, 2, 3]);
      expect(s.puzzles.every((p) => p.operator === 0)).toBe(true);
      const t = startGame(4, seed, {}, [2, 3]);
      expect(t.puzzles.every((p) => p.operator === 0 || p.operator === 1)).toBe(true);
      expect(new Set(t.puzzles.map((p) => p.operator)).size).toBe(2);
    }
  });

  it("normalizes options", () => {
    expect(normalizeOptions(null)).toEqual({ difficulty: "normal", theme: "random" });
    expect(normalizeOptions({ difficulty: "nope" as Difficulty, theme: "lab" })).toEqual({ difficulty: "normal", theme: "lab" });
  });
});

describe("puzzle generation", () => {
  it("code clues always pin down exactly one code, and every seat holds one", () => {
    for (let seed = 1; seed <= 120; seed++) {
      const rng = seededRng(seed);
      const L = seed % 2 ? 3 : 4;
      const code = Array.from({ length: L }, () => Math.floor(rng() * 10));
      const set = makeCodeClueSet(rng, code, 4);
      expect(set.remaining).toBe(1);
      expect(set.texts.length).toBeGreaterThanOrEqual(4);
    }
    for (let seed = 1; seed <= 20; seed++) {
      for (const n of [2, 3, 4]) {
        const s = startGame(n, seed, { difficulty: "hard" });
        const code = s.puzzles.find((p) => p.kind === "code")!;
        if (code.kind !== "code") throw new Error();
        for (let seat = 0; seat < n; seat++) expect(code.clues.some((c) => c.seat === seat)).toBe(true);
      }
    }
  });

  it("wires: the stored answer is what the matching page says", () => {
    for (let seed = 1; seed <= 80; seed++) {
      const s = startGame(2 + (seed % 3), seed, { difficulty: DIFFS[seed % 3] });
      const p = s.puzzles.find((x) => x.kind === "wires")!;
      if (p.kind !== "wires") throw new Error();
      const page = p.pages.find((pg) => pg.count === p.wires.length)!;
      expect(page).toBeTruthy();
      expect(solveWirePage(page, p.wires).index).toBe(p.answer);
      expect(p.answer).toBeGreaterThanOrEqual(0);
      expect(p.answer).toBeLessThan(p.wires.length);
      // every page is held by someone other than the operator
      const held = p.pageHolders.flatMap((h) => h.pages).sort();
      expect(held).toEqual(p.pages.map((_, i) => i));
      expect(p.pageHolders.every((h) => h.seat !== p.operator)).toBe(true);
    }
  });

  it("map and clock: notes move the answer and stay on the board", () => {
    for (let seed = 1; seed <= 80; seed++) {
      const n = 2 + (seed % 3);
      const s = startGame(n, seed, { difficulty: DIFFS[seed % 3] });
      const m = s.puzzles.find((x) => x.kind === "map")!;
      if (m.kind !== "map") throw new Error();
      const dr = m.notes.reduce((a, x) => a + x.dr, 0);
      const dc = m.notes.reduce((a, x) => a + x.dc, 0);
      expect(m.answer).toEqual([m.mark[0] + dr, m.mark[1] + dc]);
      expect(m.answer.every((v) => v >= 0 && v < m.size)).toBe(true);
      expect(m.landmarks.some((l) => (l.r === m.answer[0] && l.c === m.answer[1]) || (l.r === m.mark[0] && l.c === m.mark[1]))).toBe(false);
      expect(m.viewer).not.toBe(m.operator);
      if (s.options.difficulty === "easy") expect(m.notes).toHaveLength(0);
      const c = s.puzzles.find((x) => x.kind === "clock")!;
      if (c.kind !== "clock") throw new Error();
      expect(c.answer).toEqual(addMinutes(c.shown, c.notes.reduce((a, x) => a + x.shiftMin, 0)));
      expect(c.answer.h).toBeGreaterThanOrEqual(1);
      expect(c.answer.h).toBeLessThanOrEqual(12);
    }
  });

  it("symbols: every position is held by exactly one non-operator, keypad has the answer + twins", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = startGame(2 + (seed % 3), seed, { difficulty: DIFFS[seed % 3] });
      const p = s.puzzles.find((x) => x.kind === "symbols")!;
      if (p.kind !== "symbols") throw new Error();
      expect(p.parts.flatMap((x) => x.positions).sort()).toEqual(p.seq.map((_, i) => i));
      expect(p.parts.every((x) => x.seat !== p.operator)).toBe(true);
      expect(p.keypad).toHaveLength(9);
      for (const sym of p.seq) expect(p.keypad).toContain(sym);
    }
  });

  it("door: fragments cover all five shapes and spell the door code", () => {
    const s = startGame(3, 7);
    expect(new Set(s.fragments.map((f) => f.shape)).size).toBe(5);
    expect(new Set(s.fragments.map((f) => f.fromStage))).toEqual(new Set([0, 1, 2, 3, 4]));
    expect(answerOf(s, 5)).toBe(doorCode(s).join(""));
  });

  it("addMinutes wraps a 12-hour dial", () => {
    expect(addMinutes({ h: 11, m: 50 }, 20)).toEqual({ h: 12, m: 10 });
    expect(addMinutes({ h: 12, m: 10 }, -20)).toEqual({ h: 11, m: 50 });
    expect(addMinutes({ h: 1, m: 0 }, -90)).toEqual({ h: 11, m: 30 });
  });
});

describe("actions", () => {
  it("only the operator can answer, and only for the current stage", () => {
    const s = startGame(3, 11);
    const op = s.puzzles[0].operator;
    const other = (op + 1) % 3;
    expect(applyAction(s, { type: "answer", seat: other, stage: 0, value: answerOf(s, 0), at: 10 })).toBe(s);
    expect(applyAction(s, { type: "answer", seat: op, stage: 1, value: answerOf(s, 1), at: 10 })).toBe(s);
    const t = answer(s);
    expect(t.stage).toBe(1);
    expect(t.solvedAt).toEqual([1000]);
    // a second, late copy of the same answer is ignored
    expect(applyAction(t, { type: "answer", seat: op, stage: 0, value: answerOf(s, 0), at: 1200 })).toBe(t);
  });

  it("a wrong answer costs time and is remembered on wires/map", () => {
    for (let seed = 1; seed <= 10; seed++) {
      let s = startGame(2, seed);
      const pen = DIFFICULTY.normal.penaltyMs;
      while (s.phase === "playing") {
        const before = s.penaltyMs;
        const w = wrongAnswer(s, seededRng(seed));
        const t = answer(s, w);
        expect(t.penaltyMs).toBe(before + pen);
        expect(t.stage).toBe(s.stage);
        const p = t.puzzles[t.stage];
        if (p.kind === "wires") expect(p.cut).toContain(Number(w));
        if (p.kind === "map") expect(p.opened.length).toBe(1);
        s = answer(t);
      }
      expect(s.outcome).toBe("escaped");
      expect(s.wrong.every((x) => x === 1)).toBe(true);
    }
  });

  it("hints cost time, run out, and respect the per-device cap", () => {
    let s = startGame(2, 3, { difficulty: "easy" });
    const cap = Math.min(maxHints(s.puzzles[0]), DIFFICULTY.easy.hints);
    for (let i = 0; i < cap; i++) s = applyAction(s, { type: "hint", seat: 1, stage: 0, at: 10 });
    expect(s.hintsUsed[0]).toBe(cap);
    expect(hintTexts(s, 0)).toHaveLength(cap);
    expect(applyAction(s, { type: "hint", seat: 1, stage: 0, at: 10 })).toBe(s);
    expect(s.penaltyMs).toBe(cap * DIFFICULTY.easy.penaltyMs);
  });

  it("time-up only lands after the deadline; answers after it are refused", () => {
    const s = startGame(2, 5);
    const dl = deadline(s);
    expect(applyAction(s, { type: "timeUp", at: dl - 1 })).toBe(s);
    expect(answer(s, answerOf(s, 0), dl + 5)).toBe(s);
    const t = applyAction(s, { type: "timeUp", at: dl + 5 });
    expect(t.phase).toBe("gameOver");
    expect(t.outcome).toBe("timeUp");
    expect(computeRankings(t).every((r) => r.rank === 2)).toBe(true);
    expect(stars(t)).toBe(0);
  });

  it("penalties can end the game on the spot", () => {
    let s = startGame(2, 9, { difficulty: "hard" });
    const at = s.timeLimitMs - 10_000;
    s = answer(s, wrongAnswer(s, seededRng(1)), at);
    expect(s.outcome).toBe("timeUp");
  });

  it("isStateSyncStale rejects an older snapshot", () => {
    const s = startGame(2, 1);
    const t = answer(s);
    expect(isStateSyncStale(t, s)).toBe(true);
    expect(isStateSyncStale(s, t)).toBe(false);
    expect(isStateSyncStale(null, s)).toBe(false);
  });
});

describe("bots", () => {
  it("every non-operator seat has something to say on most devices, and never the operator-only door order", () => {
    for (let seed = 1; seed <= 20; seed++) {
      let s = startGame(3, seed);
      while (s.phase === "playing") {
        const p = s.puzzles[s.stage];
        const talkers = [0, 1, 2].filter((seat) => seat !== p.operator && botClueLines(s, seat).length > 0);
        if (p.kind === "symbols" || p.kind === "wires" || p.kind === "code" || p.kind === "door") expect(talkers.length).toBe(2);
        else expect(talkers.length).toBeGreaterThanOrEqual(1);
        expect(holdingsOf(s, s.stage, p.operator)).toContain("🔧 조작");
        s = answer(s);
      }
    }
  });

  it("all-bot games escape on normal at Lv.10 and the plan ends with the answer", () => {
    let escaped = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { state } = playOut([10, 10, 10], seed);
      if (state.outcome === "escaped") escaped++;
      expect(state.phase).toBe("gameOver");
    }
    expect(escaped).toBe(40);
    const s = startGame(2, 4);
    const plan = botOperatorPlan(s, 3, seededRng(2));
    expect(plan[plan.length - 1].value).toBe(answerOf(s, 0));
  });

  it("Lv.1 bots are slower than Lv.10 bots", () => {
    let slow = 0;
    let fast = 0;
    for (let seed = 1; seed <= 30; seed++) {
      slow += playOut([1, 1], seed).state.finishedAt ?? 0;
      fast += playOut([10, 10], seed).state.finishedAt ?? 0;
    }
    expect(slow).toBeGreaterThan(fast * 1.5);
  });
});

describe("sound + stats", () => {
  it("cues follow the log", () => {
    const s = startGame(2, 2);
    const wrong = answer(s, wrongAnswer(s, seededRng(3)));
    expect(escapeSoundCues(s, wrong)).toEqual(["wrong"]);
    const ok = answer(wrong);
    expect(escapeSoundCues(wrong, ok)).toEqual(expect.arrayContaining(["unlock", "fragment", "stage"]));
    expect(escapeSoundCues(ok, ok)).toEqual([]);
  });

  it("detail stats on an escape", () => {
    let s = startGame(2, 8, { difficulty: "hard" });
    while (s.phase === "playing") s = answer(s);
    expect(stars(s)).toBe(3);
    const d = splitClueEscapeStatDetails(s, s.puzzles[0].operator);
    expect(d.escapes).toBe(1);
    expect(d.hardEscapes).toBe(1);
    expect(d.noHintEscapes).toBe(1);
    expect(d.perfectEscapes).toBe(1);
    expect(d.devices).toBe(6);
    expect(d.maxStars).toBe(3);
    expect(d.solves).toBeGreaterThan(0);
  });
});
