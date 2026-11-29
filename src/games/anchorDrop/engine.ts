import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { QUESTIONS, TIER_INFO, type Question } from "./data";

/**
 * 닻 내리기 (Anchor Drop) — pure rules (rulebook: boardGameRule/닻내리기/닻내리기.md).
 *
 * 3–8 players. Every round asks one number question nobody knows exactly.
 * In an ⚓ anchor round one player — the anchor, rotating — secretly sees the
 * answer and a secret mission card (🙂 honest / ⬆️ push up / ⬇️ push down), then
 * drops one number (the "anchor") plus a canned one-liner for everyone else to
 * see. The others estimate at the same time: a number, a confidence width
 * (🎯 ±10% / 📐 ±25% / 🛡️ ±50%) and a guess at the anchor's mission. A 🎡 roulette
 * round has no anchor player — the number is spun at random, and still pulls.
 *
 * Round types: 🎡 roulette (start of each lap), ⚓ normal, ⏱️ flash (12 s to
 * estimate), 🐑 herd (after the first estimates the crowd median is shown and
 * everyone may revise), ✨ double (the last round, all points ×2).
 *
 * Estimators score their width's points on a hit, +2 for the closest estimate
 * and +2 for guessing the mission. The anchor scores by the share of estimators
 * it got where its mission wanted them (honest → they hit, up/down → they ended
 * past the question's 🎯 band on that side — ±10% scaled by its difficulty tier).
 */

export type Seat = number;

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;

export type Laps = 1 | 2;
export const ESTIMATE_SECONDS = [25, 35, 45] as const;
export type EstimateSeconds = (typeof ESTIMATE_SECONDS)[number];
export interface GameOptions {
  laps: Laps;
  estimateSeconds: EstimateSeconds;
}
export const DEFAULT_OPTIONS: GameOptions = { laps: 2, estimateSeconds: 35 };
export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  return {
    laps: o?.laps === 1 ? 1 : 2,
    estimateSeconds: ESTIMATE_SECONDS.includes(o?.estimateSeconds as EstimateSeconds) ? (o!.estimateSeconds as EstimateSeconds) : DEFAULT_OPTIONS.estimateSeconds,
  };
}

export const ANCHOR_MS = 25_000;
export const SPIN_MS = 4_500;
export const FLASH_MS = 12_000;
export const HERD_MS = 15_000;
export const REVEAL_MS = 16_000;

export type Mission = "honest" | "up" | "down";
export const MISSIONS: Mission[] = ["honest", "up", "down"];
export const MISSION_INFO: Record<Mission, { icon: string; label: string; goal: string }> = {
  honest: { icon: "🙂", label: "정직", goal: "모두가 정답을 맞히게 하세요 — 믿게 만드는 게 관건!" },
  up: { icon: "⬆️", label: "끌어올리기", goal: "모두의 추정이 정답의 🎯 범위보다 높아지게 하세요" },
  down: { icon: "⬇️", label: "끌어내리기", goal: "모두의 추정이 정답의 🎯 범위보다 낮아지게 하세요" },
};

export type RoundKind = "roulette" | "normal" | "flash" | "herd" | "double";
export const KIND_INFO: Record<RoundKind, { icon: string; label: string; rule: string }> = {
  roulette: { icon: "🎡", label: "룰렛", rule: "닻은 무작위 숫자예요. 정답과 아무 상관 없어요 — 그래도 끌려갈까요?" },
  normal: { icon: "⚓", label: "앵커", rule: "앵커만 정답과 비밀 미션을 알아요" },
  flash: { icon: "⏱️", label: "번개", rule: `추정 시간이 ${FLASH_MS / 1000}초뿐! 직감이 닻을 따라가요` },
  herd: { icon: "🐑", label: "동조", rule: "1차 추정 뒤 모두의 중앙값을 보고 한 번 고칠 수 있어요" },
  double: { icon: "✨", label: "마지막 두 배", rule: "이번 라운드의 모든 점수 ×2" },
};

export type Width = 0 | 1 | 2;
/** 🎯 좁게 / 📐 보통 / 🛡️ 넓게 — `rel` for relative questions, `k` × tol for absolute ones. */
export const WIDTHS: { icon: string; label: string; rel: number; k: number; pts: number }[] = [
  { icon: "🎯", label: "좁게", rel: 0.1, k: 1, pts: 6 },
  { icon: "📐", label: "보통", rel: 0.25, k: 2.5, pts: 3 },
  { icon: "🛡️", label: "넓게", rel: 0.5, k: 5, pts: 1 },
];
export const CLOSEST_PTS = 2;
export const GUESS_PTS = 2;
/** Anchor score by the share of answering estimators it got (highest matching row wins). */
export const ANCHOR_TIERS: { share: number; pts: number }[] = [
  { share: 1, pts: 9 },
  { share: 0.75, pts: 7 },
  { share: 0.5, pts: 5 },
  { share: 0.25, pts: 3 },
  { share: 0.0001, pts: 1 },
];
export function anchorPts(share: number): number {
  return ANCHOR_TIERS.find((t) => share >= t.share - 1e-9)?.pts ?? 0;
}

export interface Estimate {
  value: number;
  width: Width;
  /** Mission guess — null in 🎡 roulette rounds. */
  guess: Mission | null;
}
export interface AnchorMove {
  value: number;
  /** Index into PHRASES; -1 = none (roulette / timeout). */
  phrase: number;
}

export type Phase = "anchor" | "spin" | "estimate" | "herd" | "reveal" | "ended";

export interface SeatResult {
  est: number | null;
  width: Width | null;
  guess: Mission | null;
  /** 🐑 rounds: the first estimate (null if none or not a herd round). */
  first: number | null;
  hit: boolean;
  closest: boolean;
  guessOk: boolean;
  /** Ended where the anchor's mission wanted (honest: hit; up/down: past the 🎯 band on that side). */
  success: boolean;
  /** How far toward the anchor this estimate moved (0 = at the truth, 1 = on the anchor); null if not measurable. */
  pull: number | null;
  delta: number;
}

export interface RoundRecord {
  round: number;
  q: number;
  kind: RoundKind;
  anchorSeat: Seat | null;
  mission: Mission | null;
  anchor: number;
  phrase: number;
  truth: number;
  rows: SeatResult[];
  anchorDelta: number;
  successes: number;
  answered: number;
  herdMedian: number | null;
  crowdMedian: number | null;
  /** Normalised error (see errNorm) of the crowd median vs the mean individual error. */
  crowdErr: number | null;
  meanErr: number | null;
  /** Whether the anchor timed out (auto anchor). */
  autoAnchor: boolean;
}

export interface GameState {
  seed: number;
  /** Seat this copy was filtered for (anchorView), -1 = the full state. */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  questions: number[];
  kinds: RoundKind[];
  anchors: (Seat | null)[];
  missions: (Mission | null)[];
  roulette: (number | null)[];
  round: number;
  phase: Phase;
  stage: number;
  anchor: AnchorMove | null;
  autoAnchor: boolean;
  first: (Estimate | null)[];
  herdMedian: number | null;
  estimates: (Estimate | null)[];
  submitted: boolean[];
  ready: boolean[];
  idleStreak: number[];
  scores: number[];
  history: RoundRecord[];
  tally?: StatTally;
  outcome: { winners: Seat[] } | null;
}

export type EngineAction =
  | { type: "ANCHOR"; seat: Seat; stage: number; move: AnchorMove }
  | { type: "ESTIMATE"; seat: Seat; stage: number; est: Estimate }
  | { type: "KEEP"; seat: Seat; stage: number }
  | { type: "READY"; seat: Seat; stage: number }
  | { type: "TIMEOUT"; stage: number };

/* ── number helpers ───────────────────────────────────────────────── */

export const questionAt = (s: Pick<GameState, "questions" | "round">, round = s.round): Question | null => {
  const qi = s.questions[round];
  return qi === undefined || qi < 0 ? null : (QUESTIONS[qi] ?? null);
};
export const kindAt = (s: Pick<GameState, "kinds" | "round">, round = s.round): RoundKind => s.kinds[round] ?? "normal";
export const anchorSeatAt = (s: Pick<GameState, "anchors" | "round">, round = s.round): Seat | null => s.anchors[round] ?? null;
export const totalRounds = (s: Pick<GameState, "kinds">) => s.kinds.length;

/** Position on the question's own axis: ln(v) for relative questions, v / tol for absolute ones. */
export function toX(q: Question, v: number): number {
  return q.scale === "log" ? Math.log(Math.max(v, 1e-9)) : v / (q.tol ?? 1);
}
export function fromX(q: Question, x: number): number {
  return q.scale === "log" ? Math.exp(x) : x * (q.tol ?? 1);
}

export function roundTo(v: number, dec: number): number {
  const f = 10 ** dec;
  return Math.round(v * f) / f;
}

/** Clamp into the question's range and its decimals; null if not a number. */
export function clampValue(q: Question, v: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const r = roundTo(Math.min(q.max, Math.max(q.min, v)), q.dec);
  return q.scale === "log" && r <= 0 ? q.min : r;
}

/** Relative half-width of width `w` on this question (🟢 ×0.5 / 🟡 ×1 / 🔴 ×1.5). */
export function bandRel(q: Question, w: Width): number {
  return WIDTHS[w].rel * TIER_INFO[q.tier].scale;
}
/** Absolute half-width (in the question's unit) of width `w` on a "lin" question. */
export function bandAbs(q: Question, w: Width): number {
  return WIDTHS[w].k * TIER_INFO[q.tier].scale * (q.tol ?? 1);
}

/** The truth range a bet covers: hit ⇔ |est − truth| ≤ rel·truth (relative) or k·tol (absolute), both scaled by the tier. */
export function isHit(q: Question, est: number, truth: number, w: Width): boolean {
  if (q.scale === "log") return Math.abs(est - truth) <= bandRel(q, w) * truth + 1e-9;
  return Math.abs(est - truth) <= bandAbs(q, w) + 1e-9;
}

/** The answers a bet would catch, for the board's "정답이 a~b면 적중" hint. */
export function coverRange(q: Question, est: number, w: Width): [number, number] {
  if (q.scale === "log") {
    const r = bandRel(q, w);
    return [est / (1 + r), r < 1 ? est / (1 - r) : Infinity];
  }
  return [est - bandAbs(q, w), est + bandAbs(q, w)];
}

/** The 🎯 band around the truth (what counts as "on target" vs "pushed"). */
export function targetBand(q: Question, truth: number): [number, number] {
  if (q.scale === "log") return [truth * (1 - bandRel(q, 0)), truth * (1 + bandRel(q, 0))];
  return [truth - bandAbs(q, 0), truth + bandAbs(q, 0)];
}

/** Error in "how wrong is this" units: |ln(est/truth)| or |est − truth| / tol. */
export function errNorm(q: Question, est: number, truth: number): number {
  return Math.abs(toX(q, est) - toX(q, truth));
}

/** Ended on the up/down side of the truth, past the question's 🎯 band. */
export function pushedSide(q: Question, est: number, truth: number, dir: "up" | "down"): boolean {
  const [lo, hi] = targetBand(q, truth);
  return dir === "up" ? est > hi + 1e-9 : est < lo - 1e-9;
}

/** Anchor this far from the truth (x units) before a pull is measured. */
const PULL_MIN_DX = { log: Math.log(1.25), lin: 2.5 };
/** 0 = estimate on the truth, 1 = on the anchor; null when the anchor sat near the truth. */
export function pullOf(q: Question, est: number, truth: number, anchor: number): number | null {
  const dx = toX(q, anchor) - toX(q, truth);
  if (Math.abs(dx) < PULL_MIN_DX[q.scale]) return null;
  const p = (toX(q, est) - toX(q, truth)) / dx;
  return Math.max(-1, Math.min(2, p));
}

function medianX(q: Question, values: number[]): number | null {
  if (values.length === 0) return null;
  const xs = values.map((v) => toX(q, v)).sort((a, b) => a - b);
  const m = xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
  return roundTo(fromX(q, m), q.dec);
}
export const crowdMedian = medianX;

/**
 * Missions that leave the anchor room to push. Every question in data.ts allows
 * all three (the ranges leave room on both sides — checked in the tests), so the
 * guess buttons never hint at where the answer sits; this only guards odd data.
 */
export function allowedMissions(q: Question): Mission[] {
  const out: Mission[] = ["honest"];
  if (q.scale === "log") {
    if (q.max / q.answer >= 1.2) out.push("up");
    if (q.answer / q.min >= 1.2) out.push("down");
  } else {
    const t = q.tol ?? 1;
    if ((q.max - q.answer) / t >= 1.5) out.push("up");
    if ((q.answer - q.min) / t >= 1.5) out.push("down");
  }
  return out;
}

/** What a timed-out anchor drops: the truth, or ×1.5 / ÷1.5 (±5 tol) its mission's way. */
export function autoAnchorValue(q: Question, mission: Mission): number {
  const t = q.answer;
  const v =
    mission === "honest" ? t : q.scale === "log" ? (mission === "up" ? t * 1.5 : t / 1.5) : mission === "up" ? t + 5 * (q.tol ?? 1) : t - 5 * (q.tol ?? 1);
  return clampValue(q, v) ?? t;
}

function sigRound(v: number, digits: number): number {
  if (v === 0) return 0;
  const p = 10 ** (Math.floor(Math.log10(Math.abs(v))) - digits + 1);
  return Math.round(v / p) * p;
}

/* ── setup ─────────────────────────────────────────────────────────── */

/**
 * Kinds for one lap: 🎡 first, then the anchor rounds with one ⏱️ and one 🐑 —
 * not adjacent, never the lap's first anchor round (people learn the game) nor
 * its last (the game's last round becomes ✨ double). 3 players get only one.
 */
function lapKinds(n: number, rng: () => number): RoundKind[] {
  const kinds: RoundKind[] = Array(n).fill("normal");
  const slots = Array.from({ length: Math.max(0, n - 2) }, (_, i) => i + 1);
  const pairs: [number, number][] = [];
  for (const a of slots) for (const b of slots) if (b - a > 1) pairs.push([a, b]);
  const [first, second] = shuffle<RoundKind>(["flash", "herd"], rng);
  if (pairs.length > 0) {
    const [a, b] = pairs[Math.floor(rng() * pairs.length)];
    kinds[a] = first;
    kinds[b] = second;
  } else if (slots.length > 0) {
    kinds[slots[Math.floor(rng() * slots.length)]] = first;
  }
  return ["roulette", ...kinds];
}

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount)));
  const opts = sanitizeOptions(options);
  const rng = seededRng((seed ^ 0x5a17) | 0);
  const seats = Array.from({ length: n }, (_, i) => i);

  const kinds: RoundKind[] = [];
  const anchors: (Seat | null)[] = [];
  let prevLast: Seat | null = null;
  for (let lap = 0; lap < opts.laps; lap++) {
    kinds.push(...lapKinds(n, rng));
    let order = shuffle(seats, rng);
    // the same player never anchors twice in a row across the lap boundary
    if (order[0] === prevLast) order = [...order.slice(1), order[0]];
    prevLast = order[order.length - 1];
    anchors.push(null, ...order);
  }
  kinds[kinds.length - 1] = "double";

  // questions: shuffled deck, never the same category twice in a row
  const deck = shuffle(
    QUESTIONS.map((_, i) => i),
    rng,
  );
  const questions: number[] = [];
  for (let r = 0; r < kinds.length; r++) {
    const prevCat = r > 0 ? QUESTIONS[questions[r - 1]].cat : null;
    const idx = deck.findIndex((qi) => QUESTIONS[qi].cat !== prevCat);
    const pick = idx >= 0 ? idx : 0;
    questions.push(deck[pick]);
    deck.splice(pick, 1);
  }

  const missions: (Mission | null)[] = kinds.map((k, r) => {
    if (k === "roulette") return null;
    const allowed = allowedMissions(QUESTIONS[questions[r]]);
    return allowed[Math.floor(rng() * allowed.length)];
  });

  const roulette: (number | null)[] = kinds.map((k, r) => {
    if (k !== "roulette") return null;
    const q = QUESTIONS[questions[r]];
    let v = q.answer;
    for (let tries = 0; tries < 12; tries++) {
      const u = rng();
      v = q.scale === "log" ? Math.exp(Math.log(q.min) + u * (Math.log(q.max) - Math.log(q.min))) : q.min + u * (q.max - q.min);
      v = clampValue(q, q.scale === "log" ? sigRound(v, 3) : v) ?? q.answer;
      if (!isHit(q, v, q.answer, 1)) break;
    }
    return v;
  });

  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    questions,
    kinds,
    anchors,
    missions,
    roulette,
    round: 0,
    phase: "anchor",
    stage: 0,
    anchor: null,
    autoAnchor: false,
    first: Array(n).fill(null),
    herdMedian: null,
    estimates: Array(n).fill(null),
    submitted: Array(n).fill(false),
    ready: Array(n).fill(false),
    idleStreak: Array(n).fill(0),
    scores: Array(n).fill(0),
    history: [],
    tally: {},
    outcome: null,
  };
  return beginRound(s, 0);
}

function beginRound(s: GameState, round: number): GameState {
  const n = s.seatCount;
  const base: GameState = {
    ...s,
    round,
    stage: s.stage + (round === 0 && s.history.length === 0 ? 0 : 1),
    anchor: null,
    autoAnchor: false,
    first: Array(n).fill(null),
    herdMedian: null,
    estimates: Array(n).fill(null),
    submitted: Array(n).fill(false),
    ready: Array(n).fill(false),
  };
  if (s.kinds[round] === "roulette") return { ...base, phase: "spin", anchor: { value: s.roulette[round] ?? 0, phrase: -1 } };
  return { ...base, phase: "anchor" };
}

/* ── queries ───────────────────────────────────────────────────────── */

/** Seats that estimate this round (everyone but the anchor). */
export function estimatorsOf(s: Pick<GameState, "seatCount" | "anchors" | "round">, round = s.round): Seat[] {
  const a = s.anchors[round] ?? null;
  return Array.from({ length: s.seatCount }, (_, i) => i).filter((i) => i !== a);
}

/** Seats the game is waiting on right now. */
export function pendingSeats(s: GameState): Seat[] {
  switch (s.phase) {
    case "anchor": {
      const a = anchorSeatAt(s);
      return a === null || s.anchor ? [] : [a];
    }
    case "estimate":
    case "herd":
      return estimatorsOf(s).filter((i) => !s.submitted[i]);
    case "reveal":
      return Array.from({ length: s.seatCount }, (_, i) => i).filter((i) => !s.ready[i]);
    default:
      return [];
  }
}

export function stageDurationMs(s: GameState): number {
  switch (s.phase) {
    case "anchor":
      return ANCHOR_MS;
    case "spin":
      return SPIN_MS;
    case "estimate":
      return kindAt(s) === "flash" ? FLASH_MS : s.options.estimateSeconds * 1000;
    case "herd":
      return HERD_MS;
    case "reveal":
      return REVEAL_MS;
    default:
      return 0;
  }
}

/* ── validation ───────────────────────────────────────────────────── */

export function estimateError(s: GameState, seat: Seat, est: Estimate): string | null {
  if (s.phase !== "estimate" && s.phase !== "herd") return "지금은 추정할 때가 아니에요";
  if (!estimatorsOf(s).includes(seat)) return "이번 라운드는 앵커예요";
  if (s.submitted[seat]) return "이미 냈어요";
  const q = questionAt(s);
  if (!q || !est || typeof est !== "object") return "잘못된 추정";
  if (typeof est.value !== "number" || !Number.isFinite(est.value) || est.value < q.min || est.value > q.max) return `${q.min}~${q.max} 사이로 적어 주세요`;
  if (est.width !== 0 && est.width !== 1 && est.width !== 2) return "폭을 골라 주세요";
  const roulette = kindAt(s) === "roulette";
  if (roulette ? est.guess !== null : !MISSIONS.includes(est.guess as Mission)) return roulette ? "룰렛 라운드엔 미션이 없어요" : "앵커의 미션을 추리해 주세요";
  return null;
}

export function anchorError(s: GameState, seat: Seat, m: AnchorMove): string | null {
  if (s.phase !== "anchor" || anchorSeatAt(s) !== seat || s.anchor) return "지금은 닻을 내릴 때가 아니에요";
  const q = questionAt(s);
  if (!q || !m || typeof m.value !== "number" || !Number.isFinite(m.value) || m.value < q.min || m.value > q.max) return "범위 안의 숫자를 골라 주세요";
  if (!Number.isInteger(m.phrase) || m.phrase < -1 || m.phrase > 9) return "잘못된 한마디";
  return null;
}

/* ── transitions ──────────────────────────────────────────────────── */

function toEstimate(s: GameState, anchor: AnchorMove, auto: boolean): GameState {
  return { ...s, anchor, autoAnchor: auto, phase: "estimate", stage: s.stage + 1, submitted: Array(s.seatCount).fill(false) };
}

function afterEstimates(s: GameState): GameState {
  const q = questionAt(s)!;
  if (kindAt(s) !== "herd") return resolve(s);
  const answered = s.first.filter((e): e is Estimate => !!e).map((e) => e.value);
  if (answered.length < 2) return resolve(s);
  return { ...s, phase: "herd", stage: s.stage + 1, herdMedian: medianX(q, answered), submitted: Array(s.seatCount).fill(false) };
}

function resolve(s: GameState): GameState {
  const q = questionAt(s)!;
  const truth = q.answer;
  const kind = kindAt(s);
  const mult = kind === "double" ? 2 : 1;
  const anchorSeat = anchorSeatAt(s);
  const mission = s.missions[s.round] ?? null;
  const anchorVal = s.anchor?.value ?? truth;
  const herd = kind === "herd";

  const errs = s.estimates.map((e, seat) => (e && seat !== anchorSeat ? errNorm(q, e.value, truth) : Infinity));
  const answered = errs.filter((e) => e < Infinity).length;
  const best = Math.min(...errs);

  let t = s.tally;
  const rows: SeatResult[] = s.estimates.map((e, seat) => {
    const blank: SeatResult = { est: null, width: null, guess: null, first: null, hit: false, closest: false, guessOk: false, success: false, pull: null, delta: 0 };
    if (seat === anchorSeat || !e) return blank;
    const hit = isHit(q, e.value, truth, e.width);
    const closest = answered >= 2 && errs[seat] <= best + 1e-9;
    const guessOk = !!mission && e.guess === mission;
    const success = mission === "honest" ? hit : mission === "up" || mission === "down" ? pushedSide(q, e.value, truth, mission) : false;
    const pull = mission === "honest" ? null : pullOf(q, e.value, truth, anchorVal);
    const delta = ((hit ? WIDTHS[e.width].pts : 0) + (closest ? CLOSEST_PTS : 0) + (guessOk ? GUESS_PTS : 0)) * mult;
    return { est: e.value, width: e.width, guess: e.guess, first: herd ? (s.first[seat]?.value ?? null) : null, hit, closest, guessOk, success, pull, delta };
  });

  const successes = rows.filter((r) => r.success).length;
  const anchorDelta = anchorSeat !== null && answered > 0 ? anchorPts(successes / answered) * mult : 0;
  const scores = s.scores.map((sc, seat) => sc + rows[seat].delta + (seat === anchorSeat ? anchorDelta : 0));

  const values = rows.filter((r) => r.est !== null).map((r) => r.est!);
  const cm = medianX(q, values);
  const crowdErr = cm === null ? null : errNorm(q, cm, truth);
  const meanErr = values.length ? values.reduce((a, v) => a + errNorm(q, v, truth), 0) / values.length : null;

  rows.forEach((r, seat) => {
    if (seat === anchorSeat || r.est === null) return;
    t = tallyAdd(t, seat, "estimates");
    if (r.hit) t = tallyAdd(t, seat, "hits");
    if (r.width === 0) t = tallyAdd(t, seat, "narrowBets");
    if (r.width === 0 && r.hit) t = tallyAdd(t, seat, "narrowHits");
    if (r.width === 0 && !r.hit) t = tallyAdd(t, seat, "narrowMisses");
    if (r.closest) t = tallyAdd(t, seat, "closest");
    if (mission) t = tallyAdd(t, seat, "guesses");
    if (r.guessOk) t = tallyAdd(t, seat, "guessOk");
    if (r.pull !== null) {
      t = tallyAdd(t, seat, "pullN");
      t = tallyAdd(t, seat, "pullSum", Math.round(Math.max(0, Math.min(1, r.pull)) * 100));
      if (r.pull <= 0.15) t = tallyAdd(t, seat, "rocks");
      if (r.pull >= 0.7) t = tallyAdd(t, seat, "balloons");
    }
    if (herd && r.first !== null && r.first !== r.est) t = tallyAdd(t, seat, "herdRevised");
  });
  if (anchorSeat !== null) {
    t = tallyAdd(t, anchorSeat, "anchorTurns");
    t = tallyAdd(t, anchorSeat, "anchorPts", anchorDelta);
    t = tallyAdd(t, anchorSeat, "anchorSucc", successes);
    t = tallyAdd(t, anchorSeat, "anchorFaced", answered);
    const share = answered ? successes / answered : 0;
    if (mission === "honest" && share >= 0.75) t = tallyAdd(t, anchorSeat, "trustWins");
    if (mission !== "honest" && share >= 0.75) t = tallyAdd(t, anchorSeat, "bigLies");
  }
  for (let seat = 0; seat < s.seatCount; seat++) t = tallyMax(t, seat, "maxRound", rows[seat].delta + (seat === anchorSeat ? anchorDelta : 0));

  const record: RoundRecord = {
    round: s.round,
    q: s.questions[s.round],
    kind,
    anchorSeat,
    mission,
    anchor: anchorVal,
    phrase: s.anchor?.phrase ?? -1,
    truth,
    rows,
    anchorDelta,
    successes,
    answered,
    herdMedian: s.herdMedian,
    crowdMedian: cm,
    crowdErr,
    meanErr,
    autoAnchor: s.autoAnchor,
  };
  return { ...s, phase: "reveal", stage: s.stage + 1, scores, history: [...s.history, record], tally: t, ready: Array(s.seatCount).fill(false) };
}

function finish(s: GameState): GameState {
  let t = s.tally;
  const ranks = computeRankings(s);
  const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat);
  for (const r of ranks) {
    t = tallyMax(t, r.seat, "maxScore", s.scores[r.seat]);
    if (r.rank === 1) t = tallyAdd(t, r.seat, "wins");
  }
  return { ...s, phase: "ended", stage: s.stage + 1, tally: t, outcome: { winners } };
}

function nextRound(s: GameState): GameState {
  return s.round + 1 >= s.kinds.length ? finish(s) : beginRound(s, s.round + 1);
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  const s = state;
  if (!a || s.phase === "ended" || a.stage !== s.stage) return s;
  switch (a.type) {
    case "ANCHOR": {
      if (anchorError(s, a.seat, a.move)) return s;
      const q = questionAt(s)!;
      const value = clampValue(q, a.move.value)!;
      const idleStreak = s.idleStreak.map((v, i) => (i === a.seat ? 0 : v));
      return toEstimate({ ...s, idleStreak }, { value, phrase: a.move.phrase }, false);
    }
    case "ESTIMATE": {
      if (estimateError(s, a.seat, a.est)) return s;
      const q = questionAt(s)!;
      const est: Estimate = { value: clampValue(q, a.est.value)!, width: a.est.width, guess: a.est.guess };
      const estimates = s.estimates.map((e, i) => (i === a.seat ? est : e));
      const first = s.phase === "estimate" && kindAt(s) === "herd" ? s.first.map((e, i) => (i === a.seat ? est : e)) : s.first;
      const submitted = s.submitted.map((v, i) => v || i === a.seat);
      const idleStreak = s.idleStreak.map((v, i) => (i === a.seat ? 0 : v));
      const next = { ...s, estimates, first, submitted, idleStreak };
      const done = estimatorsOf(next).every((i) => submitted[i]);
      if (!done) return next;
      return s.phase === "estimate" ? afterEstimates(next) : resolve(next);
    }
    case "KEEP": {
      if (s.phase !== "herd" || !estimatorsOf(s).includes(a.seat) || s.submitted[a.seat] || !s.estimates[a.seat]) return s;
      const submitted = s.submitted.map((v, i) => v || i === a.seat);
      const idleStreak = s.idleStreak.map((v, i) => (i === a.seat ? 0 : v));
      const next = { ...s, submitted, idleStreak };
      return estimatorsOf(next).every((i) => submitted[i]) ? resolve(next) : next;
    }
    case "READY": {
      if (s.phase !== "reveal" || a.seat < 0 || a.seat >= s.seatCount || s.ready[a.seat]) return s;
      const ready = s.ready.map((v, i) => v || i === a.seat);
      const idleStreak = s.idleStreak.map((v, i) => (i === a.seat ? 0 : v));
      const next = { ...s, ready, idleStreak };
      return ready.every(Boolean) ? nextRound(next) : next;
    }
    case "TIMEOUT": {
      switch (s.phase) {
        case "anchor": {
          const seat = anchorSeatAt(s)!;
          const q = questionAt(s)!;
          const mission = s.missions[s.round] ?? "honest";
          const idleStreak = s.idleStreak.map((v, i) => (i === seat ? v + 1 : v));
          return toEstimate({ ...s, idleStreak }, { value: autoAnchorValue(q, mission), phrase: 4 }, true);
        }
        case "spin":
          return toEstimate(s, s.anchor!, false);
        case "estimate": {
          const idleStreak = s.idleStreak.map((v, i) => (estimatorsOf(s).includes(i) && !s.submitted[i] ? v + 1 : v));
          return afterEstimates({ ...s, idleStreak });
        }
        case "herd":
          return resolve(s);
        case "reveal":
          return nextRound(s);
        default:
          return s;
      }
    }
    default:
      return s;
  }
}

/* ── hidden information ───────────────────────────────────────────── */

/**
 * What `seat` may see. Hides the seed, every mission it isn't owed (the current
 * one only for the anchor; past ones are public), the questions ahead, the
 * current question from everyone but the anchor until the anchor is down (so
 * nobody forms an opinion before the number), the roulette values ahead and
 * everyone else's estimates until the reveal. Keeps the shape intact.
 */
export function anchorView(state: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < state.seatCount ? seat : -1;
  if (state.phase === "ended") return { ...state, seed: 0, viewer: me };
  const r = state.round;
  const iAnchor = state.anchors[r] === me && me >= 0;
  const reveal = state.phase === "reveal";
  const mine = <T>(arr: T[], blank: T) => arr.map((v, i) => (i === me ? v : blank));
  return {
    ...state,
    seed: 0,
    viewer: me,
    missions: state.missions.map((m, i) => (i < r || (i === r && (reveal || iAnchor)) ? m : null)),
    questions: state.questions.map((qi, i) => (i < r || (i === r && (state.phase !== "anchor" || iAnchor)) ? qi : -1)),
    roulette: state.roulette.map((v, i) => (i <= r ? v : null)),
    first: reveal ? state.first : mine(state.first, null),
    estimates: reveal ? state.estimates : mine(state.estimates, null),
  };
}

/* ── results ──────────────────────────────────────────────────────── */

export interface Ranking {
  seat: Seat;
  rank: number;
  score: number;
}

function tieKey(s: Pick<GameState, "tally">, seat: Seat): number {
  return s.tally?.[seat]?.narrowHits ?? 0;
}

/** Score, then 🎯 좁게 hits; equal on both = shared rank. */
export function computeRankings(s: Pick<GameState, "scores" | "tally">): Ranking[] {
  const rows = s.scores.map((score, seat) => ({ seat, score, tb: tieKey(s, seat) }));
  rows.sort((a, b) => b.score - a.score || b.tb - a.tb || a.seat - b.seat);
  return rows.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => o.score > r.score || (o.score === r.score && o.tb > r.tb)).length }));
}

export function rankOf(s: Pick<GameState, "scores" | "tally">, seat: Seat): number {
  return computeRankings(s).find((r) => r.seat === seat)?.rank ?? s.scores.length;
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}

/** Per-seat psychology profile for the end screen. */
export interface Profile {
  seat: Seat;
  /** Average pull toward misleading anchors, 0–100 (null = never measured). */
  pull: number | null;
  narrowBets: number;
  narrowHits: number;
  guesses: number;
  guessOk: number;
  anchorTurns: number;
  anchorFaced: number;
  anchorSucc: number;
  hits: number;
  estimates: number;
}

export function profiles(s: GameState): Profile[] {
  return Array.from({ length: s.seatCount }, (_, seat) => {
    const t = s.tally?.[seat] ?? {};
    return {
      seat,
      pull: t.pullN ? Math.round((t.pullSum ?? 0) / t.pullN) : null,
      narrowBets: t.narrowBets ?? 0,
      narrowHits: t.narrowHits ?? 0,
      guesses: t.guesses ?? 0,
      guessOk: t.guessOk ?? 0,
      anchorTurns: t.anchorTurns ?? 0,
      anchorFaced: t.anchorFaced ?? 0,
      anchorSucc: t.anchorSucc ?? 0,
      hits: t.hits ?? 0,
      estimates: t.estimates ?? 0,
    };
  });
}

export type TitleKey = "rock" | "balloon" | "liar" | "mind" | "sniper" | "overconfident";
export const TITLE_INFO: Record<TitleKey, { icon: string; label: string; why: string }> = {
  rock: { icon: "🪨", label: "흔들리지 않는 바위", why: "엉뚱한 닻에 가장 덜 끌렸어요" },
  balloon: { icon: "🎈", label: "둥실둥실 풍선", why: "닻을 가장 잘 따라갔어요" },
  liar: { icon: "🎭", label: "거짓말 장인", why: "앵커로 가장 많은 사람을 원하는 쪽에 데려갔어요" },
  mind: { icon: "🔮", label: "독심술사", why: "앵커의 미션을 가장 많이 꿰뚫었어요" },
  sniper: { icon: "🎯", label: "정밀 사수", why: "🎯 좁게 적중이 가장 많아요" },
  overconfident: { icon: "😎", label: "과신왕", why: "🎯 좁게를 걸고 가장 많이 빗나갔어요" },
};

/** One title per category, only for a clear single leader. */
export function titles(s: GameState): Partial<Record<TitleKey, Seat>> {
  const ps = profiles(s);
  const lead = (val: (p: Profile) => number | null, min: number, low = false): Seat | undefined => {
    const scored = ps.map((p) => ({ seat: p.seat, v: val(p) })).filter((x): x is { seat: Seat; v: number } => x.v !== null && (low || x.v >= min));
    if (scored.length === 0) return undefined;
    const best = low ? Math.min(...scored.map((x) => x.v)) : Math.max(...scored.map((x) => x.v));
    const who = scored.filter((x) => x.v === best);
    return who.length === 1 ? who[0].seat : undefined;
  };
  const out: Partial<Record<TitleKey, Seat>> = {};
  const pulls = ps.filter((p) => p.pull !== null);
  if (pulls.length >= 2) {
    out.rock = lead((p) => p.pull, 0, true);
    out.balloon = lead((p) => p.pull, 1);
    if (out.rock === out.balloon) delete out.balloon;
  }
  out.liar = lead((p) => p.anchorSucc, 1);
  out.mind = lead((p) => p.guessOk, 1);
  out.sniper = lead((p) => p.narrowHits, 1);
  out.overconfident = lead((p) => p.narrowBets - p.narrowHits, 2);
  for (const k of Object.keys(out) as TitleKey[]) if (out[k] === undefined) delete out[k];
  return out;
}

/** How much better the crowd median did than the average player over the game (null = not enough data). */
export function crowdWisdom(s: GameState): { crowdErr: number; meanErr: number; rounds: number; beat: number } | null {
  const rs = s.history.filter((h) => h.crowdErr !== null && h.meanErr !== null && h.answered >= 3);
  if (rs.length === 0) return null;
  return {
    crowdErr: rs.reduce((a, h) => a + h.crowdErr!, 0) / rs.length,
    meanErr: rs.reduce((a, h) => a + h.meanErr!, 0) / rs.length,
    rounds: rs.length,
    beat: rs.filter((h) => h.crowdErr! < h.meanErr!).length,
  };
}
