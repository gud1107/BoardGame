import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { seededRng } from "@/lib/rng";
import { decomposeSyllable, isHangulSyllable, isPureHangulWord } from "@/games/piecesOfLanguage/hangul";
import { CATEGORIES, CATEGORY_INFO, PUZZLES, diffCells, puzzlePool, type Category, type Difficulty } from "./puzzles";

/**
 * 한끗 차이 (one-letter-off) — 규칙 원전: boardGameRule/한끗차이/한끗차이.md
 *
 * 화이트보드에 정답에서 한 음절만 바꾼 단어(디버거)가 적힌다 — "두 글자" 옵션이면 두 음절(고양이 → 고무줄). 풀이자는 매 스텝 동시에 몰래
 * 🔍 글자 짚기(그 칸이 바뀐 칸인가?) · 📣 정답 외치기 · 🤫 귓속말 힌트 · ⏭ 넘기기 중 하나를 고르고,
 * 한꺼번에 공개한다. 짚은 **칸은 본인만**, 성공/실패는 모두가 안다. 외친 단어는 모두에게 들린다.
 *
 * 숨김 정보(정답·바뀐 칸·남이 짚은 칸·귓속말·이번 스텝 선택·시드·문제 번호)는 `oneView`가 지운다.
 */

export type Seat = number;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const ROUND_OPTIONS = [3, 5, 7] as const;
export const STEP_SECONDS = [15, 20, 30] as const;
export const DIFFICULTIES: Difficulty[] = ["easy", "normal", "hard"];
export type SetterMode = "auto" | "rotate";
export const CHANGE_OPTIONS = [1, 2] as const;
export type Changes = (typeof CHANGE_OPTIONS)[number];

export interface GameOptions {
  rounds: (typeof ROUND_OPTIONS)[number];
  stepSeconds: (typeof STEP_SECONDS)[number];
  difficulty: Difficulty;
  /** auto = 진행자(시스템)가 출제, rotate = 3인 이상에서 한 명씩 돌아가며 출제. */
  setter: SetterMode;
  /** 바뀐 음절 수 — 1 = 한 글자(기본), 2 = 두 글자. */
  changes: Changes;
}
export const DEFAULT_OPTIONS: GameOptions = { rounds: 5, stepSeconds: 20, difficulty: "normal", setter: "auto", changes: 1 };

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const x = o ?? {};
  return {
    rounds: ROUND_OPTIONS.includes(x.rounds as never) ? (x.rounds as GameOptions["rounds"]) : DEFAULT_OPTIONS.rounds,
    stepSeconds: STEP_SECONDS.includes(x.stepSeconds as never) ? (x.stepSeconds as GameOptions["stepSeconds"]) : DEFAULT_OPTIONS.stepSeconds,
    difficulty: DIFFICULTIES.includes(x.difficulty as Difficulty) ? (x.difficulty as Difficulty) : DEFAULT_OPTIONS.difficulty,
    setter: x.setter === "rotate" ? "rotate" : "auto",
    changes: x.changes === 2 ? 2 : 1,
  };
}

export const DIFFICULTY_INFO: Record<Difficulty, { label: string; hint: string }> = {
  easy: { label: "🌱 쉬움", hint: "3글자 · 바로 떠오르는 단어" },
  normal: { label: "📝 보통", hint: "3글자 · 조금 헷갈리는 단어까지" },
  hard: { label: "🔥 어려움", hint: "4글자 · 헷갈리는 후보가 있는 단어" },
};

export const MAX_HINTS = 2;
export const COMPOSE_MS = 60_000;
export const SEAT_ICONS = ["🐰", "🦊", "🐻", "🐼", "🐯", "🐸"];
export const MIN_WORD = 3;
export const MAX_WORD = 5;

export const CHANGES_INFO: Record<Changes, { label: string; hint: string; short: string }> = {
  1: { label: "☝️ 한 글자", hint: "디버거 → 햄버거", short: "한 글자" },
  2: { label: "✌️ 두 글자", hint: "고무줄 → 고양이 · 두 칸 다 찾아야 해요", short: "두 글자" },
};

/* ── types ────────────────────────────────────────────────────────── */

export type Act = { kind: "probe"; pos: number } | { kind: "guess"; word: string } | { kind: "hint" } | { kind: "pass" };

export interface Hint {
  kind: "cat" | "cho";
  /** 분류(cat) 또는 바뀐 칸 원래 글자의 초성(cho). */
  value: string;
}

export interface StepEvent {
  seat: Seat;
  kind: Act["kind"];
  /** 짚기·외치기 결과. 짚은 칸은 여기 없다(본인 `probes`에만). */
  ok?: boolean;
  word?: string;
  /** 시간 초과로 넘어간 것. */
  auto?: boolean;
}

export interface Puzzle {
  shown: string;
  /** 정답 — 모르는 좌석의 보기에서는 "". */
  answer: string;
  /** 바뀐 칸들(0부터, 오름차순). 보기에서는 그 좌석이 아는 칸만 남는다(출제자·라운드 끝 = 전부, 풀이자 = 짚어서 찾은 칸). */
  cells: number[];
  /** 분류 — 모르는 좌석의 보기에서는 "". */
  category: Category | "";
}

export interface RoundRecord {
  round: number;
  shown: string;
  answer: string;
  cells: number[];
  category: Category;
  setter: Seat | -1;
  solvers: Seat[];
  steps: number;
  gains: number[];
}

export type Phase = "compose" | "step" | "reveal" | "roundEnd" | "ended";

export interface GameState {
  seed: number;
  /** 이 사본을 걸러 준 좌석(oneView), -1 = 전체 상태. */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  stage: number;
  round: number;
  totalRounds: number;
  /** 이번 라운드 출제자 좌석, -1 = 진행자(자동 출제). */
  setter: Seat | -1;
  /** 출제자 모드에서 시간 초과로 자동 출제됐다(출제자 점수 없음). */
  autoComposed: boolean;
  puzzle: Puzzle;
  step: number;
  maxSteps: number;
  choices: (Act | null)[];
  submitted: boolean[];
  /** 좌석별로 이번 라운드에 짚은 칸(본인 것만 보임). */
  probes: number[][];
  /** 바뀐 칸을 몇 개 찾았나 — 공개(짚기 성공은 모두가 안다). */
  hits: number[];
  /** 바뀐 칸을 전부 찾았나 — 공개. */
  found: boolean[];
  hintsUsed: number[];
  /** 좌석별 귓속말 내용(본인 것만 보임). */
  hints: Hint[][];
  /** 이번 라운드에 틀린 외침(공개). */
  wrong: string[];
  /** 방금 공개된 스텝의 결과. */
  events: StepEvent[];
  /** 이번 라운드 스텝별 공개 기록. */
  log: { step: number; events: StepEvent[] }[];
  scores: number[];
  roundGain: number[];
  solvedBy: Seat[];
  roundOver: boolean;
  ready: boolean[];
  idleStreak: number[];
  /** 쓴 문제 번호 — 보기에서는 지운다(번호로 정답을 찾을 수 있어서). */
  used: number[];
  history: RoundRecord[];
  tally?: StatTally;
  outcome: { winners: Seat[] } | null;
}

export type EngineAction =
  | { type: "ACT"; seat: Seat; stage: number; act: Act }
  | { type: "COMPOSE"; seat: Seat; stage: number; answer: string; cells: number[]; syllables: string; category: Category }
  | { type: "READY"; seat: Seat; stage: number }
  | { type: "TIMEOUT"; stage: number };

/* ── queries ──────────────────────────────────────────────────────── */

const seats = (n: number) => Array.from({ length: n }, (_, i) => i);
const fill = <T>(n: number, v: T): T[] => Array.from({ length: n }, () => v);

export function isRotate(s: Pick<GameState, "options" | "seatCount">): boolean {
  return s.options.setter === "rotate" && s.seatCount >= 3;
}

export function solversOf(s: Pick<GameState, "seatCount" | "setter">): Seat[] {
  return seats(s.seatCount).filter((i) => i !== s.setter);
}

export function pendingSeats(s: GameState): Seat[] {
  switch (s.phase) {
    case "compose":
      return s.setter >= 0 ? [s.setter] : [];
    case "step":
      return solversOf(s).filter((i) => !s.submitted[i]);
    case "reveal":
    case "roundEnd":
      return seats(s.seatCount).filter((i) => !s.ready[i]);
    default:
      return [];
  }
}

/** 정답 점수: 1스텝 5점, 2스텝 4점, 3스텝 3점, 그 뒤 2점. */
export const solveGain = (step: number) => Math.max(2, 6 - step);
/** 출제자 점수: 너무 빨리 풀리면(1~2스텝) 1점, 적당하면 4점, 아무도 못 풀면 0점. */
export const setterGain = (solved: boolean, step: number) => (!solved ? 0 : step <= 2 ? 1 : 4);

export function revealMs(s: Pick<GameState, "events" | "roundOver">): number {
  const shown = s.events.filter((e) => e.kind !== "pass").length;
  return Math.min(10_000, 2200 + shown * 1300);
}

export function stageDurationMs(s: GameState): number {
  switch (s.phase) {
    case "compose":
      return COMPOSE_MS;
    case "step":
      return s.options.stepSeconds * 1000;
    case "reveal":
      return revealMs(s);
    case "roundEnd":
      return s.round >= s.totalRounds ? 8000 : 7000;
    default:
      return 0;
  }
}

export function choChar(syllable: string): string {
  return isHangulSyllable(syllable) ? decomposeSyllable(syllable).cho : "";
}

export function hintText(h: Hint): string {
  if (h.kind === "cat") return `${CATEGORY_INFO[h.value as Category]?.whisper ?? h.value}`;
  const chos = [...h.value];
  return chos.length > 1 ? `바뀐 글자들의 원래 초성은 앞에서부터 ${chos.map((c) => `'${c}'`).join(", ")}이야` : `바뀐 글자의 원래 초성은 '${h.value}'이야`;
}

/* ── validation ───────────────────────────────────────────────────── */

export function guessError(shown: string, word: string, changes: Changes = 1): string | null {
  const w = word.trim();
  if (!w) return "단어를 입력하세요";
  if (!isPureHangulWord(w)) return "완성된 한글 글자로만 써 주세요";
  if (w.length !== shown.length) return `${shown.length}글자로 써 주세요`;
  if (w === shown) return "문제와 똑같은 단어예요";
  if (diffCells(shown, w)?.length !== changes) return changes === 1 ? "딱 한 글자만 바꿔서 외칠 수 있어요" : "딱 두 글자만 바꿔서 외칠 수 있어요";
  return null;
}

export function actError(s: GameState, seat: Seat, act: Act): string | null {
  if (s.phase !== "step") return "지금은 고를 때가 아니에요";
  if (!solversOf(s).includes(seat)) return "출제자는 풀 수 없어요";
  if (s.submitted[seat]) return "이미 골랐어요";
  switch (act.kind) {
    case "probe":
      if (!Number.isInteger(act.pos) || act.pos < 0 || act.pos >= s.puzzle.shown.length) return "칸을 골라 주세요";
      if (s.found[seat]) return s.options.changes > 1 ? "바뀐 칸을 다 찾았어요" : "이미 바뀐 칸을 찾았어요";
      if (s.probes[seat]?.includes(act.pos)) return "이미 짚어 본 칸이에요";
      return null;
    case "guess": {
      const e = guessError(s.puzzle.shown, act.word, s.options.changes);
      if (e) return e;
      if (s.wrong.includes(act.word.trim())) return "이미 누가 외쳐서 틀린 단어예요";
      return null;
    }
    case "hint":
      return s.hintsUsed[seat] >= MAX_HINTS ? "귓속말을 다 썼어요" : null;
    case "pass":
      return null;
    default:
      return "알 수 없는 행동";
  }
}

export function composeError(s: GameState, seat: Seat, answer: string, cells: number[], syllables: string, category: string): string | null {
  if (s.phase !== "compose" || seat !== s.setter) return "지금은 출제할 때가 아니에요";
  const k = s.options.changes;
  const a = answer.trim();
  if (!isPureHangulWord(a)) return "정답은 완성된 한글로만 써 주세요";
  if (a.length < MIN_WORD || a.length > MAX_WORD) return `정답은 ${MIN_WORD}~${MAX_WORD}글자로 해 주세요`;
  if (!Array.isArray(cells) || cells.length !== k || new Set(cells).size !== k || cells.some((p) => !Number.isInteger(p) || p < 0 || p >= a.length))
    return k > 1 ? `바꿀 칸을 ${k}개 골라 주세요` : "바꿀 칸을 골라 주세요";
  if (typeof syllables !== "string" || syllables.length !== k || ![...syllables].every(isHangulSyllable))
    return k > 1 ? "바꿔 넣을 글자를 칸마다 하나씩 써 주세요" : "바꿔 넣을 글자 하나를 써 주세요";
  if (cells.some((p, i) => syllables[i] === a[p])) return "원래 글자와 다른 글자를 넣어 주세요";
  if (!CATEGORIES.includes(category as Category)) return "분류를 골라 주세요";
  return null;
}

/* ── flow ─────────────────────────────────────────────────────────── */

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts = sanitizeOptions(options);
  const base: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    phase: "step",
    stage: 0,
    round: 0,
    totalRounds: opts.setter === "rotate" && n >= 3 ? n : opts.rounds,
    setter: -1,
    autoComposed: false,
    puzzle: { shown: "", answer: "", cells: [], category: "" },
    step: 0,
    maxSteps: 0,
    choices: fill(n, null),
    submitted: fill(n, false),
    probes: seats(n).map(() => []),
    hits: fill(n, 0),
    found: fill(n, false),
    hintsUsed: fill(n, 0),
    hints: seats(n).map(() => []),
    wrong: [],
    events: [],
    log: [],
    scores: fill(n, 0),
    roundGain: fill(n, 0),
    solvedBy: [],
    roundOver: false,
    ready: fill(n, false),
    idleStreak: fill(n, 0),
    used: [],
    history: [],
    tally: {},
    outcome: null,
  };
  return beginRound(base, 1);
}

/** 이 라운드의 자동 출제 문제(시드로 결정 — 서버만 시드를 안다). */
export function autoPuzzle(s: Pick<GameState, "seed" | "options" | "used">, round: number): { idx: number; puzzle: Puzzle } {
  const all = puzzlePool(s.options.difficulty, s.options.changes);
  let pool = all.filter((i) => !s.used.includes(i));
  if (pool.length === 0) pool = all;
  const rng = seededRng((s.seed ^ Math.imul(round + 1, 0x9e3779b1)) >>> 0);
  const idx = pool[Math.floor(rng() * pool.length)];
  const p = PUZZLES[idx];
  return { idx, puzzle: { shown: p.shown, answer: p.answer, cells: diffCells(p.answer, p.shown) ?? [], category: p.category } };
}

function beginRound(s: GameState, round: number): GameState {
  if (round > s.totalRounds) return endGame(s);
  const n = s.seatCount;
  const fresh: GameState = {
    ...s,
    round,
    stage: s.stage + 1,
    choices: fill(n, null),
    submitted: fill(n, false),
    probes: seats(n).map(() => []),
    hits: fill(n, 0),
    found: fill(n, false),
    hintsUsed: fill(n, 0),
    hints: seats(n).map(() => []),
    wrong: [],
    events: [],
    log: [],
    roundGain: fill(n, 0),
    solvedBy: [],
    roundOver: false,
    ready: fill(n, false),
    autoComposed: false,
    step: 0,
  };
  if (isRotate(s)) {
    const setter = (round - 1) % n;
    return { ...fresh, phase: "compose", setter, puzzle: { shown: "", answer: "", cells: [], category: "" }, maxSteps: 0 };
  }
  const { idx, puzzle } = autoPuzzle(s, round);
  return startSteps({ ...fresh, setter: -1, used: [...s.used, idx] }, puzzle);
}

function startSteps(s: GameState, puzzle: Puzzle): GameState {
  return { ...s, phase: "step", puzzle, step: 1, maxSteps: puzzle.shown.length + 2 + puzzle.cells.length, choices: fill(s.seatCount, null), submitted: fill(s.seatCount, false), events: [] };
}

function resolveStep(s: GameState, timedOut: boolean[]): GameState {
  const n = s.seatCount;
  const probes = s.probes.map((p) => [...p]);
  const hits = [...s.hits];
  const found = [...s.found];
  const hintsUsed = [...s.hintsUsed];
  const hints = s.hints.map((h) => [...h]);
  const wrong = [...s.wrong];
  const scores = [...s.scores];
  const roundGain = [...s.roundGain];
  const solvedBy: Seat[] = [...s.solvedBy];
  const events: StepEvent[] = [];
  let t = s.tally;
  const { answer, cells, shown } = s.puzzle;

  for (const seat of solversOf(s)) {
    const act: Act = s.choices[seat] ?? { kind: "pass" };
    if (act.kind === "probe") {
      const ok = cells.includes(act.pos);
      probes[seat].push(act.pos);
      if (ok) hits[seat] += 1;
      if (hits[seat] >= cells.length) found[seat] = true;
      t = tallyAdd(t, seat, "probes");
      if (ok) t = tallyAdd(t, seat, "probeHits");
      events.push({ seat, kind: "probe", ok });
    } else if (act.kind === "guess") {
      const word = act.word.trim();
      const ok = word === answer;
      if (ok) {
        solvedBy.push(seat);
        const g = solveGain(s.step);
        scores[seat] += g;
        roundGain[seat] += g;
        t = tallyAdd(t, seat, "solves");
        if (s.step === 1) t = tallyAdd(t, seat, "firstStepSolves");
        if (s.hintsUsed[seat] === 0) t = tallyAdd(t, seat, "noHintSolves");
        if (!s.found[seat]) t = tallyAdd(t, seat, "blindSolves");
      } else {
        if (!wrong.includes(word)) wrong.push(word);
        const before = scores[seat];
        scores[seat] = Math.max(0, before - 1);
        roundGain[seat] += scores[seat] - before;
        t = tallyAdd(t, seat, "wrongGuesses");
      }
      events.push({ seat, kind: "guess", ok, word });
    } else if (act.kind === "hint") {
      hintsUsed[seat] += 1;
      hints[seat].push(hintsUsed[seat] === 1 ? { kind: "cat", value: s.puzzle.category } : { kind: "cho", value: cells.map((p) => choChar(answer[p])).join("") });
      t = tallyAdd(t, seat, "hints");
      events.push({ seat, kind: "hint" });
    } else {
      events.push({ seat, kind: "pass", auto: timedOut[seat] || undefined });
    }
  }

  const roundOver = solvedBy.length > 0 || s.step >= s.maxSteps;
  if (roundOver && s.setter >= 0 && !s.autoComposed) {
    const g = setterGain(solvedBy.length > 0, s.step);
    scores[s.setter] += g;
    roundGain[s.setter] += g;
    t = tallyAdd(t, s.setter, "setterPoints", g);
    if (g === 4) t = tallyAdd(t, s.setter, "goldilocks");
  }
  if (roundOver) for (const seat of solversOf(s)) t = tallyAdd(t, seat, "roundsPlayed");
  void shown;

  return {
    ...s,
    phase: "reveal",
    stage: s.stage + 1,
    probes,
    hits,
    found,
    hintsUsed,
    hints,
    wrong,
    scores,
    roundGain,
    solvedBy,
    events,
    log: [...s.log, { step: s.step, events }],
    roundOver,
    ready: fill(n, false),
    choices: fill(n, null),
    tally: t,
  };
}

function afterReveal(s: GameState): GameState {
  if (!s.roundOver) {
    return { ...s, phase: "step", stage: s.stage + 1, step: s.step + 1, submitted: fill(s.seatCount, false), choices: fill(s.seatCount, null) };
  }
  const p = s.puzzle;
  const record: RoundRecord = {
    round: s.round,
    shown: p.shown,
    answer: p.answer,
    cells: p.cells,
    category: p.category as Category,
    setter: s.setter,
    solvers: s.solvedBy,
    steps: s.step,
    gains: s.roundGain,
  };
  return { ...s, phase: "roundEnd", stage: s.stage + 1, ready: fill(s.seatCount, false), history: [...s.history, record] };
}

function endGame(s: GameState): GameState {
  const best = Math.max(...s.scores);
  const winners = seats(s.seatCount).filter((i) => s.scores[i] === best);
  let t = s.tally;
  for (const seat of seats(s.seatCount)) {
    t = tallyMax(t, seat, "maxScore", s.scores[seat]);
    if (winners.includes(seat)) t = tallyAdd(t, seat, "wins");
  }
  return { ...s, phase: "ended", stage: s.stage + 1, tally: t, outcome: { winners } };
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  const s = state;
  if (!a || s.phase === "ended" || a.stage !== s.stage) return s;
  switch (a.type) {
    case "ACT": {
      if (actError(s, a.seat, a.act)) return s;
      const act: Act =
        a.act.kind === "probe" ? { kind: "probe", pos: a.act.pos } : a.act.kind === "guess" ? { kind: "guess", word: a.act.word.trim() } : { kind: a.act.kind };
      const choices = s.choices.map((c, i) => (i === a.seat ? act : c));
      const submitted = s.submitted.map((v, i) => v || i === a.seat);
      const idleStreak = s.idleStreak.map((v, i) => (i === a.seat ? 0 : v));
      const next = { ...s, choices, submitted, idleStreak };
      return solversOf(next).every((i) => submitted[i]) ? resolveStep(next, fill(s.seatCount, false)) : next;
    }
    case "COMPOSE": {
      if (composeError(s, a.seat, a.answer, a.cells, a.syllables, a.category)) return s;
      const answer = a.answer.trim();
      const chars = [...answer];
      a.cells.forEach((p, i) => (chars[p] = a.syllables[i]));
      const shown = chars.join("");
      const cells = diffCells(answer, shown) ?? [];
      const idleStreak = s.idleStreak.map((v, i) => (i === a.seat ? 0 : v));
      const tally = tallyAdd(s.tally, a.seat, "composed");
      return startSteps({ ...s, idleStreak, tally, stage: s.stage + 1 }, { shown, answer, cells, category: a.category });
    }
    case "READY": {
      if ((s.phase !== "reveal" && s.phase !== "roundEnd") || s.ready[a.seat] !== false) return s;
      const ready = s.ready.map((v, i) => v || i === a.seat);
      const next = { ...s, ready };
      if (!ready.every(Boolean)) return next;
      return s.phase === "reveal" ? afterReveal(next) : beginRound(next, s.round + 1);
    }
    case "TIMEOUT": {
      if (s.phase === "compose") {
        const { idx, puzzle } = autoPuzzle(s, s.round);
        const idleStreak = s.idleStreak.map((v, i) => (i === s.setter ? v + 1 : v));
        return startSteps({ ...s, idleStreak, autoComposed: true, used: [...s.used, idx], stage: s.stage + 1 }, puzzle);
      }
      if (s.phase === "step") {
        const timedOut = seats(s.seatCount).map((i) => solversOf(s).includes(i) && !s.submitted[i]);
        const idleStreak = s.idleStreak.map((v, i) => (timedOut[i] ? v + 1 : v));
        return resolveStep({ ...s, idleStreak }, timedOut);
      }
      if (s.phase === "reveal") return afterReveal(s);
      if (s.phase === "roundEnd") return beginRound(s, s.round + 1);
      return s;
    }
    default:
      return s;
  }
}

/* ── hidden information ───────────────────────────────────────────── */

/** 이 좌석이 정답을 아는가 — 출제자이거나 라운드가 끝났을 때. */
export function knowsAnswer(s: Pick<GameState, "phase" | "setter">, seat: Seat): boolean {
  return s.phase === "roundEnd" || s.phase === "ended" || (seat >= 0 && seat === s.setter);
}

/**
 * `seat`가 볼 수 있는 것: 시드·문제 번호는 없고, 정답·분류는 출제자와 라운드 끝에만, 바뀐 칸은
 * 거기에 더해 그 칸을 짚어서 찾은 본인에게만(두 글자 모드면 찾은 칸만). 남이 짚은 칸·남의 귓속말·
 * 남의 이번 스텝 선택은 비운다.
 */
export function oneView(state: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < state.seatCount ? seat : -1;
  const knows = knowsAnswer(state, me);
  const p = state.puzzle;
  const mine = me >= 0 ? (state.probes[me] ?? []) : [];
  const cells = knows ? p.cells : p.cells.filter((c) => mine.includes(c));
  return {
    ...state,
    seed: 0,
    viewer: me,
    used: [],
    puzzle: { shown: p.shown, answer: knows ? p.answer : "", cells, category: knows ? p.category : "" },
    choices: state.choices.map((c, i) => (i === me ? c : null)),
    probes: state.probes.map((x, i) => (i === me ? x : [])),
    hints: state.hints.map((x, i) => (i === me ? x : [])),
  };
}

/* ── results ──────────────────────────────────────────────────────── */

export interface Ranking {
  seat: Seat;
  rank: number;
}

export function computeRankings(s: Pick<GameState, "scores" | "seatCount">): Ranking[] {
  return seats(s.seatCount)
    .map((seat) => ({ seat, rank: 1 + s.scores.filter((x) => x > s.scores[seat]).length }))
    .sort((a, b) => a.rank - b.rank || a.seat - b.seat);
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}
