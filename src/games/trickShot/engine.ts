import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { KIND_INFO, stagePlan, type StageSpec } from "./stages";

/**
 * 트릭샷 쇼 — pure room rules (rulebook: boardGameRule/트릭샷쇼/트릭샷쇼.md).
 *
 * 1–8 players, 6 or 12 stages. Every stage is the same seeded scenario for
 * everyone (stages.ts); each player shoots it on their own screen at the same
 * time (sim.ts), and the stage result travels as a commit–reveal hash so
 * nobody sees anyone's score before the reveal. A stage scores 0–100
 * (sim.ts `scoreOf`); highest total wins.
 */

export type Seat = number;

/** One player's result for one stage. All integers. */
export interface Move {
  /** Stage score 0–100. */
  pts: number;
  /** Shots that hit something worth hitting. */
  hits: number;
  shots: number;
  /** Headshots / dead-centre hits / critical hits. */
  heads: number;
  /** Friends, hostages or the cow brought home safe. */
  saves: number;
  /** Friendly fire (friend, civilian, hostage, cow, bomb, poison apple). */
  oops: number;
  /** 1 = the stage's goal was fully met. */
  clear: number;
}

export type Mode = "normal" | "hard";
export const MODES: Mode[] = ["normal", "hard"];
export const MODE_INFO: Record<Mode, { icon: string; label: string; rule: string }> = {
  normal: { icon: "🎪", label: "기본 쇼", rule: "처음엔 쉽고 점점 빨라져요" },
  hard: { icon: "🔥", label: "하드 쇼", rule: "처음부터 빠르고 함정이 많아요" },
};

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 8;
export type RoundCount = 6 | 12;
export const ROUND_CHOICES: RoundCount[] = [6, 12];

/** Phase lengths (ms). The stage itself runs ≤ 14 s of game time; slow motion and a late start eat the rest. */
export const READY_MS = 3_500;
export const MAKE_MS = 24_000;
export const REVEAL_MS = 4_000;
export const RESOLVED_MS = 7_000;

export interface GameOptions {
  mode: Mode;
  rounds: RoundCount;
}
export const DEFAULT_OPTIONS: GameOptions = { mode: "normal", rounds: 6 };
export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  return { mode: o?.mode === "hard" ? "hard" : "normal", rounds: o?.rounds === 12 ? 12 : 6 };
}

export interface RoundReport {
  round: number;
  stage: StageSpec;
  /** Each seat's result (null = didn't finish / no answer). */
  moves: (Move | null)[];
  /** Points per seat this round (0 for no answer). */
  points: number[];
  /** Rank within the round among those who answered (1 = best; ties share). */
  ranks: (number | null)[];
}

export interface ShotState {
  seed: number;
  playerCount: number;
  options: GameOptions;
  stages: StageSpec[];
  round: number;
  /** ready → make (shoot) → reveal → resolved → … → ended. */
  phase: "ready" | "make" | "reveal" | "resolved" | "ended";
  step: number;
  /** Hash, or "x" = no commit / bad reveal (counts as no answer). */
  commits: (string | null)[];
  moves: (Move | null)[];
  scores: number[];
  best: number[];
  last: RoundReport | null;
  history: RoundReport[];
  statTally?: StatTally;
}

export type EngineAction =
  | { type: "commit"; seat: Seat; step: number; hash: string }
  | { type: "reveal"; seat: Seat; step: number; move: Move; salt: string }
  | { type: "advance"; step: number };

/* ── helpers ──────────────────────────────────────────────────────── */

function cyrb53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const MOVE_KEYS = ["pts", "hits", "shots", "heads", "saves", "oops", "clear"] as const;

export function moveHash(move: Move, salt: string): string {
  const body = MOVE_KEYS.map((k) => move[k]).join(":");
  return `${cyrb53(body + "|" + salt, 7)}${cyrb53(salt + "|" + body, 13)}`;
}

export function isLegal(m: Move): boolean {
  if (!m || typeof m !== "object") return false;
  for (const k of MOVE_KEYS) if (!Number.isInteger(m[k]) || m[k] < 0 || m[k] > 999) return false;
  return m.pts <= 100 && m.clear <= 1 && m.hits <= m.shots;
}

export const cleanMove = (m: Move): Move => ({ pts: m.pts, hits: m.hits, shots: m.shots, heads: m.heads, saves: m.saves, oops: m.oops, clear: m.clear });

export const stageOf = (s: ShotState, round = s.round) => s.stages[round - 1];

/* ── setup ─────────────────────────────────────────────────────────── */

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): ShotState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount)));
  const opts = sanitizeOptions(options);
  return {
    seed,
    playerCount: n,
    options: opts,
    stages: stagePlan(seed, opts.rounds, opts.mode === "hard"),
    round: 1,
    phase: "ready",
    step: 0,
    commits: Array(n).fill(null),
    moves: Array(n).fill(null),
    scores: Array(n).fill(0),
    best: Array(n).fill(0),
    last: null,
    history: [],
    statTally: {},
  };
}

/* ── scoring ──────────────────────────────────────────────────────── */

export function scoreRound(moves: (Move | null)[]): Pick<RoundReport, "points" | "ranks"> {
  const points = moves.map((m) => (m ? m.pts : 0));
  const ranks = points.map((p, i) => (moves[i] ? 1 + points.filter((q, j) => moves[j] && q > p).length : null));
  return { points, ranks };
}

export type Tier = "perfect" | "great" | "good" | "meh" | "miss";
export const TIER_INFO: Record<Tier, { icon: string; label: string; min: number; square: string }> = {
  perfect: { icon: "💎", label: "PERFECT", min: 95, square: "🟪" },
  great: { icon: "🎯", label: "GREAT", min: 80, square: "🟩" },
  good: { icon: "👍", label: "GOOD", min: 60, square: "🟨" },
  meh: { icon: "😅", label: "아쉬움", min: 35, square: "🟧" },
  miss: { icon: "💥", label: "실패", min: 0, square: "🟥" },
};
export function tierOf(pts: number): Tier {
  if (pts >= 95) return "perfect";
  if (pts >= 80) return "great";
  if (pts >= 60) return "good";
  if (pts >= 35) return "meh";
  return "miss";
}

function resolve(s: ShotState): ShotState {
  const r = scoreRound(s.moves);
  let t = s.statTally;
  const answered = s.moves.filter(Boolean).length;
  const kind = stageOf(s).kind;
  s.moves.forEach((m, seat) => {
    if (!m) {
      t = tallyAdd(t, seat, "skips");
      return;
    }
    t = tallyAdd(t, seat, "stages");
    t = tallyAdd(t, seat, "pointSum", m.pts);
    t = tallyAdd(t, seat, "hits", m.hits);
    t = tallyAdd(t, seat, "shots", m.shots);
    t = tallyAdd(t, seat, "heads", m.heads);
    t = tallyAdd(t, seat, "saves", m.saves);
    t = tallyAdd(t, seat, "oops", m.oops);
    if (m.clear) t = tallyAdd(t, seat, "clears");
    if (m.clear) t = tallyAdd(t, seat, `clear_${kind}`);
    if (m.pts >= 95) t = tallyAdd(t, seat, "perfects");
    if (answered >= 2 && r.ranks[seat] === 1) t = tallyAdd(t, seat, "stageTops");
    t = tallyMax(t, seat, "maxRound", m.pts);
  });
  const scores = s.scores.map((x, seat) => x + r.points[seat]);
  const best = s.best.map((x, seat) => Math.max(x, r.points[seat]));
  const report: RoundReport = { round: s.round, stage: stageOf(s), moves: s.moves, ...r };
  return { ...s, phase: "resolved", step: s.step + 1, scores, best, last: report, history: [...s.history, report], statTally: t };
}

function toReveal(s: ShotState): ShotState {
  const waiting = s.commits.some((c, i) => c !== "x" && s.moves[i] === null);
  if (!waiting) return resolve({ ...s, phase: "reveal" });
  return { ...s, phase: "reveal", step: s.step + 1 };
}

function finish(s: ShotState): ShotState {
  let t = s.statTally;
  for (const r of computeRankings(s)) {
    t = tallyMax(t, r.seat, "maxScore", s.scores[r.seat]);
    if (r.rank === 1 && s.playerCount > 1) t = tallyAdd(t, r.seat, "wins");
  }
  return { ...s, phase: "ended", step: s.step + 1, statTally: t };
}

export function applyAction(s: ShotState, a: EngineAction): ShotState {
  if (s.phase === "ended" || a.step !== s.step) return s;
  if (a.type === "commit") {
    if (s.phase !== "make" || a.seat < 0 || a.seat >= s.playerCount || s.commits[a.seat] !== null) return s;
    const commits = s.commits.map((c, i) => (i === a.seat ? String(a.hash) : c));
    const next = { ...s, commits };
    return commits.every((c) => c !== null) ? toReveal(next) : next;
  }
  if (a.type === "reveal") {
    if (s.phase !== "reveal" || a.seat < 0 || a.seat >= s.playerCount) return s;
    const hash = s.commits[a.seat];
    if (!hash || hash === "x" || s.moves[a.seat] !== null) return s;
    const ok = !!a.move && isLegal(a.move) && moveHash(a.move, a.salt) === hash;
    const moves = s.moves.map((m, i) => (i === a.seat && ok ? cleanMove(a.move) : m));
    const commits = ok ? s.commits : s.commits.map((c, i) => (i === a.seat ? "x" : c));
    const next = { ...s, moves, commits };
    return moves.every((m, i) => m !== null || commits[i] === "x") ? resolve(next) : next;
  }
  switch (s.phase) {
    case "ready":
      return { ...s, phase: "make", step: s.step + 1 };
    case "make":
      return toReveal({ ...s, commits: s.commits.map((c) => c ?? "x") });
    case "reveal":
      return resolve(s);
    default:
      if (s.round >= s.options.rounds) return finish(s);
      return { ...s, round: s.round + 1, phase: "ready", step: s.step + 1, commits: Array(s.playerCount).fill(null), moves: Array(s.playerCount).fill(null) };
  }
}

export function phaseMs(s: ShotState): number {
  switch (s.phase) {
    case "ready":
      return READY_MS;
    case "make":
      return MAKE_MS;
    case "reveal":
      return REVEAL_MS;
    case "resolved":
      return RESOLVED_MS;
    default:
      return 0;
  }
}

/** Total, then best single stage; equal on both = shared rank. */
export function computeRankings(s: ShotState): { seat: Seat; rank: number; score: number }[] {
  const rows = s.scores.map((score, seat) => ({ seat, score, best: s.best[seat] }));
  rows.sort((a, b) => b.score - a.score || b.best - a.best || a.seat - b.seat);
  return rows.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => o.score > r.score || (o.score === r.score && o.best > r.best)).length }));
}

export const maxTotal = (s: ShotState) => s.options.rounds * 100;

function sumOf(s: ShotState, seat: Seat, k: keyof Move): number {
  return s.history.reduce((a, r) => a + (r.moves[seat]?.[k] ?? 0), 0);
}

/**
 * End-of-game titles (rulebook §6): 🎯 sharpshooter (best accuracy, ≥ 10
 * shots), 💀 headhunter (most headshots), 🛟 lifeguard (most saves).
 * A title goes to a single seat only — ties give no title.
 */
export function titles(s: ShotState): { sharp: Seat | null; heads: Seat | null; saves: Seat | null } {
  if (s.playerCount < 2) return { sharp: null, heads: null, saves: null };
  const seats = Array.from({ length: s.playerCount }, (_, i) => i);
  const pick = (val: (seat: Seat) => number) => {
    const vals = seats.map(val);
    const m = Math.max(...vals);
    const who = seats.filter((i) => vals[i] === m);
    return m > 0 && who.length === 1 ? who[0] : null;
  };
  return {
    sharp: pick((i) => {
      const shots = sumOf(s, i, "shots");
      return shots >= 10 ? Math.round((sumOf(s, i, "hits") / shots) * 1000) : 0;
    }),
    heads: pick((i) => sumOf(s, i, "heads")),
    saves: pick((i) => sumOf(s, i, "saves")),
  };
}

export function accuracyOf(s: ShotState, seat: Seat): number | null {
  const shots = sumOf(s, seat, "shots");
  return shots ? sumOf(s, seat, "hits") / shots : null;
}

/** Shareable result: "🔫 트릭샷 쇼 🎪 · 6스테이지 · 512/600\n🪢🟩 🍎🟨 …". */
export function shareText(s: ShotState, seat: Seat): string {
  const row = s.history.map((r) => `${KIND_INFO[r.stage.kind].icon}${r.moves[seat] ? TIER_INFO[tierOf(r.points[seat])].square : "⬛"}`).join(" ");
  const m = MODE_INFO[s.options.mode];
  return `🔫 트릭샷 쇼 ${m.icon} ${m.label} · ${s.options.rounds}스테이지 · ${s.scores[seat]}/${maxTotal(s)}\n${row}`;
}
