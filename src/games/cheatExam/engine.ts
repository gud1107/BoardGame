import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, tallyOf, type StatTally } from "@/games/shared/statTally";
import { AIDS, CHOICES, COLS, DESKS, QUESTION_BANK, ROWS, SUBJECTS, SUBJECT_ORDER, TUNING, type AidKind, type Question, type SubjectId } from "./data";

/**
 * 제1교시 부정행위 (cheat-exam) — original 3-6p hidden-action party game.
 * Rules: boardGameRule/제1교시부정행위/제1교시부정행위.md.
 *
 * One 교시 per player; each 교시 one player is the 👮 감독관 and the rest are
 * 수험생 in a 3-분단 classroom. A 교시 is a handful of 순간 (beats). Every beat
 * everyone picks secretly at the same time:
 *  - 수험생: a hard 5지선다 question. Optionally first reach for a 커닝 도구 (👀 곁눈질 ·
 *    🦒 목 빼고 보기 · 🧴 지우개 메모 — each reveals a hint of the answer, more or less
 *    reliable — or 🤧 헛기침, a decoy), then ✏️ answer. Or skip the question for
 *    📝 쪽지 / 🚻 화장실.
 *  - 감독관: where to look (one 분단 up close / 교탁 / 복도 / 🎒 소지품 검사) + an
 *    optional 🚨 적발 card on one student
 * Cheating leaves a hidden 흔적 (mark) and maybe a public 🫨 부스럭; in the 분단
 * the 감독관 stares at it is caught on the spot. A 🚨 적발 sticks only on a
 * student who cheated this beat or the last (현행범 원칙) and wipes their 교시;
 * on a clean one it costs the 감독관 and pays the student. Pure + deterministic: all randomness comes
 * from `state.rng`, so lockstep replays agree and the server (secure.ts) can
 * hand each seat `examView(state, seat)` only.
 */

export type Seat = number;

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;
export const BEAT_SECONDS = [10, 15, 20] as const;
export type BeatSeconds = (typeof BEAT_SECONDS)[number];
export const BELL_MS = 7_000;
export const REVIEW_MS = 15_000;

export interface GameOptions {
  beatSeconds: BeatSeconds;
}
export const DEFAULT_OPTIONS: GameOptions = { beatSeconds: 15 };

export type StudentKind = "solve" | "note" | "toilet";
export type StudentMove = { kind: "solve"; answer: number } | { kind: "note"; target: Seat } | { kind: "toilet" };
export type { AidKind };

export type Watch = { kind: "col"; col: number } | { kind: "front" } | { kind: "hallway" } | { kind: "search"; target: Seat };
export interface ProctorMove {
  watch: Watch;
  accuse: Seat | null;
}

export interface Quiz {
  subject: SubjectId;
  text: string;
  choices: string[];
  answer: number;
}

export type SignalKind = "rustle";
export type CatchBy = "watch" | "accuse" | "search" | "hallway";

/** What everyone sees after a beat resolves. */
export interface BeatRecord {
  beat: number;
  watch: Watch;
  signals: { seat: Seat; kind: SignalKind }[];
  toilet: Seat[];
  caught: { seat: Seat; by: CatchBy }[];
  accuse: { target: Seat; ok: boolean } | null;
  search: { target: Seat; ok: boolean } | null;
  timeouts: Seat[];
}

/** One seat's line in a finished 교시 (public from the review on). */
export interface PeriodRow {
  seat: Seat;
  role: "student" | "proctor";
  gain: number;
  /** points earned before any 적발 */
  pts: number;
  marks: number;
  /** last way this student was caught this 교시 */
  caught: CatchBy | null;
  /** 1 = 🟨 경고, 2 = 🟥 퇴실 */
  caughtTimes: number;
  /** per beat: solve± / peek± / stretch± / eraser± / cough± / note>t / toilet / out (+recv) */
  moves: string[];
  grievance: number;
  catches: number;
  falses: number;
}

export interface PeriodResult {
  period: number;
  subject: SubjectId;
  proctor: Seat;
  rows: PeriodRow[];
}

export type Phase = "bell" | "beat" | "review" | "ended";

export interface GameState {
  seed: number;
  /** -1 = full state; otherwise the seat this view was cut for */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  /** bumps on every phase/beat change — actions carry it so a late tap can't land on the next step */
  stage: number;
  period: number;
  subjects: SubjectId[];
  proctorOrder: Seat[];
  beat: number;
  /** desk index (col*2+row) → seat, or null for an NPC 모범생 */
  desks: (Seat | null)[];
  scores: number[];
  // ── hidden per-seat (own seat only in a view) ──
  periodPts: number[];
  marks: number[];
  /** points this 교시 that came from cheating (incl. 🚻 and a received 📝) — what a catch confiscates */
  cheatPts: number[];
  /** last beat this seat cheated (or received a 📝) this 교시, −9 = never */
  lastCheat: number[];
  eraserUsed: boolean[];
  trail: string[][];
  moves: (StudentMove | null)[];
  proctorMove: ProctorMove | null;
  quiz: (Quiz | null)[];
  /** the 커닝 도구 used this beat (before answering) */
  aid: (AidKind | null)[];
  /** the answer the 도구 showed (may be wrong) — set when the 도구 is used */
  hint: (number | null)[];
  /** pre-rolled per beat so the hint doesn't depend on action order (never in a view) */
  hintRoll: number[];
  hintAlt: number[];
  // ── public ──
  submitted: boolean[];
  toiletUsed: boolean[];
  /** 🟥 퇴실 (second catch this 교시) */
  out: (CatchBy | null)[];
  /** catches this 교시 — 1 = 🟨 경고 (points so far confiscated, still seated) */
  caughtTimes: number[];
  grievance: number[];
  cardsLeft: number;
  /** 🎒 소지품 검사 left this 교시 (1, or 2 with 4+ 수험생) */
  searchesLeft: number;
  catches: number;
  falses: number;
  records: BeatRecord[];
  ready: boolean[];
  idleStreak: number[];
  history: PeriodResult[];
  rng: number;
  quizSalt: number;
  tally: StatTally;
  outcome: { winners: Seat[] } | null;
  seq: number;
}

export type EngineAction =
  | { type: "STUDENT"; seat: Seat; stage: number; move: StudentMove }
  | { type: "AID"; seat: Seat; stage: number; aid: AidKind }
  | { type: "PROCTOR"; seat: Seat; stage: number; move: ProctorMove }
  | { type: "READY"; seat: Seat; stage: number }
  | { type: "TIMEOUT"; stage: number };

// ───────────────────────────────────────────── helpers

export const subjectOf = (s: Pick<GameState, "subjects" | "period">) => SUBJECTS[s.subjects[Math.min(s.period, s.subjects.length - 1)]];
export const proctorOf = (s: Pick<GameState, "proctorOrder" | "period">): Seat => s.proctorOrder[Math.min(s.period, s.proctorOrder.length - 1)];
export const beatsOf = (s: Pick<GameState, "subjects" | "period">) => subjectOf(s).beats;
export const deskOf = (s: Pick<GameState, "desks">, seat: Seat) => s.desks.indexOf(seat);
export const colOf = (s: Pick<GameState, "desks">, seat: Seat) => {
  const d = deskOf(s, seat);
  return d < 0 ? -1 : Math.floor(d / 2);
};
/** Did this student cheat this beat (a 커닝 도구 or a 📝)? */
export const cheatedNow = (m: StudentMove | null, aid: AidKind | null) => m?.kind === "note" || (!!aid && AIDS[aid].cheat);

/** Desk partner (same 분단, other 줄) — null if that desk is a 😐 모범생. */
export function partnerOf(s: Pick<GameState, "desks">, seat: Seat): Seat | null {
  const d = s.desks.indexOf(seat);
  if (d < 0) return null;
  const col = Math.floor(d / ROWS);
  return s.desks[col * ROWS + (1 - (d % ROWS))] ?? null;
}

/** Chance the 도구's hint is the real answer for `seat` this 교시. */
export function aidAccuracy(s: Pick<GameState, "desks" | "subjects" | "period">, seat: Seat, aid: AidKind): number {
  const a = AIDS[aid];
  if (aid === "eraser") return 1;
  const base = aid === "glance" && partnerOf(s, seat) === null ? (a.accNpc ?? a.acc) : a.acc;
  return Math.min(1, base * subjectOf(s).peekAccMult);
}

export function studentsOf(s: GameState): Seat[] {
  const p = proctorOf(s);
  return Array.from({ length: s.seatCount }, (_, i) => i).filter((i) => i !== p);
}

export function activeStudents(s: GameState): Seat[] {
  return studentsOf(s).filter((i) => !s.out[i]);
}

/** Students `seat` may pass a 📝 쪽지 to: same or neighbouring 분단, still in the room. */
export function noteTargets(s: GameState, seat: Seat): Seat[] {
  const c = colOf(s, seat);
  return activeStudents(s).filter((t) => t !== seat && Math.abs(colOf(s, t) - c) <= 1);
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

/** 수학 킬러(?) — 15초 암산으로는 빠듯한 계산들. */
const MATH_TEMPLATES: ((r: () => number) => { text: string; answer: number })[] = [
  (r) => {
    const a = 13 + Math.floor(r() * 17);
    const b = 12 + Math.floor(r() * 8);
    return { text: `${a} × ${b} = ?`, answer: a * b };
  },
  (r) => {
    const x = 2 + Math.floor(r() * 12);
    const a = 5 + Math.floor(r() * 5);
    const c = 1 + Math.floor(r() * 3);
    const b = 3 + Math.floor(r() * 15);
    return { text: `${a}x − ${b} = ${c}x + ${(a - c) * x - b} 일 때 x = ?`, answer: x };
  },
  (r) => {
    const n = 8 + Math.floor(r() * 9);
    return { text: `₍${n}₎C₂ (서로 다른 ${n}개에서 2개 고르는 경우의 수) = ?`, answer: (n * (n - 1)) / 2 };
  },
  (r) => {
    const a = 2 + Math.floor(r() * 4);
    const d = 3 + Math.floor(r() * 5);
    const n = 8 + Math.floor(r() * 5);
    return { text: `첫째항 ${a}, 공차 ${d}인 등차수열의 첫째항부터 제${n}항까지의 합 = ?`, answer: (n * (2 * a + (n - 1) * d)) / 2 };
  },
  (r) => {
    const p = 5 + Math.floor(r() * 8);
    const q = 2 + Math.floor(r() * 10);
    return { text: `x² − ${p}x + ${q} = 0 의 두 근을 α, β라 할 때 α² + β² = ?`, answer: p * p - 2 * q };
  },
  (r) => {
    const a = 1 + Math.floor(r() * 3);
    const b = 2 + Math.floor(r() * 5);
    const k = 2 + Math.floor(r() * 3);
    return { text: `f(x) = ${a}x³ + ${b}x² 일 때 f′(${k}) = ?`, answer: 3 * a * k * k + 2 * b * k };
  },
  (r) => {
    const i = 4 + Math.floor(r() * 4);
    const j = 2 + Math.floor(r() * 3);
    return { text: `log₂ ${2 ** i} + log₃ ${3 ** j} × ${i} = ?`, answer: i + j * i };
  },
  (r) => {
    const p = [12, 15, 35, 45, 65, 85][Math.floor(r() * 6)];
    const y = (2 + Math.floor(r() * 10)) * 20;
    return { text: `${y}의 ${p}% = ?`, answer: (y * p) / 100 };
  },
];

function makeQuiz(s: GameState, seat: Seat): Quiz {
  const subj = subjectOf(s);
  const r = () => nextRandom(s);
  if (subj.id === "math") {
    const t = MATH_TEMPLATES[Math.floor(r() * MATH_TEMPLATES.length)](r);
    const wrong = new Set<number>();
    const deltas = [-10, -2, -1, 1, 2, 10, 3, -3, 4, -4, 6, 12];
    while (wrong.size < CHOICES - 1) {
      const w = t.answer + deltas[Math.floor(r() * deltas.length)];
      if (w !== t.answer && w >= 0) wrong.add(w);
    }
    const choices = shuffle([t.answer, ...wrong], r).map(String);
    return { subject: subj.id, text: t.text, choices, answer: choices.indexOf(String(t.answer)) };
  }
  const bank = QUESTION_BANK[subj.id];
  // each seat walks its own permutation of the bank so nobody repeats within a 교시
  // and two neighbours rarely share a question (no shouting the answer over voice chat)
  const idx = (s.quizSalt + seat * 7 + s.beat * 4 + Math.floor(r() * 3)) % bank.length;
  const q: Question = bank[idx];
  const order = shuffle(
    q.choices.map((_, i) => i),
    r,
  );
  return { subject: subj.id, text: q.q, choices: order.map((i) => q.choices[i]), answer: order.indexOf(q.answer) };
}

function clone(s: GameState): GameState {
  return {
    ...s,
    desks: [...s.desks],
    scores: [...s.scores],
    periodPts: [...s.periodPts],
    marks: [...s.marks],
    cheatPts: [...s.cheatPts],
    lastCheat: [...s.lastCheat],
    eraserUsed: [...s.eraserUsed],
    trail: s.trail.map((t) => [...t]),
    moves: [...s.moves],
    quiz: [...s.quiz],
    aid: [...s.aid],
    hint: [...s.hint],
    hintRoll: [...s.hintRoll],
    hintAlt: [...s.hintAlt],
    submitted: [...s.submitted],
    toiletUsed: [...s.toiletUsed],
    out: [...s.out],
    caughtTimes: [...s.caughtTimes],
    grievance: [...s.grievance],
    records: [...s.records],
    ready: [...s.ready],
    idleStreak: [...s.idleStreak],
    history: [...s.history],
  };
}

// ───────────────────────────────────────────── setup

export function startGame(seatCount: number, seed: number, options: Partial<GameOptions> = {}): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, seatCount));
  const beatSeconds = BEAT_SECONDS.includes(options.beatSeconds as BeatSeconds) ? (options.beatSeconds as BeatSeconds) : DEFAULT_OPTIONS.beatSeconds;
  const rng = seededRng(seed ^ 0x51ed270b);
  const seats = Array.from({ length: n }, (_, i) => i);
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: { beatSeconds },
    phase: "bell",
    stage: 1,
    period: 0,
    subjects: SUBJECT_ORDER.slice(0, n) as SubjectId[],
    proctorOrder: shuffle(seats, rng),
    beat: 0,
    desks: Array(DESKS).fill(null),
    scores: Array(n).fill(0),
    periodPts: Array(n).fill(0),
    marks: Array(n).fill(0),
    cheatPts: Array(n).fill(0),
    lastCheat: Array(n).fill(-9),
    eraserUsed: Array(n).fill(false),
    trail: seats.map(() => []),
    moves: Array(n).fill(null),
    proctorMove: null,
    quiz: Array(n).fill(null),
    aid: Array(n).fill(null),
    hint: Array(n).fill(null),
    hintRoll: Array(n).fill(0),
    hintAlt: Array(n).fill(0),
    submitted: Array(n).fill(false),
    toiletUsed: Array(n).fill(false),
    out: Array(n).fill(null),
    caughtTimes: Array(n).fill(0),
    grievance: Array(n).fill(0),
    cardsLeft: TUNING.accuseCards,
    searchesLeft: 1,
    catches: 0,
    falses: 0,
    records: [],
    ready: Array(n).fill(false),
    idleStreak: Array(n).fill(0),
    history: [],
    rng: (seed ^ 0x2c1b3c6d) | 0,
    quizSalt: Math.floor(rng() * 1000),
    tally: {},
    outcome: null,
    seq: 0,
  };
  setupPeriod(s);
  return s;
}

function setupPeriod(s: GameState) {
  const n = s.seatCount;
  const students = studentsOf(s);
  const deskOrder = shuffle(
    Array.from({ length: DESKS }, (_, i) => i),
    () => nextRandom(s),
  );
  s.desks = Array(DESKS).fill(null);
  students.forEach((seat, i) => {
    s.desks[deskOrder[i]] = seat;
  });
  s.beat = 0;
  s.periodPts = Array(n).fill(0);
  s.marks = Array(n).fill(0);
  s.cheatPts = Array(n).fill(0);
  s.lastCheat = Array(n).fill(-9);
  s.eraserUsed = Array(n).fill(false);
  s.toiletUsed = Array(n).fill(false);
  s.out = Array(n).fill(null);
  s.caughtTimes = Array(n).fill(0);
  s.grievance = Array(n).fill(0);
  s.trail = Array.from({ length: n }, () => []);
  s.moves = Array(n).fill(null);
  s.proctorMove = null;
  s.quiz = Array(n).fill(null);
  s.aid = Array(n).fill(null);
  s.hint = Array(n).fill(null);
  s.submitted = Array(n).fill(false);
  s.cardsLeft = TUNING.accuseCards;
  s.searchesLeft = searchesFor(s.seatCount);
  s.catches = 0;
  s.falses = 0;
  s.records = [];
  s.ready = Array(n).fill(false);
  s.quizSalt = Math.floor(nextRandom(s) * 1000);
  s.phase = "bell";
}

function beginBeat(s: GameState) {
  s.phase = "beat";
  s.stage++;
  s.moves = Array(s.seatCount).fill(null);
  s.proctorMove = null;
  s.submitted = Array(s.seatCount).fill(false);
  s.quiz = Array(s.seatCount).fill(null);
  s.aid = Array(s.seatCount).fill(null);
  s.hint = Array(s.seatCount).fill(null);
  s.hintRoll = Array(s.seatCount).fill(0);
  s.hintAlt = Array(s.seatCount).fill(0);
  for (const seat of activeStudents(s)) {
    s.quiz[seat] = makeQuiz(s, seat);
    s.hintRoll[seat] = nextRandom(s);
    s.hintAlt[seat] = nextRandom(s);
  }
}

/** The answer a 도구 shows: right with `aidAccuracy`, else a fixed wrong choice. */
function hintFor(s: GameState, seat: Seat, aid: AidKind): number | null {
  const q = s.quiz[seat];
  if (!q || aid === "cough") return null;
  if (s.hintRoll[seat] < aidAccuracy(s, seat, aid)) return q.answer;
  const wrong = q.choices.map((_, i) => i).filter((i) => i !== q.answer);
  return wrong[Math.floor(s.hintAlt[seat] * wrong.length)];
}

// ───────────────────────────────────────────── legality

export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "bell" || s.phase === "review") return Array.from({ length: s.seatCount }, (_, i) => i).filter((i) => !s.ready[i]);
  if (s.phase !== "beat") return [];
  const out: Seat[] = [];
  const p = proctorOf(s);
  if (!s.submitted[p]) out.push(p);
  for (const seat of activeStudents(s)) if (!s.submitted[seat]) out.push(seat);
  return out.sort((a, b) => a - b);
}

export function studentMoveError(s: GameState, seat: Seat, m: StudentMove): string | null {
  if (s.phase !== "beat") return "지금은 고를 수 없어요";
  if (seat === proctorOf(s)) return "감독관이에요";
  if (s.out[seat]) return "퇴실했어요";
  if (s.submitted[seat]) return "이미 골랐어요";
  const busy = s.aid[seat] !== null;
  switch (m.kind) {
    case "solve":
      return Number.isInteger(m.answer) && m.answer >= -1 && m.answer < CHOICES ? null : "보기를 고르세요";
    case "note":
      if (busy) return "커닝 중엔 답부터 적어요";
      return noteTargets(s, seat).includes(m.target) ? null : "옆 분단까지만 쪽지를 건넬 수 있어요";
    case "toilet":
      if (busy) return "커닝 중엔 답부터 적어요";
      return s.toiletUsed[seat] ? "화장실은 교시마다 한 번" : null;
  }
  return "알 수 없는 행동";
}

export function aidError(s: GameState, seat: Seat, aid: AidKind): string | null {
  if (s.phase !== "beat") return "지금은 고를 수 없어요";
  if (seat === proctorOf(s)) return "감독관이에요";
  if (s.out[seat]) return "퇴실했어요";
  if (s.submitted[seat]) return "이미 골랐어요";
  if (!(aid in AIDS)) return "알 수 없는 도구";
  if (s.aid[seat] !== null) return "한 순간에 한 가지만";
  if (aid === "eraser" && s.eraserUsed[seat]) return "지우개 메모는 교시마다 한 번";
  return null;
}

export function proctorMoveError(s: GameState, seat: Seat, m: ProctorMove): string | null {
  if (s.phase !== "beat") return "지금은 고를 수 없어요";
  if (seat !== proctorOf(s)) return "감독관만 고를 수 있어요";
  if (s.submitted[seat]) return "이미 골랐어요";
  const active = activeStudents(s);
  const w = m.watch;
  if (w.kind === "col" && !(Number.isInteger(w.col) && w.col >= 0 && w.col < COLS)) return "분단을 고르세요";
  if (w.kind === "search" && (s.searchesLeft <= 0 || !active.includes(w.target))) return s.searchesLeft <= 0 ? "소지품 검사를 다 썼어요" : "검사할 수험생을 고르세요";
  if (!["col", "front", "hallway", "search"].includes(w.kind)) return "어디를 볼지 고르세요";
  if (m.accuse !== null && (s.cardsLeft <= 0 || !active.includes(m.accuse))) return s.cardsLeft <= 0 ? "적발 카드를 다 썼어요" : "적발할 수험생을 고르세요";
  return null;
}

// ───────────────────────────────────────────── apply

export function applyAction(state: GameState, action: EngineAction): GameState {
  if (state.phase === "ended" || action.stage !== state.stage) return state;
  if (action.type === "TIMEOUT") return applyTimeout(state);
  const seat = action.seat;
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.seatCount) return state;
  if (action.type === "READY") {
    if ((state.phase !== "bell" && state.phase !== "review") || state.ready[seat]) return state;
    const s = clone(state);
    s.ready[seat] = true;
    s.seq++;
    return maybeAdvance(s);
  }
  if (action.type === "AID") {
    if (aidError(state, seat, action.aid)) return state;
    const s = clone(state);
    s.aid[seat] = action.aid;
    s.hint[seat] = hintFor(s, seat, action.aid);
    if (action.aid === "eraser") s.eraserUsed[seat] = true;
    s.idleStreak[seat] = 0;
    s.seq++;
    return s;
  }
  if (action.type === "STUDENT") {
    if (!action.move || studentMoveError(state, seat, action.move)) return state;
    const s = clone(state);
    s.moves[seat] = normalizeStudent(action.move);
    s.submitted[seat] = true;
    s.idleStreak[seat] = 0;
    s.seq++;
    return maybeAdvance(s);
  }
  if (action.type === "PROCTOR") {
    if (!action.move || proctorMoveError(state, seat, action.move)) return state;
    const s = clone(state);
    s.proctorMove = normalizeProctor(action.move);
    s.submitted[seat] = true;
    s.idleStreak[seat] = 0;
    s.seq++;
    return maybeAdvance(s);
  }
  return state;
}

function normalizeStudent(m: StudentMove): StudentMove {
  switch (m.kind) {
    case "solve":
      return { kind: "solve", answer: m.answer };
    case "note":
      return { kind: "note", target: m.target };
    default:
      return { kind: "toilet" };
  }
}

function normalizeProctor(m: ProctorMove): ProctorMove {
  const w = m.watch;
  const watch: Watch = w.kind === "col" ? { kind: "col", col: w.col } : w.kind === "search" ? { kind: "search", target: w.target } : { kind: w.kind };
  return { watch, accuse: m.accuse ?? null };
}

function applyTimeout(state: GameState): GameState {
  const s = clone(state);
  s.seq++;
  if (s.phase === "bell" || s.phase === "review") {
    s.ready = s.ready.map(() => true);
    return maybeAdvance(s);
  }
  const timeouts: Seat[] = [];
  for (const seat of pendingSeats(s)) {
    timeouts.push(seat);
    s.idleStreak[seat]++;
    s.submitted[seat] = true;
    if (seat === proctorOf(s)) s.proctorMove = { watch: { kind: "front" }, accuse: null };
    else s.moves[seat] = { kind: "solve", answer: -1 };
  }
  return resolveBeat(s, timeouts);
}

function maybeAdvance(s: GameState): GameState {
  if (pendingSeats(s).length > 0) return s;
  if (s.phase === "bell") {
    beginBeat(s);
    return s;
  }
  if (s.phase === "beat") return resolveBeat(s, []);
  if (s.phase === "review") {
    if (s.period + 1 >= s.subjects.length) return finish(s);
    s.period++;
    setupPeriod(s);
    s.stage++;
    return s;
  }
  return s;
}

/** Out-of-sight 부스럭 multiplier for `seat` this beat (watch + subject twists). */
export function signalMult(s: Pick<GameState, "subjects" | "period" | "desks">, watch: Watch, seat: Seat, beat: number): number {
  const subj = subjectOf(s);
  let m = subj.signalMult;
  if (subj.quietBeats && beat < subj.quietBeats) m *= subj.quietMult ?? 1;
  if (watch.kind === "col") m *= colOf(s, seat) === watch.col ? 1 : TUNING.watchOther;
  else if (watch.kind === "hallway") m *= TUNING.hallway;
  else if (watch.kind === "search") m *= TUNING.search;
  return m;
}

function resolveBeat(s: GameState, timeouts: Seat[]): GameState {
  const subj = subjectOf(s);
  const pm = s.proctorMove ?? { watch: { kind: "front" } as Watch, accuse: null };
  const watch = pm.watch;
  const active = activeStudents(s);
  const gain: number[] = Array(s.seatCount).fill(0);
  const cheatGain: number[] = Array(s.seatCount).fill(0);
  const received = new Set<Seat>();
  const toilet: Seat[] = [];
  const caught: { seat: Seat; by: CatchBy }[] = [];
  const catchSeat = (seat: Seat, by: CatchBy) => {
    if (caught.some((c) => c.seat === seat)) return;
    caught.push({ seat, by });
  };

  for (const seat of active) {
    const m = s.moves[seat] ?? { kind: "solve", answer: -1 };
    const q = s.quiz[seat];
    const aid = s.aid[seat];
    switch (m.kind) {
      case "solve": {
        const ok = !!q && m.answer === q.answer;
        const code = aid === "glance" ? "peek" : aid ?? "solve";
        s.trail[seat].push(`${code}${ok ? "+" : "-"}`);
        if (ok) gain[seat] += subj.solvePts;
        if (aid && AIDS[aid].cheat) {
          // whatever a copied answer earns is 커닝 점수 — a catch confiscates it
          if (ok) cheatGain[seat] += subj.solvePts;
          s.marks[seat]++;
          s.lastCheat[seat] = s.beat;
          s.tally = tallyAdd(s.tally, seat, "cheats");
        }
        break;
      }
      case "note":
        gain[seat] += TUNING.noteSenderPts;
        cheatGain[seat] += TUNING.noteSenderPts;
        s.marks[seat]++;
        s.lastCheat[seat] = s.beat;
        s.trail[seat].push(`note>${m.target}`);
        s.tally = tallyAdd(tallyAdd(s.tally, seat, "cheats"), seat, "notesSent");
        if (active.includes(m.target)) {
          gain[m.target] += subj.noteTargetPts;
          cheatGain[m.target] += subj.noteTargetPts;
          s.marks[m.target]++;
          s.lastCheat[m.target] = s.beat;
          received.add(m.target);
        }
        break;
      case "toilet":
        gain[seat] += TUNING.toiletPts;
        cheatGain[seat] += TUNING.toiletPts;
        s.toiletUsed[seat] = true;
        toilet.push(seat);
        s.trail[seat].push("toilet");
        break;
    }
  }
  for (const seat of received) s.trail[seat][s.trail[seat].length - 1] += "+recv";

  // 🚶 복도 순찰: whoever slipped out to the toilet this beat walks straight into the 감독관
  if (watch.kind === "hallway") {
    for (const seat of toilet) {
      if (nextRandom(s) >= TUNING.hallwayCatch) continue; // slipped into a stall in time
      s.marks[seat]++; // the phone in the stall counts as a 흔적
      catchSeat(seat, "hallway");
    }
  }
  let search: BeatRecord["search"] = null;
  if (watch.kind === "search") {
    s.searchesLeft--;
    const ok = s.eraserUsed[watch.target];
    search = { target: watch.target, ok };
    if (ok) catchSeat(watch.target, "search");
  }

  // signals — one roll per student, in seat order, so every replay agrees
  const signals: BeatRecord["signals"] = [];
  for (const seat of active) {
    if (toilet.includes(seat) || caught.some((c) => c.seat === seat)) continue;
    const m = s.moves[seat] ?? { kind: "solve", answer: -1 };
    const aid = s.aid[seat];
    const recv = received.has(seat);
    const roll = nextRandom(s);
    if (watch.kind === "col" && colOf(s, seat) === watch.col) {
      // 🚨 현행범: cheating right under the 감독관's nose is caught on the spot
      // (a 🤧 헛기침 up close is just a cough — the 감독관 can see nothing's going on)
      const p = m.kind === "note" ? TUNING.witness : aid ? AIDS[aid].witness : recv ? TUNING.witnessRecv : 0;
      if (roll < p) catchSeat(seat, "watch");
      continue;
    }
    const sig = TUNING.signal;
    const own = m.kind === "note" ? sig.noteSend : aid ? AIDS[aid].signal : sig.solve;
    const base = recv ? 1 - (1 - own) * (1 - sig.noteRecv) : own;
    const p = aid === "cough" ? 1 : Math.min(0.95, base * signalMult(s, watch, seat, s.beat));
    if (roll < p) signals.push({ seat, kind: "rustle" });
  }

  for (const seat of active) {
    const room = TUNING.periodCap - s.periodPts[seat];
    const g = Math.min(room, gain[seat]);
    const fromCheat = Math.min(g, cheatGain[seat]);
    s.periodPts[seat] += g;
    s.cheatPts[seat] += fromCheat;
  }

  let accuse: BeatRecord["accuse"] = null;
  if (pm.accuse !== null && active.includes(pm.accuse) && !caught.some((c) => c.seat === pm.accuse)) {
    s.cardsLeft--;
    const ok = caughtRedHanded(s.lastCheat[pm.accuse], s.beat);
    accuse = { target: pm.accuse, ok };
    if (ok) catchSeat(pm.accuse, "accuse");
    else {
      s.falses++;
      s.grievance[pm.accuse] += TUNING.grievance;
    }
  }

  const proctor = proctorOf(s);
  for (const c of caught) {
    // 🟨 경고: everything cheating earned this 교시 is confiscated (honest ✏️ points stay);
    // 🟥 퇴실 the second time — the whole 교시 is void
    s.caughtTimes[c.seat]++;
    s.periodPts[c.seat] = Math.max(0, s.periodPts[c.seat] - s.cheatPts[c.seat]);
    s.cheatPts[c.seat] = 0;
    s.lastCheat[c.seat] = -9;
    if (s.caughtTimes[c.seat] >= 2) {
      s.out[c.seat] = c.by;
      s.periodPts[c.seat] = 0;
    }
    s.catches++;
    s.tally = tallyAdd(tallyAdd(s.tally, proctor, "catches"), c.seat, "caught");
  }

  s.records = [...s.records, { beat: s.beat, watch, signals, toilet, caught, accuse, search, timeouts }];
  s.beat++;
  if (s.beat >= subj.beats || activeStudents(s).length === 0) return endPeriod(s);
  beginBeat(s);
  return s;
}

/**
 * 현행범 원칙: a 🚨 적발 resolved at the end of `beat` sticks only if the student
 * cheated in that beat or the one right before — older 흔적 have gone cold.
 * (🧴 지우개 메모 is physical evidence: 🎒 소지품 검사 finds it any time.)
 */
export function caughtRedHanded(lastCheat: number, beat: number): boolean {
  return lastCheat >= beat - 1;
}

/** 🎒 소지품 검사 per 교시: 2 once there are 4+ 수험생. */
export function searchesFor(seatCount: number): number {
  return seatCount - 1 >= 4 ? 2 : 1;
}

/** Points a student row is worth at the end of a 교시 (`pts` is already net of confiscation). */
export function studentGain(pts: number, caughtTimes: number, grievance: number): number {
  return pts + grievance - TUNING.catchPenalty * caughtTimes;
}

export function proctorGain(students: number, catches: number, falses: number): number {
  return (TUNING.proctorBase[students] ?? 6) + TUNING.catchPts * catches - TUNING.falsePenalty * falses;
}

function endPeriod(s: GameState): GameState {
  const proctor = proctorOf(s);
  const rows: PeriodRow[] = [];
  for (let seat = 0; seat < s.seatCount; seat++) {
    if (seat === proctor) {
      const gain = proctorGain(s.seatCount - 1, s.catches, s.falses);
      rows.push({ seat, role: "proctor", gain, pts: 0, marks: 0, caught: null, caughtTimes: 0, moves: [], grievance: 0, catches: s.catches, falses: s.falses });
      s.scores[seat] += gain;
      if (s.falses) s.tally = tallyAdd(s.tally, seat, "falseAccuse", s.falses);
      if (s.catches > 0 && s.falses === 0) s.tally = tallyAdd(s.tally, seat, "cleanProctor");
      s.tally = tallyMax(s.tally, seat, "maxCatches", s.catches);
      continue;
    }
    const times = s.caughtTimes[seat];
    const lastBy = [...s.records].reverse().flatMap((r) => r.caught.filter((c) => c.seat === seat).map((c) => c.by))[0] ?? null;
    const gain = studentGain(s.periodPts[seat], times, s.grievance[seat]);
    const moves = [...s.trail[seat]];
    while (moves.length < subjectOf(s).beats && s.out[seat]) moves.push("out");
    rows.push({ seat, role: "student", gain, pts: s.periodPts[seat], marks: s.marks[seat], caught: lastBy, caughtTimes: times, moves, grievance: s.grievance[seat], catches: 0, falses: 0 });
    s.scores[seat] += gain;
    if (s.out[seat]) s.tally = tallyAdd(s.tally, seat, "expelled");
    if (times === 0) {
      if (s.marks[seat] === 0) s.tally = tallyAdd(s.tally, seat, "honestPeriods");
      if (s.marks[seat] > 0) s.tally = tallyAdd(s.tally, seat, "escapes");
      if (s.periodPts[seat] >= TUNING.periodCap) s.tally = tallyAdd(s.tally, seat, "perfect");
      if (s.toiletUsed[seat]) s.tally = tallyAdd(s.tally, seat, "toiletWins");
      if (s.eraserUsed[seat]) s.tally = tallyAdd(s.tally, seat, "eraserWins");
      if (s.grievance[seat] > 0) s.tally = tallyAdd(s.tally, seat, "wrongedTimes");
      s.tally = tallyMax(s.tally, seat, "maxPeriod", gain);
    }
  }
  s.history = [...s.history, { period: s.period, subject: s.subjects[s.period], proctor, rows }];
  s.phase = "review";
  s.stage++;
  s.ready = Array(s.seatCount).fill(false);
  s.moves = Array(s.seatCount).fill(null);
  s.proctorMove = null;
  s.quiz = Array(s.seatCount).fill(null);
  s.aid = Array(s.seatCount).fill(null);
  s.hint = Array(s.seatCount).fill(null);
  s.submitted = Array(s.seatCount).fill(false);
  return s;
}

function finish(s: GameState): GameState {
  s.phase = "ended";
  s.stage++;
  const ranks = computeRankings(s);
  const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat);
  s.outcome = { winners };
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.tally = tallyMax(s.tally, seat, "maxScore", s.scores[seat]);
    if (winners.includes(seat)) s.tally = tallyAdd(s.tally, seat, "gamesWon");
    const t = tallyOf(s.tally, seat);
    if ((t.cheats ?? 0) === 0) s.tally = tallyAdd(s.tally, seat, "spotlessGames");
    if ((t.caught ?? 0) === 0 && (t.cheats ?? 0) >= 5) s.tally = tallyAdd(s.tally, seat, "phantomGames");
  }
  return s;
}

// ───────────────────────────────────────────── timers

export function stageDurationMs(s: GameState): number {
  switch (s.phase) {
    case "bell":
      return BELL_MS;
    case "beat":
      return s.options.beatSeconds * 1000;
    case "review":
      return REVIEW_MS;
    default:
      return 0;
  }
}

// ───────────────────────────────────────────── view (hidden info filter)

/**
 * What `seat` may see — same shape, secrets wiped. Until the 교시 review:
 * others' moves, 흔적, points, 지우개 use, quizzes, 도구 and hints, the trail and
 * every answer key (your own quiz arrives with answer −1) stay on the
 * server; the 감독관's pick is visible only to the 감독관 until the beat resolves.
 * Seed and rng are always wiped (they'd let anyone predict every 부스럭 roll).
 */
export function examView(state: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < state.seatCount ? seat : -1;
  if (state.phase === "ended") return { ...state, seed: 0, rng: 0, viewer: me };
  const mine = <T>(arr: T[], blank: T) => arr.map((v, i) => (i === me ? v : blank));
  return {
    ...state,
    seed: 0,
    rng: 0,
    viewer: me,
    periodPts: mine(state.periodPts, 0),
    marks: mine(state.marks, 0),
    cheatPts: mine(state.cheatPts, 0),
    lastCheat: mine(state.lastCheat, -9),
    eraserUsed: mine(state.eraserUsed, false),
    trail: state.trail.map((t, i) => (i === me ? t : [])),
    moves: mine(state.moves, null),
    proctorMove: me === proctorOf(state) ? state.proctorMove : null,
    // the answer key never leaves the server — only what a 도구 showed you
    quiz: state.quiz.map((q, i) => (i === me && q ? { ...q, answer: -1 } : null)),
    aid: mine(state.aid, null),
    hint: mine(state.hint, null),
    hintRoll: state.hintRoll.map(() => 0),
    hintAlt: state.hintAlt.map(() => 0),
  };
}

// ───────────────────────────────────────────── results

export interface Ranking {
  seat: Seat;
  rank: number;
}

/** Total-score ranking (ties share a rank). */
export function computeRankings(s: Pick<GameState, "scores">): Ranking[] {
  const sorted = [...new Set(s.scores)].sort((a, b) => b - a);
  return s.scores.map((v, seat) => ({ seat, rank: sorted.indexOf(v) + 1 }));
}

export function rankOf(s: Pick<GameState, "scores" | "seatCount">, seat: Seat): number {
  return computeRankings(s).find((r) => r.seat === seat)?.rank ?? s.seatCount;
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? [];
}

// ───────────────────────────────────────────── suspicion (public info only)

/** Prior chance a student cheats on a given beat — the model behind the 의심도 meter. */
export const SUSPICION_PRIOR = 0.3;
const AVG_CHEAT_SIGNAL = 0.32;

/** Belief that `seat` cheated during one resolved beat, from that beat's public record. */
export function beatSuspicion(s: Pick<GameState, "subjects" | "period" | "desks">, r: BeatRecord, seat: Seat): number {
  if (r.accuse?.target === seat && !r.accuse.ok) return 0; // a failed 적발 proved they were clean
  if (r.caught.some((c) => c.seat === seat)) return 0; // caught: the evidence was confiscated
  if (r.toilet.includes(seat)) return 0;
  const sig = r.signals.find((x) => x.seat === seat)?.kind ?? null;
  const q = SUSPICION_PRIOR;
  if (r.watch.kind === "col" && colOf(s, seat) === r.watch.col) return (q * (1 - TUNING.witness)) / (q * (1 - TUNING.witness) + (1 - q));
  const m = signalMult(s, r.watch, seat, r.beat);
  const pc = Math.min(0.95, AVG_CHEAT_SIGNAL * m);
  const ph = Math.min(0.95, TUNING.signal.solve * m);
  return sig === "rustle" ? (q * pc) / (q * pc + (1 - q) * ph) : (q * (1 - pc)) / (q * (1 - pc) + (1 - q) * (1 - ph));
}

/**
 * 의심도 — the chance a 🚨 적발 on `seat` this beat would stick, from public
 * records only: cheated last beat (from its 부스럭/목격) or cheats now (prior).
 * Shown to everyone and used by both bot roles.
 */
export function suspicionOf(s: GameState, seat: Seat): number {
  if (s.out[seat]) return 1;
  const last = s.records[s.records.length - 1];
  const prev = last ? beatSuspicion(s, last, seat) : 0;
  return 1 - (1 - prev) * (1 - SUSPICION_PRIOR);
}

export function beatClock(s: Pick<GameState, "subjects" | "period">, beat: number): string {
  const subj = subjectOf(s);
  const [h, m] = subj.start.split(":").map(Number);
  const total = h * 60 + m + beat * (subj.beats === 4 ? 7 : 13);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
