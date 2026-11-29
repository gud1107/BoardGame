import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { clampHsb, deltaE, hexToHsb, hueDiff, pointsFor, tierOf, type Hsb } from "./color";
import { NAMED_COLORS } from "./data";
import { isValidMix, mixToHsb, randomPaintTargets, type Mix } from "./paint";

/**
 * 그 색 그대로 — pure rules (rulebook: boardGameRule/그색그대로/그색그대로.md).
 *
 * 1–8 players, 5 or 10 colours. Each round shows one target colour, then
 * everyone rebuilds it on hue / saturation / brightness sliders at the same
 * time. Guesses travel as commit–reveal hashes, so nobody sees anyone else's
 * colour before the reveal. Each guess scores 0–100 by CIEDE2000 distance
 * (color.ts `pointsFor`); highest total wins.
 *
 * Modes (rulebook §3):
 *  - 🧠 memory: the target shows for 2/3/5 s, then hides; build it from memory.
 *  - 👀 match:  the target stays on screen next to your colour; shorter timer.
 *  - 🏷️ name:   only a colour name ("라벤더") — build what that name looks like.
 *
 * Tools (rulebook §3-1), picked with 🧠 / 👀: 🎚️ sliders (HSB) or 🎨 paint —
 * drip red / yellow / blue / white / black drops into a cup (paint.ts). With
 * paint the targets are real recipes, and a reveal must carry the recipe:
 * the engine recomputes the colour from it, so nobody can send a colour the
 * paints can't make.
 */

export type Seat = number;
export type Move = Hsb & { mix?: Mix };
export type Tool = "slider" | "paint";
export const TOOLS: Tool[] = ["slider", "paint"];
export const TOOL_INFO: Record<Tool, { icon: string; label: string; rule: string }> = {
  slider: { icon: "🎚️", label: "슬라이더", rule: "색상·채도·밝기를 직접 조절해요" },
  paint: { icon: "🎨", label: "물감 섞기", rule: "빨·노·파·흰·검 물감 방울을 섞어 만들어요" },
};
export type Mode = "memory" | "match" | "name";
export const MODES: Mode[] = ["memory", "match", "name"];
export const MODE_INFO: Record<Mode, { icon: string; label: string; rule: string }> = {
  memory: { icon: "🧠", label: "외워서", rule: "잠깐 보여준 색을 기억해서 똑같이 만들어요" },
  match: { icon: "👀", label: "보면서", rule: "목표 색을 보면서 최대한 똑같이 맞춰요" },
  name: { icon: "🏷️", label: "이름만", rule: "색 이름만 보고 떠오르는 그 색을 만들어요" },
};

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 8;
export type RoundCount = 5 | 10;
export const ROUND_CHOICES: RoundCount[] = [5, 10];
export type MemoSec = 2 | 3 | 5;
export const MEMO_CHOICES: MemoSec[] = [2, 3, 5];

/** Phase lengths (ms). */
export const READY_MS = 1_500;
export const MAKE_MS: Record<Mode, number> = { memory: 20_000, match: 15_000, name: 20_000 };
/** Mixing takes more taps than sliding: paint gets extra time. */
export const PAINT_EXTRA_MS = 10_000;
export const makeMsOf = (o: GameOptions) => MAKE_MS[o.mode] + (o.tool === "paint" ? PAINT_EXTRA_MS : 0);
export const REVEAL_MS = 5_000;
export const RESOLVED_MS = 8_000;

export interface GameOptions {
  mode: Mode;
  rounds: RoundCount;
  memoSec: MemoSec;
  /** 🏷️ name mode is sliders only (named colours are outside what the paints can mix). */
  tool: Tool;
}
export const DEFAULT_OPTIONS: GameOptions = { mode: "memory", rounds: 5, memoSec: 3, tool: "slider" };
export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const mode: Mode = o?.mode && MODES.includes(o.mode) ? o.mode : "memory";
  return {
    mode,
    tool: o?.tool === "paint" && mode !== "name" ? "paint" : "slider",
    rounds: o?.rounds === 10 ? 10 : 5,
    memoSec: o?.memoSec === 2 || o?.memoSec === 5 ? o.memoSec : 3,
  };
}

export interface Target {
  color: Hsb;
  /** Index into NAMED_COLORS (🏷️ mode only). */
  named?: number;
  /** The recipe that makes it (🎨 paint only). */
  mix?: Mix;
}

export interface RoundReport {
  round: number;
  target: Target;
  /** Each seat's colour (null = no answer). */
  moves: (Move | null)[];
  /** ΔE00 per seat (null = no answer), 2 decimals. */
  dE: (number | null)[];
  /** Points per seat this round (0 for no answer). */
  points: number[];
  /** Rank within the round among those who answered (1 = closest; ties share). */
  ranks: (number | null)[];
}

export interface ColorState {
  seed: number;
  playerCount: number;
  options: GameOptions;
  targets: Target[];
  round: number;
  /**
   * ready → (memory: memorize →) make → reveal → resolved → … → ended.
   * `ready` is a short "round N" card so nobody's countdown starts mid-blink.
   */
  phase: "ready" | "memorize" | "make" | "reveal" | "resolved" | "ended";
  step: number;
  /** Hash, or "x" = no commit / bad reveal (counts as no answer). */
  commits: (string | null)[];
  moves: (Move | null)[];
  /** Totals, one decimal. */
  scores: number[];
  /** Best single round per seat. */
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

export function moveHash(move: Move, salt: string): string {
  const body = `${move.h}:${move.s}:${move.b}${move.mix ? `|${move.mix.join(",")}` : ""}`;
  return `${cyrb53(body + "|" + salt, 7)}${cyrb53(salt + "|" + body, 13)}`;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;

export const targetOf = (s: ColorState, round = s.round) => s.targets[round - 1];
export const namedOf = (t: Target) => (t.named !== undefined ? NAMED_COLORS[t.named] : null);

/**
 * Random targets (rulebook §3): hue anywhere, saturation 25–100,
 * brightness 30–100 — near-black and near-grey all look alike on a phone, so
 * they'd be coin flips. Consecutive targets sit ≥ 45° apart so two rounds
 * never feel like the same colour; one in five rounds is a soft pastel /
 * muted shade so it isn't all candy colours.
 */
export function randomTargets(count: number, rng: () => number): Target[] {
  const out: Target[] = [];
  let prevH = -999;
  for (let i = 0; i < count; i++) {
    let h = 0;
    for (let tries = 0; tries < 20; tries++) {
      h = Math.floor(rng() * 360);
      if (prevH < 0 || Math.abs(hueDiff(h, prevH)) >= 45) break;
    }
    prevH = h;
    const soft = rng() < 0.2;
    const s = soft ? 25 + Math.floor(rng() * 25) : 45 + Math.floor(rng() * 56);
    const b = soft ? 70 + Math.floor(rng() * 31) : 30 + Math.floor(rng() * 71);
    out.push({ color: clampHsb({ h, s, b }) });
  }
  return out;
}

export function namedTargets(count: number, rng: () => number): Target[] {
  return shuffle(
    NAMED_COLORS.map((_, i) => i),
    rng,
  )
    .slice(0, count)
    .map((i) => ({ color: hexToHsb(NAMED_COLORS[i].hex), named: i }));
}

/* ── setup ─────────────────────────────────────────────────────────── */

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): ColorState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount)));
  const opts = sanitizeOptions(options);
  const rng = seededRng((seed ^ 0x5c0103) | 0);
  const targets = opts.mode === "name" ? namedTargets(opts.rounds, rng) : opts.tool === "paint" ? randomPaintTargets(opts.rounds, rng) : randomTargets(opts.rounds, rng);
  return {
    seed,
    playerCount: n,
    options: opts,
    targets,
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

export function isLegal(m: Move): boolean {
  if (!m || typeof m !== "object") return false;
  return Number.isInteger(m.h) && m.h >= 0 && m.h < 360 && Number.isInteger(m.s) && m.s >= 0 && m.s <= 100 && Number.isInteger(m.b) && m.b >= 0 && m.b <= 100;
}

/**
 * Where every seat's sliders start each round: a seeded random colour per
 * seat and round, so the start position gives nobody a head start and an
 * untouched slider set is never accidentally close (rulebook §5).
 */
export function startColor(s: ColorState, seat: Seat, round = s.round): Hsb {
  const rng = seededRng((s.seed ^ Math.imul(round + 7, 0x9e3779b1) ^ Math.imul(seat + 3, 0x85ebca6b)) | 0);
  const t = targetOf(s, round).color;
  for (let i = 0; i < 8; i++) {
    const c = clampHsb({ h: rng() * 360, s: 20 + rng() * 80, b: 25 + rng() * 75 });
    if (deltaE(c, t) > 30) return c;
  }
  return clampHsb({ h: t.h + 180, s: 100 - t.s, b: t.b > 60 ? 35 : 90 });
}

/**
 * The move as the engine stores it, or null if it's not legal for this game:
 * sliders keep only h/s/b; paint needs a valid recipe and takes its colour
 * from the recipe (whatever h/s/b the reveal claims).
 */
export function cleanMove(s: ColorState, m: Move | null | undefined): Move | null {
  if (!m || typeof m !== "object") return null;
  if (s.options.tool === "paint") {
    if (!isValidMix(m.mix)) return null;
    return { ...mixToHsb(m.mix)!, mix: [...m.mix] };
  }
  return isLegal(m) ? { h: m.h, s: m.s, b: m.b } : null;
}

/* ── scoring ──────────────────────────────────────────────────────── */

/** Pure round scoring — shared by the engine, the board's preview and the bots. */
export function scoreRound(target: Hsb, moves: (Move | null)[]): Pick<RoundReport, "dE" | "points" | "ranks"> {
  const dE = moves.map((m) => (m ? round2(deltaE(target, m)) : null));
  const points = dE.map((d) => (d === null ? 0 : pointsFor(d)));
  const ranks = points.map((p, i) => (moves[i] ? 1 + points.filter((q, j) => moves[j] && q > p).length : null));
  return { dE, points, ranks };
}

function resolve(s: ColorState): ColorState {
  const target = targetOf(s);
  const r = scoreRound(target.color, s.moves);
  let t = s.statTally;
  const answered = s.moves.filter(Boolean).length;
  s.moves.forEach((m, seat) => {
    if (!m) {
      t = tallyAdd(t, seat, "skips");
      return;
    }
    const p = r.points[seat];
    t = tallyAdd(t, seat, "answers");
    t = tallyAdd(t, seat, "pointSum", Math.round(p));
    const tier = tierOf(p);
    if (tier === "perfect") t = tallyAdd(t, seat, "perfects");
    if (tier === "perfect" || tier === "great") t = tallyAdd(t, seat, "greats");
    if (answered >= 2 && r.ranks[seat] === 1) t = tallyAdd(t, seat, "roundTops");
    t = tallyMax(t, seat, "maxRound", Math.round(p));
    t = tallyAdd(t, seat, `mode_${s.options.mode}`);
    if (s.options.tool === "paint") t = tallyAdd(t, seat, "tool_paint");
  });
  const scores = s.scores.map((x, seat) => round1(x + r.points[seat]));
  const best = s.best.map((x, seat) => Math.max(x, r.points[seat]));
  const report: RoundReport = { round: s.round, target, moves: s.moves, ...r };
  return { ...s, phase: "resolved", step: s.step + 1, scores, best, last: report, history: [...s.history, report], statTally: t };
}

function toReveal(s: ColorState): ColorState {
  const waiting = s.commits.some((c, i) => c !== "x" && s.moves[i] === null);
  if (!waiting) return resolve({ ...s, phase: "reveal" });
  return { ...s, phase: "reveal", step: s.step + 1 };
}

function finish(s: ColorState): ColorState {
  let t = s.statTally;
  for (const r of computeRankings(s)) {
    t = tallyMax(t, r.seat, "maxScore", Math.round(s.scores[r.seat]));
    if (r.rank === 1 && s.playerCount > 1) t = tallyAdd(t, r.seat, "wins");
  }
  return { ...s, phase: "ended", step: s.step + 1, statTally: t };
}

export function applyAction(s: ColorState, a: EngineAction): ColorState {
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
    const clean = cleanMove(s, a.move);
    const ok = !!clean && moveHash(a.move, a.salt) === hash;
    const moves = s.moves.map((m, i) => (i === a.seat && ok ? clean : m));
    const commits = ok ? s.commits : s.commits.map((c, i) => (i === a.seat ? "x" : c));
    const next = { ...s, moves, commits };
    return moves.every((m, i) => m !== null || commits[i] === "x") ? resolve(next) : next;
  }
  // advance: this phase's time is up
  switch (s.phase) {
    case "ready":
      return { ...s, phase: s.options.mode === "memory" ? "memorize" : "make", step: s.step + 1 };
    case "memorize":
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

export function phaseMs(s: ColorState): number {
  switch (s.phase) {
    case "ready":
      return READY_MS;
    case "memorize":
      return s.options.memoSec * 1000;
    case "make":
      return makeMsOf(s.options);
    case "reveal":
      return REVEAL_MS;
    case "resolved":
      return RESOLVED_MS;
    default:
      return 0;
  }
}

/** Is the target visible to players right now? (Memory mode hides it while making.) */
export function targetVisible(s: ColorState): boolean {
  if (s.phase === "resolved" || s.phase === "ended") return true;
  if (s.options.mode === "memory") return s.phase === "memorize";
  if (s.options.mode === "match") return s.phase === "make" || s.phase === "reveal";
  return false;
}

/** Total, then best single round; equal on both = shared rank. */
export function computeRankings(s: ColorState): { seat: Seat; rank: number; score: number }[] {
  const rows = s.scores.map((score, seat) => ({ seat, score, best: s.best[seat] }));
  rows.sort((a, b) => b.score - a.score || b.best - a.best || a.seat - b.seat);
  return rows.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => o.score > r.score || (o.score === r.score && o.best > r.best)).length }));
}

export const maxTotal = (s: ColorState) => s.options.rounds * 100;

/**
 * End-of-game titles (rulebook §6): 💎 sharpest eye (most rounds closest),
 * 🎨 steady hand (smallest spread between best and worst answered round).
 */
export function titles(s: ColorState): { sharpest: Seat | null; steady: Seat | null } {
  if (s.playerCount < 2) return { sharpest: null, steady: null };
  const tops = Array(s.playerCount).fill(0);
  const pts: number[][] = Array.from({ length: s.playerCount }, () => []);
  for (const r of s.history) {
    r.ranks.forEach((rk, seat) => {
      if (rk === null) return;
      pts[seat].push(r.points[seat]);
      if (rk === 1 && r.moves.filter(Boolean).length >= 2) tops[seat]++;
    });
  }
  const mt = Math.max(...tops);
  const topWho = tops.map((v, i) => (v === mt ? i : -1)).filter((i) => i >= 0);
  const spread = pts.map((p) => (p.length === s.history.length && p.length >= 3 ? Math.max(...p) - Math.min(...p) : Infinity));
  const ms = Math.min(...spread);
  const steadyWho = spread.map((v, i) => (v === ms ? i : -1)).filter((i) => i >= 0);
  return { sharpest: mt > 0 && topWho.length === 1 ? topWho[0] : null, steady: Number.isFinite(ms) && steadyWho.length === 1 ? steadyWho[0] : null };
}

/** Shareable one-line result: "🎨 그 색 그대로 🧠 외워서 · 5색 · 412.3/500 🟪🟩🟨🟧🟩". */
export function shareText(s: ColorState, seat: Seat): string {
  const squares = s.history.map((r) => (r.moves[seat] ? ["🟪", "🟩", "🟨", "🟧", "🟥"][["perfect", "great", "good", "close", "miss"].indexOf(tierOf(r.points[seat]))] : "⬛")).join("");
  const m = MODE_INFO[s.options.mode];
  const memo = s.options.mode === "memory" ? ` ${s.options.memoSec}초` : "";
  const tool = s.options.tool === "paint" ? " · 🎨 물감" : "";
  return `🎨 그 색 그대로 ${m.icon} ${m.label}${memo}${tool} · ${s.options.rounds}색 · ${s.scores[seat].toFixed(1)}/${maxTotal(s)}\n${squares}`;
}
