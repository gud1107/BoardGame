import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, type StatTally } from "@/games/shared/statTally";

/**
 * 방탈출: 나눠진 단서 (split-clue-escape) — a 2-4 player co-op escape room.
 *
 * Six devices are opened in a row against one shared clock. Each device has
 * one 🔧 operator (the only seat that can enter an answer) and its clues sit
 * on the OTHER seats' screens, so the team has to talk it through. Every
 * device is generated from the seed, so a room can't be learned by heart.
 * Solving devices 1-5 hands someone a 🗝️ key fragment (shape = digit); the
 * last door asks for the fragments in the order drawn on it.
 *
 * Lockstep (same as yutParty): every client applies the same actions. Times
 * are in the host's clock: the room passes `hostNow` with game-start/state-sync
 * so each client keeps an offset, and actions carry `at` in that clock.
 * Everything is in every client's state — hiding clues is a UI matter (co-op:
 * peeking only spoils your own game).
 */

export type SeatIndex = number;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

// ───────────────────────── options ─────────────────────────

export type Difficulty = "easy" | "normal" | "hard";
export type ThemeId = "manor" | "lab" | "train";
export interface EscapeOptions {
  difficulty: Difficulty;
  theme: ThemeId | "random";
}
export const DEFAULT_OPTIONS: EscapeOptions = { difficulty: "normal", theme: "random" };

export interface DifficultySpec {
  label: string;
  timeMs: number;
  penaltyMs: number;
  hints: number;
  symbols: number;
  codeLen: number;
  grid: number;
  wirePages: number[];
  wireRules: number;
  /** extra holders get twist notes (map shift, clock offset) */
  twists: boolean;
}
export const DIFFICULTY: Record<Difficulty, DifficultySpec> = {
  easy: { label: "🌱 쉬움", timeMs: 20 * 60_000, penaltyMs: 15_000, hints: 5, symbols: 3, codeLen: 3, grid: 4, wirePages: [3, 4], wireRules: 2, twists: false },
  normal: { label: "🔐 보통", timeMs: 15 * 60_000, penaltyMs: 30_000, hints: 3, symbols: 4, codeLen: 4, grid: 5, wirePages: [4, 5, 6], wireRules: 3, twists: true },
  hard: { label: "💀 어려움", timeMs: 11 * 60_000, penaltyMs: 45_000, hints: 2, symbols: 5, codeLen: 4, grid: 5, wirePages: [4, 5, 6], wireRules: 4, twists: true },
};

export function normalizeOptions(o?: Partial<EscapeOptions> | null): EscapeOptions {
  const difficulty: Difficulty = o?.difficulty && o.difficulty in DIFFICULTY ? o.difficulty : DEFAULT_OPTIONS.difficulty;
  const theme = o?.theme && (o.theme === "random" || o.theme in THEMES) ? o.theme : DEFAULT_OPTIONS.theme;
  return { difficulty, theme };
}

// ───────────────────────── themes ─────────────────────────

export type PuzzleKind = "symbols" | "wires" | "map" | "code" | "clock" | "door";
export const PUZZLE_KINDS: readonly PuzzleKind[] = ["symbols", "wires", "map", "code", "clock", "door"];

export interface Theme {
  name: string;
  emoji: string;
  intro: string;
  outro: string;
  bg: string;
  accent: string;
  names: Record<PuzzleKind, string>;
  icons: Record<PuzzleKind, string>;
  landmarks: readonly (readonly [string, string])[];
}
export const THEMES: Record<ThemeId, Theme> = {
  manor: {
    name: "유령 저택의 서재",
    emoji: "🕯️",
    intro: "폭풍우 치는 밤, 저택 서재의 문이 등 뒤에서 철컥 잠겼어요. 촛불이 다 타기 전에 나가야 해요!",
    outro: "비밀 책장이 스르륵 돌아가고, 새벽 공기가 들어와요.",
    bg: "linear-gradient(160deg,#1e1530 0%,#2a1d14 100%)",
    accent: "#c4b5fd",
    names: { symbols: "초상화 액자", wires: "샹들리에 배선함", map: "서재 지도 서랍장", code: "금고 다이얼", clock: "괘종시계", door: "비밀 책장 문" },
    icons: { symbols: "🖼️", wires: "💡", map: "🗄️", code: "🧰", clock: "🕰️", door: "🚪" },
    landmarks: [["🕯️", "촛대"], ["📚", "책더미"], ["🪞", "거울"], ["🎹", "피아노"], ["🛋️", "소파"], ["🪴", "화분"], ["🦉", "부엉이"], ["🍷", "와인잔"]],
  },
  lab: {
    name: "봉쇄된 연구소",
    emoji: "🧪",
    intro: "실험실에 경보가 울리고 격벽이 내려왔어요. 봉쇄 해제 코드를 찾아 밖으로!",
    outro: "격벽이 쿵 하고 열리고, 비상구 초록 불이 켜져요.",
    bg: "linear-gradient(160deg,#0b2530 0%,#0f172a 100%)",
    accent: "#67e8f9",
    names: { symbols: "시약 선반 잠금", wires: "전원 차단기", map: "표본 보관함", code: "냉동고 자물쇠", clock: "반응 타이머", door: "격벽 해제 패널" },
    icons: { symbols: "⚗️", wires: "🔌", map: "🧫", code: "🧊", clock: "⏲️", door: "🚨" },
    landmarks: [["🔬", "현미경"], ["🧯", "소화기"], ["🧬", "DNA 모형"], ["🦠", "배양 접시"], ["🧲", "자석"], ["🔭", "망원경"], ["🐁", "실험 쥐"], ["💊", "알약 통"]],
  },
  train: {
    name: "한밤의 야간열차",
    emoji: "🚂",
    intro: "잠에서 깨 보니 객차 문이 모두 잠겨 있고, 열차는 종착역을 향해 달리고 있어요!",
    outro: "비상 해치가 열리고, 열차가 역에 멈춰 서요.",
    bg: "linear-gradient(160deg,#2b1a0e 0%,#111827 100%)",
    accent: "#fcd34d",
    names: { symbols: "짐칸 표지판", wires: "기관실 배선", map: "객실 좌석표", code: "차장실 금고", clock: "역 시계", door: "비상 해치" },
    icons: { symbols: "🧳", wires: "⚡", map: "💺", code: "💼", clock: "🕛", door: "🛗" },
    landmarks: [["🧳", "여행 가방"], ["🎫", "승차권"], ["☕", "커피"], ["🧣", "목도리"], ["📰", "신문"], ["🎩", "중절모"], ["🐈", "고양이"], ["🥪", "샌드위치"]],
  },
};
export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

// ───────────────────────── puzzle data ─────────────────────────

/** Symbols come in look-alike pairs so a decoy is always the twin of a real one. */
export const SYMBOL_PAIRS: readonly (readonly [string, string])[] = [
  ["🌙", "🌛"],
  ["⭐", "🌟"],
  ["🔑", "🗝️"],
  ["🔔", "🛎️"],
  ["🐟", "🐠"],
  ["🌹", "🌷"],
  ["🔥", "🕯️"],
  ["🐦", "🦅"],
  ["☂️", "🌂"],
  ["⏳", "⌛"],
  ["🍎", "🍏"],
  ["👑", "🎩"],
];

export type WireColor = "red" | "blue" | "yellow" | "black" | "white";
export const WIRE_COLORS: readonly WireColor[] = ["red", "blue", "yellow", "black", "white"];
export const WIRE_INFO: Record<WireColor, { name: string; adj: string; hex: string; dash: string }> = {
  red: { name: "빨강", adj: "빨간", hex: "#ef4444", dash: "" },
  blue: { name: "파랑", adj: "파란", hex: "#3b82f6", dash: "6 3" },
  yellow: { name: "노랑", adj: "노란", hex: "#eab308", dash: "2 3" },
  black: { name: "검정", adj: "검은", hex: "#1f2937", dash: "10 2 2 2" },
  white: { name: "흰색", adj: "흰", hex: "#f8fafc", dash: "1 2" },
};
export type WireCond = { t: "none" | "atLeast2" | "exactly1" | "top" | "bottom"; c: WireColor };
export type WireTarget = { t: "nth"; n: number } | { t: "bottom" } | { t: "firstOf" | "lastOf"; c: WireColor };
export interface WireRule {
  cond: WireCond;
  target: WireTarget;
}
export interface WirePage {
  count: number;
  rules: WireRule[];
  /** 1-based wire when no rule applies */
  fallback: number;
}

export const SHAPES: readonly { glyph: string; name: string; color: string }[] = [
  { glyph: "▲", name: "세모", color: "#f87171" },
  { glyph: "●", name: "동그라미", color: "#60a5fa" },
  { glyph: "■", name: "네모", color: "#4ade80" },
  { glyph: "★", name: "별", color: "#facc15" },
  { glyph: "◆", name: "마름모", color: "#c084fc" },
];

export interface SymbolsPuzzle {
  kind: "symbols";
  operator: SeatIndex;
  seq: string[];
  keypad: string[];
  /** who sees which positions (0-based) */
  parts: { seat: SeatIndex; positions: number[] }[];
}
export interface WiresPuzzle {
  kind: "wires";
  operator: SeatIndex;
  wires: WireColor[];
  pages: WirePage[];
  pageHolders: { seat: SeatIndex; pages: number[] }[];
  /** 0-based */
  answer: number;
  /** index of the rule that applied (-1 = fallback) */
  ruleIndex: number;
  cut: number[];
}
export interface MapNote {
  seat: SeatIndex;
  dr: number;
  dc: number;
}
export interface MapPuzzle {
  kind: "map";
  operator: SeatIndex;
  size: number;
  mark: [number, number];
  landmarks: { r: number; c: number; icon: string; name: string }[];
  viewer: SeatIndex;
  notes: MapNote[];
  answer: [number, number];
  opened: [number, number][];
}
export interface CodePuzzle {
  kind: "code";
  operator: SeatIndex;
  code: number[];
  clues: { seat: SeatIndex; text: string }[];
}
export interface ClockNote {
  seat: SeatIndex;
  shiftMin: number;
}
export interface ClockPuzzle {
  kind: "clock";
  operator: SeatIndex;
  shown: { h: number; m: number };
  viewer: SeatIndex;
  notes: ClockNote[];
  answer: { h: number; m: number };
}
export interface DoorPuzzle {
  kind: "door";
  operator: SeatIndex;
  /** shape indices, in the order the door asks for them */
  order: number[];
}
export type Puzzle = SymbolsPuzzle | WiresPuzzle | MapPuzzle | CodePuzzle | ClockPuzzle | DoorPuzzle;

export interface Fragment {
  shape: number;
  digit: number;
  seat: SeatIndex;
  /** the stage whose solve reveals it */
  fromStage: number;
}

export type LogKind = "start" | "solve" | "wrong" | "hint" | "fragment" | "escape" | "timeUp";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat?: SeatIndex;
  stage?: number;
  at: number;
  penaltyMs?: number;
  value?: string;
}

export type Phase = "playing" | "gameOver";
export interface EscapeState {
  playerCount: number;
  options: EscapeOptions;
  theme: ThemeId;
  phase: Phase;
  outcome: "escaped" | "timeUp" | null;
  /** host clock, ms */
  startedAt: number;
  timeLimitMs: number;
  penaltyMs: number;
  stage: number;
  puzzles: Puzzle[];
  fragments: Fragment[];
  hintsLeft: number;
  hintsUsed: number[];
  wrong: number[];
  /** ms since start when each stage was solved */
  solvedAt: number[];
  finishedAt: number | null;
  step: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "answer"; seat: SeatIndex; stage: number; value: string; at: number }
  | { type: "hint"; seat: SeatIndex; stage: number; at: number }
  | { type: "timeUp"; at: number };

const LOG_KEEP = 80;

// ───────────────────────── helpers ─────────────────────────

type Rng = () => number;
const pick = <T,>(rng: Rng, arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];
const randInt = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));

export const ORD = ["첫째", "둘째", "셋째", "넷째", "다섯째", "여섯째"];
const josaIGa = (n: number) => ([2, 4, 5, 9].includes(n % 10) ? "가" : "이");
/** "15이에요" / "12예요" — by how the last digit is read */
const ieyo = (n: number) => ([2, 4, 5, 9].includes(n % 10) ? "예요" : "이에요");

/** split `items` into `n` near-even contiguous chunks */
function chunk<T>(items: T[], n: number): T[][] {
  const out: T[][] = Array.from({ length: n }, () => []);
  items.forEach((it, i) => out[Math.min(n - 1, Math.floor((i * n) / items.length))].push(it));
  return out;
}

export function deadline(s: Pick<EscapeState, "startedAt" | "timeLimitMs" | "penaltyMs">): number {
  return s.startedAt + s.timeLimitMs - s.penaltyMs;
}
export function remainingMs(s: EscapeState, hostNow: number): number {
  if (s.phase === "gameOver") return Math.max(0, s.timeLimitMs - s.penaltyMs - (s.finishedAt ?? 0));
  return deadline(s) - hostNow;
}

export function isStateSyncStale(current: EscapeState | null, synced: EscapeState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: EscapeState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

// ───────────────────────── wires ─────────────────────────

export function condHolds(cond: WireCond, wires: readonly WireColor[]): boolean {
  const n = wires.filter((w) => w === cond.c).length;
  switch (cond.t) {
    case "none":
      return n === 0;
    case "atLeast2":
      return n >= 2;
    case "exactly1":
      return n === 1;
    case "top":
      return wires[0] === cond.c;
    case "bottom":
      return wires[wires.length - 1] === cond.c;
  }
}
function targetIndex(t: WireTarget, wires: readonly WireColor[]): number {
  if (t.t === "nth") return t.n - 1;
  if (t.t === "bottom") return wires.length - 1;
  if (t.t === "firstOf") return wires.indexOf(t.c);
  return wires.lastIndexOf(t.c);
}
/** which wire a page says to cut, and which rule decided it (-1 = fallback) */
export function solveWirePage(page: WirePage, wires: readonly WireColor[]): { index: number; rule: number } {
  for (let i = 0; i < page.rules.length; i++) {
    const r = page.rules[i];
    if (condHolds(r.cond, wires)) {
      const idx = targetIndex(r.target, wires);
      if (idx >= 0 && idx < wires.length) return { index: idx, rule: i };
    }
  }
  return { index: page.fallback - 1, rule: -1 };
}
export function wireCondText(c: WireCond): string {
  const a = WIRE_INFO[c.c].adj;
  const nm = WIRE_INFO[c.c].name;
  switch (c.t) {
    case "none":
      return `${a} 선이 하나도 없으면`;
    case "atLeast2":
      return `${a} 선이 2가닥 이상이면`;
    case "exactly1":
      return `${a} 선이 딱 1가닥이면`;
    case "top":
      return `맨 위 선이 ${nm}이면`;
    case "bottom":
      return `맨 아래 선이 ${nm}이면`;
  }
}
export function wireTargetText(t: WireTarget): string {
  if (t.t === "nth") return `위에서 ${t.n}번째 선`;
  if (t.t === "bottom") return "맨 아래 선";
  return `${t.t === "firstOf" ? "가장 위쪽" : "가장 아래쪽"} ${WIRE_INFO[t.c].adj} 선`;
}
export function wireRuleText(r: WireRule): string {
  return `${wireCondText(r.cond)} → ${wireTargetText(r.target)}을 자르세요`;
}
export function wireFallbackText(p: WirePage): string {
  return `위 규칙이 모두 아니면 → 위에서 ${p.fallback}번째 선을 자르세요`;
}

function makeWirePage(rng: Rng, count: number, nRules: number): WirePage {
  const rules: WireRule[] = [];
  const seen = new Set<string>();
  while (rules.length < nRules) {
    const t = pick(rng, ["none", "atLeast2", "exactly1", "top", "bottom"] as const);
    const c = pick(rng, WIRE_COLORS);
    const key = `${t}:${c}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cond: WireCond = { t, c };
    let target: WireTarget;
    if (t !== "none" && rng() < 0.5) target = { t: t === "bottom" || (t === "atLeast2" && rng() < 0.5) ? "lastOf" : "firstOf", c };
    else if (rng() < 0.25) target = { t: "bottom" };
    else target = { t: "nth", n: randInt(rng, 1, count) };
    rules.push({ cond, target });
  }
  return { count, rules, fallback: randInt(rng, 1, count) };
}

// ───────────────────────── code clues ─────────────────────────

type CodeClue = { text: string; test: (d: number[]) => boolean };

function codeCluePool(rng: Rng, code: number[]): CodeClue[] {
  const L = code.length;
  const pos = (i: number) => `${ORD[i]} 자리`;
  const pool: CodeClue[] = [];
  for (let i = 0; i < L; i++) {
    const even = code[i] % 2 === 0;
    pool.push({ text: `${pos(i)} 숫자는 ${even ? "짝수" : "홀수"}예요.`, test: (d) => d[i] % 2 === (even ? 0 : 1) });
    if (code[i] > 0) {
      const v = randInt(rng, Math.max(0, code[i] - 4), code[i] - 1);
      pool.push({ text: `${pos(i)} 숫자는 ${v}보다 커요.`, test: (d) => d[i] > v });
    }
    if (code[i] < 9) {
      const v = randInt(rng, code[i] + 1, Math.min(9, code[i] + 4));
      pool.push({ text: `${pos(i)} 숫자는 ${v}보다 작아요.`, test: (d) => d[i] < v });
    }
    for (let j = 0; j < L; j++) {
      if (i === j) continue;
      const diff = code[i] - code[j];
      if (diff > 0) pool.push({ text: `${pos(i)} 숫자는 ${pos(j)} 숫자보다 ${diff} 커요.`, test: (d) => d[i] - d[j] === diff });
      else if (diff === 0 && i < j) pool.push({ text: `${pos(i)}와 ${pos(j)} 숫자는 같아요.`, test: (d) => d[i] === d[j] });
      if (i < j) {
        const s = code[i] + code[j];
        pool.push({ text: `${pos(i)}와 ${pos(j)} 숫자를 더하면 ${s}${ieyo(s)}.`, test: (d) => d[i] + d[j] === s });
      }
    }
  }
  const sum = code.reduce((a, b) => a + b, 0);
  pool.push({ text: `모든 숫자를 더하면 ${sum}${ieyo(sum)}.`, test: (d) => d.reduce((a, b) => a + b, 0) === sum });
  for (let v = 0; v <= 9; v++) {
    if (code.includes(v)) pool.push({ text: `숫자 ${v}${josaIGa(v)} 어딘가에 들어 있어요.`, test: (d) => d.includes(v) });
    else if (rng() < 0.4) pool.push({ text: `숫자 ${v}${v === 0 ? "은" : josaIGa(v) === "가" ? "는" : "은"} 어디에도 없어요.`, test: (d) => !d.includes(v) });
  }
  if (new Set(code).size === L) pool.push({ text: "같은 숫자는 두 번 나오지 않아요.", test: (d) => new Set(d).size === L });
  const max = Math.max(...code);
  if (code.filter((x) => x === max).length === 1) {
    const i = code.indexOf(max);
    pool.push({ text: `가장 큰 숫자는 ${pos(i)}에 있어요.`, test: (d) => d.filter((x) => x > d[i]).length === 0 && d.filter((x) => x === d[i]).length === 1 });
  }
  return shuffle(pool, rng);
}

function allCodes(L: number): number[][] {
  const out: number[][] = [];
  const total = 10 ** L;
  for (let n = 0; n < total; n++) {
    const d: number[] = [];
    let x = n;
    for (let i = 0; i < L; i++) {
      d.unshift(x % 10);
      x = Math.floor(x / 10);
    }
    out.push(d);
  }
  return out;
}

/** Greedy clue picking until the code is the only candidate left. `remaining` is for tests (always 1). */
export function makeCodeClueSet(rng: Rng, code: number[], minClues: number): { texts: string[]; remaining: number } {
  const pool = codeCluePool(rng, code);
  let cands = allCodes(code.length);
  const chosen: CodeClue[] = [];
  const used = new Set<CodeClue>();
  while (cands.length > 1 && chosen.length < 9) {
    const scored = pool
      .filter((c) => !used.has(c))
      .map((c) => ({ c, left: cands.filter(c.test).length }))
      .filter((x) => x.left < cands.length);
    if (scored.length === 0) break;
    // no single clue may do all the work: prefer clues that keep a few options open
    scored.sort((a, b) => a.left - b.left);
    const goodOnes = scored.filter((x) => x.left > 1 || chosen.length >= minClues - 1);
    const shortlist = (goodOnes.length ? goodOnes : scored).slice(0, 4);
    const best = shortlist[Math.floor(rng() * shortlist.length)];
    used.add(best.c);
    chosen.push(best.c);
    cands = cands.filter(best.c.test);
  }
  while (cands.length > 1) {
    const i = code.findIndex((_, k) => new Set(cands.map((d) => d[k])).size > 1);
    const v = code[i];
    const clue: CodeClue = { text: `${ORD[i]} 자리 숫자는 ${v}${ieyo(v)}.`, test: (d) => d[i] === v };
    chosen.push(clue);
    cands = cands.filter(clue.test);
  }
  // pad with harmless true clues so every seat gets at least one
  for (const c of pool) {
    if (chosen.length >= minClues) break;
    if (!used.has(c) && !chosen.includes(c)) chosen.push(c);
  }
  return { texts: chosen.map((c) => c.text), remaining: allCodes(code.length).filter((d) => chosen.every((c) => c.test(d))).length };
}

// ───────────────────────── clock ─────────────────────────

export function addMinutes(t: { h: number; m: number }, delta: number): { h: number; m: number } {
  const total = ((((t.h % 12) * 60 + t.m + delta) % 720) + 720) % 720;
  const h = Math.floor(total / 60);
  return { h: h === 0 ? 12 : h, m: total % 60 };
}
export function clockNoteText(n: ClockNote): string {
  const abs = Math.abs(n.shiftMin);
  const amount = abs % 60 === 0 ? `${abs / 60}시간` : abs > 60 ? `${Math.floor(abs / 60)}시간 ${abs % 60}분` : `${abs}분`;
  return n.shiftMin > 0 ? `이 시계는 ${amount} 느려요. (진짜 시각 = 시계 + ${amount})` : `이 시계는 ${amount} 빨라요. (진짜 시각 = 시계 − ${amount})`;
}
export function mapNoteText(n: MapNote): string {
  const parts: string[] = [];
  if (n.dr) parts.push(`${n.dr > 0 ? "아래로" : "위로"} ${Math.abs(n.dr)}칸`);
  if (n.dc) parts.push(`${n.dc > 0 ? "오른쪽으로" : "왼쪽으로"} ${Math.abs(n.dc)}칸`);
  return `진짜 보물은 X 표시에서 ${parts.join(", ")} 옮긴 서랍에 있어요.`;
}
export const fmtTime = (t: { h: number; m: number }) => `${t.h}시 ${String(t.m).padStart(2, "0")}분`;

// ───────────────────────── setup ─────────────────────────

/** operators rotate over the human seats (all seats in an all-bot game) */
function operatorOrder(playerCount: number, botSeats: readonly SeatIndex[], rng: Rng): SeatIndex[] {
  const all = Array.from({ length: playerCount }, (_, i) => i);
  const humans = all.filter((s) => !botSeats.includes(s));
  const base = humans.length ? humans : all;
  const start = Math.floor(rng() * base.length);
  return Array.from({ length: PUZZLE_KINDS.length }, (_, i) => base[(start + i) % base.length]);
}

function holdersOf(playerCount: number, operator: SeatIndex, rng: Rng): SeatIndex[] {
  return shuffle(
    Array.from({ length: playerCount }, (_, i) => i).filter((s) => s !== operator),
    rng,
  );
}

function makePuzzle(kind: PuzzleKind, operator: SeatIndex, playerCount: number, spec: DifficultySpec, theme: Theme, rng: Rng): Puzzle {
  const holders = holdersOf(playerCount, operator, rng);
  switch (kind) {
    case "symbols": {
      const pairs = shuffle([...SYMBOL_PAIRS], rng).slice(0, spec.symbols);
      const seq = pairs.map((p) => (rng() < 0.5 ? p[0] : p[1]));
      const twins = pairs.map((p) => (p[0] === seq[pairs.indexOf(p)] ? p[1] : p[0]));
      const extra = shuffle(
        SYMBOL_PAIRS.filter((p) => !pairs.includes(p)).flat(),
        rng,
      ).slice(0, Math.max(0, 9 - seq.length - twins.length));
      // the answer always fits; twins/extras fill the rest of the 3×3 pad
      const keypad = shuffle([...seq, ...[...twins, ...extra].slice(0, 9 - seq.length)], rng);
      const groups = chunk(
        seq.map((_, i) => i),
        Math.min(holders.length, seq.length),
      );
      return { kind, operator, seq, keypad, parts: groups.map((positions, i) => ({ seat: holders[i], positions })) };
    }
    case "wires": {
      for (let attempt = 0; ; attempt++) {
        const pages = spec.wirePages.map((count) => makeWirePage(rng, count, spec.wireRules));
        const page = pick(rng, pages);
        const wires = Array.from({ length: page.count }, () => pick(rng, WIRE_COLORS));
        const sol = solveWirePage(page, wires);
        if (sol.rule === -1 && attempt < 30 && rng() < 0.85) continue;
        const idx = pages.map((_, i) => i);
        const groups = chunk(idx, Math.min(holders.length, pages.length));
        return { kind, operator, wires, pages, pageHolders: groups.map((g, i) => ({ seat: holders[i], pages: g })), answer: sol.index, ruleIndex: sol.rule, cut: [] };
      }
    }
    case "map": {
      const g = spec.grid;
      const notes: MapNote[] = [];
      if (spec.twists && holders.length >= 2) notes.push({ seat: holders[1], dr: 0, dc: rng() < 0.5 ? 1 : -1 });
      if (spec.twists && holders.length >= 3) notes.push({ seat: holders[2], dr: rng() < 0.5 ? 1 : -1, dc: 0 });
      const dr = notes.reduce((a, n) => a + n.dr, 0);
      const dc = notes.reduce((a, n) => a + n.dc, 0);
      const inside = (r: number, c: number) => r >= 0 && c >= 0 && r < g && c < g;
      let mark: [number, number];
      do mark = [randInt(rng, 0, g - 1), randInt(rng, 0, g - 1)];
      while (!inside(mark[0] + dr, mark[1] + dc));
      const answer: [number, number] = [mark[0] + dr, mark[1] + dc];
      const free = shuffle(
        Array.from({ length: g * g }, (_, i) => [Math.floor(i / g), i % g] as [number, number]).filter(([r, c]) => !(r === mark[0] && c === mark[1]) && !(r === answer[0] && c === answer[1])),
        rng,
      );
      const marks = shuffle([...theme.landmarks], rng).slice(0, g === 4 ? 3 : 4);
      const landmarks = marks.map(([icon, name], i) => ({ r: free[i][0], c: free[i][1], icon, name }));
      return { kind, operator, size: g, mark, landmarks, viewer: holders[0], notes, answer, opened: [] };
    }
    case "code": {
      const code = Array.from({ length: spec.codeLen }, () => randInt(rng, 0, 9));
      const { texts } = makeCodeClueSet(rng, code, playerCount);
      // deal starting with the holders so the operator gets the fewest
      const order = [...holders, operator];
      return { kind, operator, code, clues: shuffle(texts, rng).map((text, i) => ({ seat: order[i % order.length], text })) };
    }
    case "clock": {
      const shown = { h: randInt(rng, 1, 12), m: randInt(rng, 0, 11) * 5 };
      const notes: ClockNote[] = [];
      const shifts = [10, 15, 20, 25, 30, 40, 45, 60, 90];
      if (spec.twists) for (let i = 1; i < holders.length; i++) notes.push({ seat: holders[i], shiftMin: pick(rng, shifts) * (rng() < 0.5 ? 1 : -1) });
      const answer = addMinutes(shown, notes.reduce((a, n) => a + n.shiftMin, 0));
      return { kind, operator, shown, viewer: holders[0], notes, answer };
    }
    case "door":
      return { kind, operator, order: shuffle([0, 1, 2, 3, 4], rng) };
  }
}

export function startGame(playerCount: number, seed: number, opts?: Partial<EscapeOptions> | null, botSeats: readonly SeatIndex[] = [], startedAt = 0): EscapeState {
  const options = normalizeOptions(opts);
  const rng = seededRng(seed ^ 0x3e5c47);
  const theme: ThemeId = options.theme === "random" ? pick(rng, THEME_IDS) : options.theme;
  const spec = DIFFICULTY[options.difficulty];
  // the first five devices come in a seeded order; the door is always last
  const kinds = [...shuffle(PUZZLE_KINDS.slice(0, 5), rng), "door" as const];
  const ops = operatorOrder(playerCount, botSeats, rng);
  const puzzles = kinds.map((k, i) => makePuzzle(k, ops[i], playerCount, spec, THEMES[theme], rng));
  const door = puzzles[5] as DoorPuzzle;
  // fragments go round the table, skipping the door's operator when someone else can hold one
  const others = Array.from({ length: playerCount }, (_, i) => i).filter((s) => s !== door.operator);
  const fragSeats = shuffle([...others, ...others, ...others], rng);
  const fragments: Fragment[] = [0, 1, 2, 3, 4].map((stage) => ({ shape: door.order[stage], digit: randInt(rng, 0, 9), seat: fragSeats[stage] ?? door.operator, fromStage: stage }));
  const s: EscapeState = {
    playerCount,
    options,
    theme,
    phase: "playing",
    outcome: null,
    startedAt,
    timeLimitMs: spec.timeMs,
    penaltyMs: 0,
    stage: 0,
    puzzles,
    fragments: shuffle(fragments, rng).map((f, i) => ({ ...f, fromStage: i })),
    hintsLeft: spec.hints,
    hintsUsed: puzzles.map(() => 0),
    wrong: puzzles.map(() => 0),
    solvedAt: [],
    finishedAt: null,
    step: 1,
    seq: 0,
    log: [],
    statTally: {},
  };
  log(s, { kind: "start", at: startedAt });
  return s;
}

// ───────────────────────── answers & hints ─────────────────────────

/** The answer string the engine accepts for a stage. */
export function answerOf(s: EscapeState, stage: number): string {
  const p = s.puzzles[stage];
  switch (p.kind) {
    case "symbols":
      return p.seq.join(",");
    case "wires":
      return String(p.answer);
    case "map":
      return `${p.answer[0]},${p.answer[1]}`;
    case "code":
      return p.code.join("");
    case "clock":
      return `${p.answer.h}:${p.answer.m}`;
    case "door":
      return doorCode(s).join("");
  }
}
export function doorCode(s: EscapeState): number[] {
  const door = s.puzzles[5] as DoorPuzzle;
  return door.order.map((shape) => s.fragments.find((f) => f.shape === shape)!.digit);
}
export const fragmentsRevealed = (s: EscapeState) => s.fragments.filter((f) => s.solvedAt.length > f.fromStage);

export function maxHints(p: Puzzle): number {
  switch (p.kind) {
    case "symbols":
      return p.seq.length - 1;
    case "code":
      return p.code.length - 1;
    case "door":
      return 4;
    default:
      return 2;
  }
}
/** hint lines revealed so far for a stage (public to everyone) */
export function hintTexts(s: EscapeState, stage: number): string[] {
  const p = s.puzzles[stage];
  const n = s.hintsUsed[stage] ?? 0;
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    switch (p.kind) {
      case "symbols":
        out.push(`${k + 1}번째 상징은 ${p.seq[k]}`);
        break;
      case "wires":
        out.push(k === 0 ? (p.ruleIndex >= 0 ? `${p.wires.length}가닥 설명서의 ${p.ruleIndex + 1}번 규칙이 적용돼요` : `${p.wires.length}가닥 설명서의 어떤 규칙도 맞지 않아 마지막 줄이 적용돼요`) : `정답은 위에서 ${p.answer + 1}번째 선`);
        break;
      case "map":
        out.push(k === 0 ? `정답 서랍은 위에서 ${p.answer[0] + 1}번째 줄` : `정답 서랍은 왼쪽에서 ${p.answer[1] + 1}번째 칸`);
        break;
      case "code":
        out.push(`${ORD[k]} 자리 숫자는 ${p.code[k]}`);
        break;
      case "clock":
        out.push(k === 0 ? `정답 시각은 ${p.answer.h}시대` : `정답 분은 ${String(p.answer.m).padStart(2, "0")}분`);
        break;
      case "door":
        out.push(`문의 ${ORD[k]} 숫자는 ${doorCode(s)[k]}`);
        break;
    }
  }
  return out;
}

function clone(s: EscapeState): EscapeState {
  return {
    ...s,
    options: { ...s.options },
    puzzles: s.puzzles.map((p) => (p.kind === "wires" ? { ...p, cut: [...p.cut] } : p.kind === "map" ? { ...p, opened: [...p.opened] } : p)),
    hintsUsed: [...s.hintsUsed],
    wrong: [...s.wrong],
    solvedAt: [...s.solvedAt],
    log: [...s.log],
  };
}

function finish(s: EscapeState, outcome: "escaped" | "timeUp", at: number) {
  s.phase = "gameOver";
  s.outcome = outcome;
  s.finishedAt = Math.max(0, at - s.startedAt);
  log(s, { kind: outcome === "escaped" ? "escape" : "timeUp", at });
}

export function applyAction(state: EscapeState, a: EngineAction): EscapeState {
  if (state.phase === "gameOver") return state;
  if (a.type === "timeUp") {
    if (a.at < deadline(state)) return state;
    const s = clone(state);
    s.step++;
    finish(s, "timeUp", deadline(state));
    return s;
  }
  if (a.stage !== state.stage) return state;
  if (a.at >= deadline(state)) return state;
  const spec = DIFFICULTY[state.options.difficulty];
  const p = state.puzzles[state.stage];

  if (a.type === "hint") {
    if (state.hintsLeft <= 0 || state.hintsUsed[state.stage] >= maxHints(p)) return state;
    const s = clone(state);
    s.step++;
    s.hintsLeft--;
    s.hintsUsed[s.stage]++;
    s.penaltyMs += spec.penaltyMs;
    s.statTally = tallyAdd(s.statTally, a.seat, "hints");
    log(s, { kind: "hint", seat: a.seat, stage: s.stage, at: a.at, penaltyMs: spec.penaltyMs });
    if (deadline(s) <= a.at) finish(s, "timeUp", a.at);
    return s;
  }

  if (a.seat !== p.operator) return state;
  const value = String(a.value ?? "").trim();
  if (!value) return state;
  const s = clone(state);
  s.step++;
  const correct = value === answerOf(state, state.stage);
  if (!correct) {
    s.wrong[s.stage]++;
    s.penaltyMs += spec.penaltyMs;
    const q = s.puzzles[s.stage];
    if (q.kind === "wires") {
      const i = Number(value);
      if (Number.isInteger(i) && !q.cut.includes(i)) q.cut.push(i);
    } else if (q.kind === "map") {
      const [r, c] = value.split(",").map(Number);
      if (Number.isInteger(r) && Number.isInteger(c) && !q.opened.some(([x, y]) => x === r && y === c)) q.opened.push([r, c]);
    }
    s.statTally = tallyAdd(s.statTally, a.seat, "wrongs");
    log(s, { kind: "wrong", seat: a.seat, stage: s.stage, at: a.at, penaltyMs: spec.penaltyMs, value });
    if (deadline(s) <= a.at) finish(s, "timeUp", a.at);
    return s;
  }
  const q = s.puzzles[s.stage];
  if (q.kind === "wires") q.cut.push(q.answer);
  s.solvedAt.push(Math.max(0, a.at - s.startedAt));
  s.statTally = tallyAdd(s.statTally, a.seat, "solves");
  if (s.wrong[s.stage] === 0) s.statTally = tallyAdd(s.statTally, a.seat, "cleanSolves");
  log(s, { kind: "solve", seat: a.seat, stage: s.stage, at: a.at });
  const frag = s.fragments.find((f) => f.fromStage === s.stage);
  if (frag) log(s, { kind: "fragment", seat: frag.seat, stage: s.stage, at: a.at });
  if (s.stage === s.puzzles.length - 1) {
    finish(s, "escaped", a.at);
  } else {
    s.stage++;
  }
  return s;
}

// ───────────────────────── results ─────────────────────────

export function stars(s: EscapeState): number {
  if (s.outcome !== "escaped") return 0;
  const left = s.timeLimitMs - s.penaltyMs - (s.finishedAt ?? 0);
  const frac = left / s.timeLimitMs;
  return frac >= 0.4 ? 3 : frac >= 0.15 ? 2 : 1;
}

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
}
/** Co-op: everyone shares rank 1 on an escape, rank 2 on a time-up. */
export function computeRankings(s: EscapeState): RankedSeat[] {
  return Array.from({ length: s.playerCount }, (_, seat) => ({ seat, rank: s.outcome === "escaped" ? 1 : 2 }));
}

/** What each seat holds for a stage — the "who has what" strip. */
export function holdingsOf(s: EscapeState, stage: number, seat: SeatIndex): string[] {
  const p = s.puzzles[stage];
  const out: string[] = [];
  if (p.operator === seat) out.push("🔧 조작");
  switch (p.kind) {
    case "symbols": {
      const part = p.parts.find((x) => x.seat === seat);
      if (part) out.push(`🖼️ ${part.positions.map((i) => i + 1).join("·")}번째 상징`);
      break;
    }
    case "wires": {
      const h = p.pageHolders.find((x) => x.seat === seat);
      if (h) out.push(`📘 ${h.pages.map((i) => p.pages[i].count).join("·")}가닥 설명서`);
      break;
    }
    case "map":
      if (p.viewer === seat) out.push("🗺️ 보물 지도");
      if (p.notes.some((n) => n.seat === seat)) out.push("📜 쪽지");
      break;
    case "code": {
      const n = p.clues.filter((c) => c.seat === seat).length;
      if (n) out.push(`🔢 단서 ${n}장`);
      break;
    }
    case "clock":
      if (p.viewer === seat) out.push("🕰️ 시계");
      if (p.notes.some((n) => n.seat === seat)) out.push("📜 쪽지");
      break;
    case "door": {
      const n = fragmentsRevealed(s).filter((f) => f.seat === seat).length;
      if (n) out.push(`🗝️ 조각 ${n}개`);
      break;
    }
  }
  return out;
}
