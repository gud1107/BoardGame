import { seededRng } from "@/lib/rng";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import type { Question } from "./data";
import {
  WIDTHS,
  allowedMissions,
  anchorSeatAt,
  anchorView,
  clampValue,
  fromX,
  isHit,
  kindAt,
  pendingSeats,
  questionAt,
  toX,
  type EngineAction,
  type Estimate,
  type GameState,
  type Mission,
  type Seat,
  type Width,
} from "./engine";

/**
 * 닻 내리기 bots. Every decision is made from the bot's own `anchorView` —
 * never the hidden missions or anyone's estimate.
 *
 * Knowledge: a bot's gut feeling is the true answer blurred by the question's
 * `sd` (people know Everest better than the Great Wall), sharper at higher
 * levels — deterministic per (question, seat, round) so a 🐑 revision starts
 * from the same belief.
 *
 * Estimators
 *  - Lv.1–5 "human" heuristic: anchoring-and-adjustment — start at the anchor
 *    and move only part of the way to the gut feeling (Lv.1 stays 60% on the
 *    anchor, Lv.5 ~35%), even on 🎡 roulette numbers. Width and mission guesses
 *    are rough.
 *  - Lv.6–10 Bayesian: weighs the three missions by how well the anchor fits
 *    the gut feeling (an honest anchor sits on the truth, a lying one 10%–230%
 *    off), samples the truth from that mixture and picks the number + width with
 *    the best expected points. Ignores roulette numbers (Lv.6–9 keep a little bias).
 *
 * Anchors: honest → the truth; up/down → shade it. Low levels lie big and round
 * ("5,000") with readable one-liners; high levels shade modestly with precise
 * numbers and random one-liners.
 */

type Rng = () => number;

function hash(a: number, b: number, c: number): number {
  let h = 2166136261 ^ a;
  h = Math.imul(h ^ (b + 0x9e37), 16777619);
  h = Math.imul(h ^ (c + 0x85eb), 16777619);
  return h | 0;
}

function gauss(rng: Rng): number {
  const u = Math.max(1e-12, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Bot knowledge spread on the question axis. */
export function knowledgeSd(q: Question, level: number): number {
  return q.sd * (1.3 - 0.06 * level);
}

/** The bot's gut feeling about the answer (x units), fixed per question/seat/round. */
export function gutX(q: Question, qi: number, seat: Seat, round: number, level: number): number {
  const rng = seededRng(hash(qi, seat, round));
  return toX(q, q.answer) + gauss(rng) * knowledgeSd(q, level);
}

/** Shading a lying anchor is believed to use (x units): log 10%–230%, lin 1–10 tol. */
const SHADE = { log: [Math.log(1.1), Math.log(3.3)], lin: [1, 10] } as const;

function phi(z: number): number {
  // Abramowitz–Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}
const pdf = (z: number) => Math.exp(-(z * z) / 2) / Math.sqrt(2 * Math.PI);

/** Posterior over the missions given the anchor (x) and the bot's belief N(p, sd). */
export function missionPosterior(q: Question, a: number, p: number, sd: number, allowed: Mission[]): Record<Mission, number> {
  const [d1, d2] = SHADE[q.scale];
  const like: Record<Mission, number> = {
    honest: pdf((a - p) / sd) / sd,
    up: (phi((a - d1 - p) / sd) - phi((a - d2 - p) / sd)) / (d2 - d1),
    down: (phi((a + d2 - p) / sd) - phi((a + d1 - p) / sd)) / (d2 - d1),
  };
  const out: Record<Mission, number> = { honest: 0, up: 0, down: 0 };
  let total = 0;
  for (const m of allowed) {
    out[m] = Math.max(1e-12, like[m]);
    total += out[m];
  }
  for (const m of allowed) out[m] /= total;
  return out;
}

function truncSample(rng: Rng, mu: number, sd: number, lo: number, hi: number): number {
  const a = phi((lo - mu) / sd);
  const b = phi((hi - mu) / sd);
  if (b - a < 1e-9) return rng() < 0.5 ? lo : hi;
  let u = a + rng() * (b - a);
  u = Math.min(1 - 1e-9, Math.max(1e-9, u));
  // invert by bisection (cheap enough for a few hundred samples)
  let L = lo,
    H = hi;
  for (let i = 0; i < 40; i++) {
    const m = (L + H) / 2;
    if (phi((m - mu) / sd) < u) L = m;
    else H = m;
  }
  return (L + H) / 2;
}

/** Best (estimate, width) for samples of the truth (values), with expected points. */
function bestBet(q: Question, truths: number[], anchor: number): { value: number; width: Width; ev: number } {
  const sorted = [...truths].sort((a, b) => a - b);
  const qs = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((f) => sorted[Math.floor(f * (sorted.length - 1))]);
  const cands = [...qs, anchor].map((v) => clampValue(q, v)).filter((v): v is number => v !== null);
  let best = { value: cands[0], width: 1 as Width, ev: -1 };
  for (const value of cands)
    for (const w of [0, 1, 2] as Width[]) {
      let hits = 0;
      for (const t of truths) if (isHit(q, value, t, w)) hits++;
      const ev = (hits / truths.length) * WIDTHS[w].pts;
      if (ev > best.ev + 1e-9) best = { value, width: w, ev };
    }
  return best;
}

export function chooseEstimate(v: GameState, seat: Seat, level: number, rng: Rng): Estimate | null {
  const q = questionAt(v);
  const anchor = v.anchor;
  if (!q || !anchor) return null;
  const qi = v.questions[v.round];
  const roulette = kindAt(v) === "roulette";
  const sd = knowledgeSd(q, level);
  const p = gutX(q, qi, seat, v.round, level);
  const a = toX(q, anchor.value);
  const allowed = allowedMissions(q);

  if (level <= 5) {
    // anchoring and insufficient adjustment
    const w = Math.max(0.15, (0.71 - 0.07 * level) * (roulette ? 0.75 : 1) + (rng() - 0.5) * 0.15);
    const x = (1 - w) * p + w * a;
    const gap = Math.abs(a - p) / sd;
    let width: Width = gap < 0.6 ? 0 : gap < 1.6 ? 1 : 2;
    if (rng() < 0.45 - 0.06 * level) width = Math.floor(rng() * 3) as Width;
    let guess: Mission | null = null;
    if (!roulette) {
      guess = gap < 0.7 ? "honest" : a > p ? "up" : "down";
      if (rng() < 0.4 - 0.06 * level) guess = allowed[Math.floor(rng() * allowed.length)];
      if (!allowed.includes(guess)) guess = "honest";
    }
    return { value: clampValue(q, fromX(q, x)) ?? q.min, width, guess };
  }

  const N = 240;
  if (roulette) {
    const bias = (10 - level) * 0.04;
    const center = (1 - bias) * p + bias * a;
    const truths = Array.from({ length: N }, () => fromX(q, center + gauss(rng) * sd));
    const bet = bestBet(q, truths, anchor.value);
    return { value: bet.value, width: bet.width, guess: null };
  }
  const post = missionPosterior(q, a, p, sd, allowed);
  const [d1, d2] = SHADE[q.scale];
  const truths: number[] = [];
  for (let i = 0; i < N; i++) {
    const u = rng();
    const m: Mission = u < post.honest ? "honest" : u < post.honest + post.up ? "up" : "down";
    const x = m === "honest" ? a : m === "up" ? truncSample(rng, p, sd, a - d2, a - d1) : truncSample(rng, p, sd, a + d1, a + d2);
    truths.push(fromX(q, x));
  }
  const bet = bestBet(q, truths, anchor.value);
  const ranked = (allowed as Mission[]).slice().sort((x, y) => post[y] - post[x]);
  // Lv.6–9 sometimes take the runner-up guess
  const guess = ranked.length > 1 && rng() < (10 - level) * 0.06 ? ranked[1] : ranked[0];
  return { value: bet.value, width: bet.width, guess };
}

function sigRound(v: number, digits: number): number {
  if (v === 0) return 0;
  const p = 10 ** (Math.floor(Math.log10(Math.abs(v))) - digits + 1);
  return Math.round(v / p) * p;
}

export function chooseAnchor(v: GameState, level: number, rng: Rng): { value: number; phrase: number } | null {
  const q = questionAt(v);
  const mission = v.missions[v.round];
  if (!q || !mission) return null;
  const t = q.answer;
  let value: number;
  if (mission === "honest") {
    value = level >= 8 && rng() < 0.4 ? sigRound(t, 3) : t;
  } else {
    const dir = mission === "up" ? 1 : -1;
    const range = q.scale === "log" ? (level <= 4 ? [0.55, 1.3] : level <= 7 ? [0.25, 0.75] : [0.16, 0.5]) : level <= 4 ? [5, 10] : level <= 7 ? [2.5, 6] : [1.6, 4];
    const d = range[0] + rng() * (range[1] - range[0]);
    value = fromX(q, toX(q, t) + dir * d);
    if (q.scale === "log") value = sigRound(value, level <= 4 ? 1 + (rng() < 0.5 ? 1 : 0) : 3 + (rng() < 0.4 ? 1 : 0));
  }
  value = clampValue(q, value) ?? t;
  // one-liner: low levels have tells (honest ↔ 🙂/😇, lying ↔ 🔥/😏); higher ones are random
  let phrase = Math.floor(rng() * 10);
  if (level <= 4 && rng() < 0.75) phrase = mission === "honest" ? (rng() < 0.5 ? 0 : 6) : rng() < 0.5 ? 3 : 2;
  return { value, phrase };
}

/** 🐑 herd: drift toward the crowd median (conformists more, Bayesians a little). */
export function chooseRevision(v: GameState, seat: Seat, level: number, rng: Rng): Estimate | null {
  const q = questionAt(v);
  const mine = v.estimates[seat];
  if (!q || !mine || v.herdMedian === null) return null;
  const lambda = level >= 6 ? 0.3 + rng() * 0.1 : 0.7 - 0.05 * level + rng() * 0.1;
  const x = toX(q, mine.value) + lambda * (toX(q, v.herdMedian) - toX(q, mine.value));
  const value = clampValue(q, fromX(q, x)) ?? mine.value;
  if (Math.abs(toX(q, value) - toX(q, mine.value)) < 0.01) return null;
  return { ...mine, value };
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const v = state.viewer === seat ? state : anchorView(state, seat);
  const stage = v.stage;
  switch (v.phase) {
    case "anchor": {
      if (anchorSeatAt(v) !== seat) return null;
      const move = chooseAnchor(v, level, rng);
      return move ? { type: "ANCHOR", seat, stage, move } : null;
    }
    case "estimate": {
      const est = chooseEstimate(v, seat, level, rng);
      return est ? { type: "ESTIMATE", seat, stage, est } : null;
    }
    case "herd": {
      if (!v.estimates[seat]) {
        const est = chooseEstimate(v, seat, level, rng);
        return est ? { type: "ESTIMATE", seat, stage, est } : null;
      }
      const rev = chooseRevision(v, seat, level, rng);
      return rev ? { type: "ESTIMATE", seat, stage, est: rev } : { type: "KEEP", seat, stage };
    }
    case "reveal":
      return { type: "READY", seat, stage };
    default:
      return null;
  }
}

