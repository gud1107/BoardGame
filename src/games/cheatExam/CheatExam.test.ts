import { describe, expect, it } from "vitest";
import { CHOICES, COLS, DESKS, SUBJECT_ORDER, SUBJECTS, TUNING, type AidKind } from "./data";
import {
  activeStudents,
  applyAction,
  caughtRedHanded,
  colOf,
  examView,
  noteTargets,
  pendingSeats,
  proctorOf,
  searchesFor,
  startGame,
  studentsOf,
  suspicionOf,
  type GameState,
  type ProctorMove,
  type Seat,
  type StudentMove,
} from "./engine";
import { chooseBotAction } from "./bot";
import { examSecure } from "./secure";
import { examSoundCues } from "./cheatExamSound";
import { examStats } from "./stats";
import { playOut } from "./selfPlay";

const readyAll = (s: GameState): GameState => {
  for (let seat = 0; seat < s.seatCount; seat++) s = applyAction(s, { type: "READY", seat, stage: s.stage });
  return s;
};

/** A plain move, or a 커닝 도구 followed by an answer (default: whatever the 도구 showed). */
type Plan = StudentMove | { aid: AidKind; answer?: number };

/** Plays one beat: the given student plans (others ✏️ solve correctly) + the proctor move. */
function beat(s: GameState, moves: Record<number, Plan>, pm: ProctorMove): GameState {
  const stage = s.stage;
  for (const seat of activeStudents(s)) {
    const m = moves[seat] ?? { kind: "solve", answer: s.quiz[seat]!.answer };
    if ("aid" in m) {
      s = applyAction(s, { type: "AID", seat, stage, aid: m.aid });
      s = applyAction(s, { type: "STUDENT", seat, stage, move: { kind: "solve", answer: m.answer ?? s.hint[seat] ?? 0 } });
    } else s = applyAction(s, { type: "STUDENT", seat, stage, move: m });
  }
  return applyAction(s, { type: "PROCTOR", seat: proctorOf(s), stage, move: pm });
}

const HALLWAY: ProctorMove = { watch: { kind: "hallway" }, accuse: null };
const accuseVia = (seat: Seat): ProctorMove => ({ watch: { kind: "hallway" }, accuse: seat });

/** A 4p game in its first beat, plus a student who isn't sitting in the 분단 the tests watch. */
function fresh(seed = 11) {
  const s = readyAll(startGame(4, seed));
  const students = studentsOf(s);
  return { s, students, a: students[0], b: students[1], c: students[2] };
}

describe("제1교시 부정행위 engine", () => {
  it("sets up a 교시: bell phase, everyone proctors once, students seated, NPCs fill the rest", () => {
    const s = startGame(5, 42);
    expect(s.phase).toBe("bell");
    expect([...s.proctorOrder].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(s.subjects).toEqual(SUBJECT_ORDER.slice(0, 5));
    const seated = s.desks.filter((d) => d !== null);
    expect(seated.sort()).toEqual(studentsOf(s).sort());
    expect(s.desks).toHaveLength(DESKS);
    expect(s.searchesLeft).toBe(searchesFor(5));
    expect(pendingSeats(s)).toEqual([0, 1, 2, 3, 4]);
  });

  it("the bell waits for everyone, then every active student gets their own quiz", () => {
    const s = readyAll(startGame(4, 3));
    expect(s.phase).toBe("beat");
    for (const seat of studentsOf(s)) {
      const q = s.quiz[seat]!;
      expect(q.choices).toHaveLength(CHOICES);
      expect(q.answer).toBeGreaterThanOrEqual(0);
    }
    expect(s.quiz[proctorOf(s)]).toBeNull();
    expect(pendingSeats(s).sort()).toEqual([0, 1, 2, 3]);
  });

  it("ignores stale stages and illegal moves", () => {
    const { s, a } = fresh();
    expect(applyAction(s, { type: "AID", seat: a, stage: s.stage - 1, aid: "glance" })).toBe(s);
    expect(applyAction(s, { type: "PROCTOR", seat: a, stage: s.stage, move: HALLWAY })).toBe(s);
    expect(applyAction(s, { type: "AID", seat: proctorOf(s), stage: s.stage, aid: "glance" })).toBe(s);
    // one 도구 per beat, and no 📝/🚻 once you're mid-커닝
    const busy = applyAction(s, { type: "AID", seat: a, stage: s.stage, aid: "glance" });
    expect(busy.submitted[a]).toBe(false);
    expect(applyAction(busy, { type: "AID", seat: a, stage: s.stage, aid: "stretch" })).toBe(busy);
    expect(applyAction(busy, { type: "STUDENT", seat: a, stage: s.stage, move: { kind: "toilet" } })).toBe(busy);
  });

  it("✏️ a correct answer scores the subject's points, a wrong one scores nothing", () => {
    const { s, a, b } = fresh();
    const q = s.quiz[b]!;
    const next = beat(s, { [b]: { kind: "solve", answer: (q.answer + 1) % CHOICES } }, HALLWAY);
    expect(next.periodPts[a]).toBe(SUBJECTS.korean.solvePts);
    expect(next.periodPts[b]).toBe(0);
    expect(next.marks[a]).toBe(0);
  });

  it("⚖️ 현행범 원칙: an 적발 sticks this beat or the next, then goes cold", () => {
    expect(caughtRedHanded(3, 3)).toBe(true);
    expect(caughtRedHanded(2, 3)).toBe(true);
    expect(caughtRedHanded(1, 3)).toBe(false);
    // peek on beat 0, accused during beat 1 → caught
    let { s, a } = fresh();
    s = beat(s, { [a]: { aid: "glance" } }, HALLWAY);
    s = beat(s, {}, accuseVia(a));
    expect(s.caughtTimes[a]).toBe(1);
    expect(s.records[1].accuse).toEqual({ target: a, ok: true });
    // peek on beat 0, accused during beat 2 → cold, the proctor pays
    ({ s, a } = fresh());
    s = beat(s, { [a]: { aid: "glance" } }, HALLWAY);
    s = beat(s, {}, HALLWAY);
    s = beat(s, {}, accuseVia(a));
    expect(s.caughtTimes[a]).toBe(0);
    expect(s.falses).toBe(1);
    expect(s.grievance[a]).toBe(TUNING.grievance);
    expect(s.cardsLeft).toBe(TUNING.accuseCards - 1);
  });

  it("🟨 the first catch confiscates only cheat points; 🟥 the second expels with a void 교시", () => {
    const init = fresh();
    let s = init.s;
    const { a } = init;
    s = beat(s, {}, HALLWAY); // ✏️ honest +2
    s = beat(s, { [a]: { aid: "glance" } }, accuseVia(a));
    expect(s.caughtTimes[a]).toBe(1);
    expect(s.periodPts[a]).toBe(SUBJECTS.korean.solvePts);
    expect(s.cheatPts[a]).toBe(0);
    expect(s.out[a]).toBeNull();
    s = beat(s, { [a]: { aid: "glance" } }, accuseVia(a));
    expect(s.out[a]).toBe("accuse");
    expect(s.periodPts[a]).toBe(0);
    expect(activeStudents(s)).not.toContain(a);
    expect(pendingSeats(s)).not.toContain(a);
  });

  it("📝 a note scores both sides and marks the receiver too", () => {
    const init = fresh(5);
    let s = init.s;
    const { a } = init;
    const t = noteTargets(s, a)[0];
    expect(t).toBeDefined();
    for (const x of noteTargets(s, a)) expect(Math.abs(colOf(s, x) - colOf(s, a))).toBeLessThanOrEqual(1);
    s = beat(s, { [a]: { kind: "note", target: t }, [t]: { kind: "solve", answer: -1 } }, HALLWAY);
    expect(s.periodPts[a]).toBe(TUNING.noteSenderPts);
    expect(s.periodPts[t]).toBe(SUBJECTS.korean.noteTargetPts);
    expect(s.marks[t]).toBe(1);
    s = beat(s, {}, accuseVia(t));
    expect(s.caughtTimes[t]).toBe(1);
  });

  it("🎒 a search finds a 🧴 eraser memo used any time earlier; 🧴/🚻 are once per 교시", () => {
    const init = fresh();
    let s = init.s;
    const { a } = init;
    s = beat(s, { [a]: { aid: "eraser" } }, HALLWAY);
    expect(s.periodPts[a]).toBe(SUBJECTS.korean.solvePts); // 🧴 always shows the real answer
    expect(applyAction(s, { type: "AID", seat: a, stage: s.stage, aid: "eraser" })).toBe(s);
    s = beat(s, {}, HALLWAY);
    s = beat(s, {}, HALLWAY);
    s = beat(s, {}, { watch: { kind: "search", target: a }, accuse: null });
    expect(s.records[3].search).toEqual({ target: a, ok: true });
    expect(s.caughtTimes[a]).toBe(1);
  });

  it("🚶 the hallway catches 🚻 trips most of the time, never otherwise", () => {
    let caught = 0;
    for (let seed = 0; seed < 40; seed++) {
      const init = fresh(seed);
      let s = init.s;
      const { a } = init;
      s = beat(s, { [a]: { kind: "toilet" } }, HALLWAY);
      if (s.caughtTimes[a]) caught++;
      expect(applyAction(s, { type: "STUDENT", seat: a, stage: s.stage, move: { kind: "toilet" } })).toBe(s);
      const f = fresh(seed);
      f.s = beat(f.s, { [f.a]: { kind: "toilet" } }, { watch: { kind: "front" }, accuse: null });
      expect(f.s.caughtTimes[f.a]).toBe(0);
      expect(f.s.records[0].toilet).toEqual([f.a]);
    }
    expect(caught / 40).toBeGreaterThan(0.55);
    expect(caught / 40).toBeLessThan(0.98);
  });

  it("🔦 cheating in the watched 분단 is often caught on the spot; honest students never are", () => {
    let caught = 0;
    for (let seed = 0; seed < 40; seed++) {
      const { s, a } = fresh(seed);
      const col = colOf(s, a);
      const others = activeStudents(s).filter((x) => x !== a);
      const next = beat(s, { [a]: { aid: "glance" } }, { watch: { kind: "col", col }, accuse: null });
      if (next.records[0].caught.some((c) => c.seat === a && c.by === "watch")) caught++;
      for (const o of others) expect(next.caughtTimes[o]).toBe(0);
    }
    expect(caught / 40).toBeGreaterThan(0.4);
    expect(caught / 40).toBeLessThan(0.9);
  });

  it("👀 a 도구 shows a hint before answering; a copied right answer is 커닝 점수 and leaves a 흔적", () => {
    let right = 0;
    for (let seed = 0; seed < 60; seed++) {
      const { s, a } = fresh(seed);
      const st = applyAction(s, { type: "AID", seat: a, stage: s.stage, aid: "glance" });
      const hint = st.hint[a]!;
      expect(hint).toBeGreaterThanOrEqual(0);
      if (hint === st.quiz[a]!.answer) right++;
      const next = beat(s, { [a]: { aid: "glance" } }, HALLWAY);
      expect(next.marks[a]).toBe(1);
      expect(next.cheatPts[a]).toBe(next.periodPts[a]);
      expect(next.trail[a][0]).toMatch(/^peek[+-]$/);
    }
    expect(right / 60).toBeGreaterThan(0.45);
    expect(right / 60).toBeLessThan(0.98);
  });

  it("🤧 헛기침 always rustles but is no 커닝 — a 🚨 on it misses", () => {
    const init = fresh(4);
    const a = init.a;
    let s = beat(init.s, { [a]: { aid: "cough", answer: init.s.quiz[a]!.answer } }, HALLWAY);
    expect(s.records[0].signals.map((x) => x.seat)).toContain(a);
    expect(s.marks[a]).toBe(0);
    expect(suspicionOf(s, a)).toBeGreaterThan(0.5);
    s = beat(s, {}, accuseVia(a));
    expect(s.caughtTimes[a]).toBe(0);
    expect(s.grievance[a]).toBe(TUNING.grievance);
  });

  it("times out silent seats: student scores 0, proctor watches from the desk", () => {
    const { s, a } = fresh();
    const next = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(next.records[0].timeouts.sort()).toEqual([0, 1, 2, 3]);
    expect(next.records[0].watch).toEqual({ kind: "front" });
    expect(next.periodPts[a]).toBe(0);
    expect(next.idleStreak.every((x) => x === 1)).toBe(true);
  });

  it("the 의심도 rises after a 부스럭 and resets after a failed 적발", () => {
    const { s, a } = fresh();
    const base = suspicionOf(s, a);
    const r = { beat: 0, watch: { kind: "front" as const }, signals: [{ seat: a, kind: "rustle" as const }], toilet: [], caught: [], accuse: null, search: null, timeouts: [] };
    const hot = suspicionOf({ ...s, records: [r] }, a);
    expect(hot).toBeGreaterThan(base + 0.2);
    const cleared = suspicionOf({ ...s, records: [{ ...r, accuse: { target: a, ok: false } }] }, a);
    expect(cleared).toBeCloseTo(base, 5);
  });
});

describe("hidden info", () => {
  it("a view hides others' moves, 흔적, cheat points, quizzes and the proctor's pick", () => {
    const init = fresh();
    let s = init.s;
    const { a, b } = init;
    s = beat(s, { [a]: { aid: "glance" } }, HALLWAY); // beat 1 now
    s = applyAction(s, { type: "AID", seat: a, stage: s.stage, aid: "eraser" });
    s = applyAction(s, { type: "STUDENT", seat: a, stage: s.stage, move: { kind: "solve", answer: 0 } });
    s = applyAction(s, { type: "PROCTOR", seat: proctorOf(s), stage: s.stage, move: accuseVia(a) });
    const vb = examView(s, b);
    expect(vb.seed).toBe(0);
    expect(vb.rng).toBe(0);
    expect(vb.moves[a]).toBeNull();
    expect(vb.marks[a]).toBe(0);
    expect(vb.cheatPts[a]).toBe(0);
    expect(vb.periodPts[a]).toBe(0);
    expect(vb.lastCheat[a]).toBe(-9);
    expect(vb.quiz[a]).toBeNull();
    expect(vb.quiz[b]).not.toBeNull();
    expect(vb.quiz[b]!.answer).toBe(-1); // the answer key never leaves the server
    expect(vb.aid[a]).toBeNull();
    expect(vb.hint[a]).toBeNull();
    expect(vb.hintRoll.every((x) => x === 0)).toBe(true);
    expect(vb.proctorMove).toBeNull();
    expect(vb.submitted[a]).toBe(true); // who has locked in is public
    const va = examView(s, a);
    expect(va.moves[a]).toEqual({ kind: "solve", answer: 0 });
    expect(va.aid[a]).toBe("eraser");
    expect(va.hint[a]).toBe(s.quiz[a]!.answer);
    expect(va.quiz[a]!.answer).toBe(-1);
    expect(va.marks[a]).toBe(1);
    expect(examView(s, proctorOf(s)).proctorMove).not.toBeNull();
    expect(examView(s, proctorOf(s)).marks.every((m) => m === 0)).toBe(true);
  });

  it("bots decide from their own view only (same pick from full state or view)", () => {
    const { s } = fresh(9);
    for (const seat of pendingSeats(s)) {
      const rngA = mulberry(seat + 1);
      const rngB = mulberry(seat + 1);
      expect(chooseBotAction(s, seat, 8, rngA)).toEqual(chooseBotAction(examView(s, seat), seat, 8, rngB));
    }
  });

  it("secure clientAction accepts well-formed moves and rejects TIMEOUT / junk", () => {
    const { s, a } = fresh();
    expect(examSecure.clientAction(s, a, { type: "STUDENT", stage: s.stage, move: { kind: "solve", answer: 2 } })).toEqual({ type: "STUDENT", seat: a, stage: s.stage, move: { kind: "solve", answer: 2 } });
    expect(examSecure.clientAction(s, a, { type: "STUDENT", stage: s.stage, move: { kind: "solve", answer: -1 } })).toBeNull();
    expect(examSecure.clientAction(s, a, { type: "STUDENT", stage: s.stage, move: { kind: "solve", answer: CHOICES } })).toBeNull();
    expect(examSecure.clientAction(s, a, { type: "AID", stage: s.stage, aid: "stretch" })).toEqual({ type: "AID", seat: a, stage: s.stage, aid: "stretch" });
    expect(examSecure.clientAction(s, a, { type: "AID", stage: s.stage, aid: "toString" })).toBeNull();
    expect(examSecure.clientAction(s, a, { type: "STUDENT", stage: s.stage, move: { kind: "fly" } })).toBeNull();
    expect(examSecure.clientAction(s, a, { type: "TIMEOUT", stage: s.stage })).toBeNull();
    expect(examSecure.clientAction(s, a, { type: "PROCTOR", stage: s.stage, move: { watch: { kind: "col", col: COLS }, accuse: null } })).toBeNull();
    expect(examSecure.clientAction(s, a, { type: "PROCTOR", stage: s.stage, move: { watch: { kind: "search", target: 1 }, accuse: 2 } })).toEqual({
      type: "PROCTOR",
      seat: a,
      stage: s.stage,
      move: { watch: { kind: "search", target: 1 }, accuse: 2 },
    });
  });
});

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

describe("full games", () => {
  it.each([3, 4, 5, 6])("%ip bot game ends with everyone proctoring once and scores = sum of 교시 gains", (n) => {
    const { state } = playOut(Array(n).fill(6), 300 + n);
    expect(state.phase).toBe("ended");
    expect(state.history).toHaveLength(n);
    expect(state.history.map((h) => h.proctor).sort()).toEqual(Array.from({ length: n }, (_, i) => i));
    for (let seat = 0; seat < n; seat++) {
      expect(state.scores[seat]).toBe(state.history.reduce((a, h) => a + h.rows.find((r) => r.seat === seat)!.gain, 0));
    }
    expect(state.outcome!.winners.length).toBeGreaterThan(0);
    const st = examStats(examView(state, 0), 0);
    expect(st.maxScore).toBe(state.scores[0]);
    expect(Object.values(st).every((x) => Number.isFinite(x))).toBe(true);
  });

  it("sound cues ring the bell and react to a catch", () => {
    const s0 = startGame(4, 1);
    const init = fresh();
    let s = init.s;
    const { a } = init;
    expect(examSoundCues({ ...s0, phase: "review" }, s0)).toContain("bell");
    const before = beat(s, { [a]: { aid: "glance" } }, HALLWAY);
    s = beat(before, {}, accuseVia(a));
    expect(examSoundCues(before, s)).toContain("catch");
  });
});
