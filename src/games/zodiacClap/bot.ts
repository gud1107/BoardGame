import { randomMoveChance, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { claimedValues, COPIES, legalSources, MAX_VALUE, peeled, pendingSeats, pointsOf, type EngineAction, type GameState, type HistoryEvent, type Seat, type Source } from "./engine";

/**
 * 짝짝짝 십이지 bots. A bot sees what a person at the table would: its own
 * hand, the cards face up right now, and the public reveals of earlier turns —
 * which it remembers imperfectly. Lower levels forget older reveals faster
 * (and some at once), so their play feels like a person's memory, not a
 * database. Hidden hands and face-down yard cards are never read.
 *
 * Planning: every legal source gets a value distribution (exact for my own
 * ends and remembered cards, otherwise the unaccounted copies over the unknown
 * cards — Lv.8+ also weigh how likely a value is to sit at a hand's end). The
 * bot then flips the source with the best chance to finish a trio from here,
 * with level-scaled noise; 올해의 띠 (instant win) is weighted up.
 */

type Rng = () => number;

/** remembered-on-first-sight chance and memory half-life (turns) per level (index = level − 1) */
export const MEMORY_BASE = [0.4, 0.48, 0.56, 0.63, 0.7, 0.76, 0.82, 0.88, 0.94, 1];
export const MEMORY_HALF_LIFE = [2.5, 3.5, 4.5, 5.5, 7, 8.5, 10.5, 14, 30, Infinity];
/** Gumbel-noise temperature on success chances per level */
export const BOT_TEMPERATURE = [0.35, 0.25, 0.18, 0.12, 0.08, 0.05, 0.03, 0.018, 0.008, 0.002];
const LUCKY_WEIGHT = 1.6;

const lvIdx = (level: number) => Math.min(10, Math.max(1, Math.round(level))) - 1;

/** Deterministic [0,1) hash so a bot keeps (or keeps forgetting) the same memory from turn to turn. */
function h01(a: number, b: number, c: number): number {
  let x = (Math.imul(a + 1, 73856093) ^ Math.imul(b + 7, 19349663) ^ Math.imul(c + 13, 83492791)) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function remembers(e: HistoryEvent, seat: Seat, level: number, nowTurn: number): boolean {
  if (e.turn === nowTurn) return true; // still face up
  const i = lvIdx(level);
  const age = Math.max(0, nowTurn - e.turn);
  const keep = MEMORY_BASE[i] * Math.pow(0.5, age / MEMORY_HALF_LIFE[i]);
  return h01(e.id, seat, 1) < keep;
}

export interface Knowledge {
  /** remembered yard values by index (unclaimed only) */
  yard: Map<number, number>;
  /** held[s][v]: copies of v known to be in s's hand */
  held: number[][];
  /** remembered smallest / largest card of s (still valid: that animal is unclaimed) */
  minOf: (number | null)[];
  maxOf: (number | null)[];
  /** copies of v nobody can place (not mine, not remembered, not claimed) */
  unaccounted: number[];
  /** cards whose value the bot can't place */
  unknown: number;
}

export function knowledgeOf(s: GameState, seat: Seat, level: number): Knowledge {
  const claimed = new Set(claimedValues(s));
  const n = s.seatCount;
  const held = Array.from({ length: n }, () => Array(MAX_VALUE + 1).fill(0));
  const minOf: (number | null)[] = Array(n).fill(null);
  const maxOf: (number | null)[] = Array(n).fill(null);
  const yard = new Map<number, number>();
  // per turn: count each seat's revealed copies (distinct cards inside one turn)
  const perTurn = new Map<number, number[][]>();
  const peelCount = new Map<string, number>();
  for (const e of s.history) {
    const remembered = remembers(e, seat, level, s.turns);
    const pk = e.src.kind === "yard" ? "" : `${e.turn}:${e.src.kind}:${e.src.seat}`;
    const k = pk ? (peelCount.get(pk) ?? 0) : 0;
    if (pk) peelCount.set(pk, k + 1);
    if (!remembered || claimed.has(e.value)) continue;
    if (e.src.kind === "yard") {
      if (s.yard[e.src.index] !== null) yard.set(e.src.index, e.value);
      continue;
    }
    const src = e.src;
    if (src.seat === seat) continue;
    if (!perTurn.has(e.turn)) perTurn.set(e.turn, Array.from({ length: n }, () => Array(MAX_VALUE + 1).fill(0)));
    perTurn.get(e.turn)![src.seat][e.value]++;
    if (k === 0) {
      if (src.kind === "low") minOf[src.seat] = e.value;
      else maxOf[src.seat] = e.value;
    }
  }
  for (const counts of perTurn.values()) for (let r = 0; r < n; r++) for (let v = 1; v <= MAX_VALUE; v++) held[r][v] = Math.max(held[r][v], counts[r][v]);
  // a remembered end only holds while that animal is still in the hand
  for (let r = 0; r < n; r++) {
    if (minOf[r] !== null && held[r][minOf[r]!] === 0) minOf[r] = null;
    if (maxOf[r] !== null && held[r][maxOf[r]!] === 0) maxOf[r] = null;
  }
  const unaccounted = Array(MAX_VALUE + 1).fill(0);
  const mine = s.hands[seat] ?? [];
  let placed = mine.length;
  for (let v = 1; v <= MAX_VALUE; v++) {
    if (claimed.has(v)) continue;
    let known = mine.filter((x) => x === v).length;
    for (let r = 0; r < n; r++) if (r !== seat) known += held[r][v];
    for (const yv of yard.values()) if (yv === v) known++;
    known = Math.min(COPIES, known);
    unaccounted[v] = COPIES - known;
    placed += known - mine.filter((x) => x === v).length;
  }
  const total = s.hands.reduce((a, h) => a + h.length, 0) + s.yard.filter((v) => v !== null).length;
  return { yard, held, minOf, maxOf, unaccounted, unknown: Math.max(0, total - placed) };
}

type Dist = number[]; // index 1..12

function point(v: number): Dist {
  const d = Array(MAX_VALUE + 1).fill(0);
  d[v] = 1;
  return d;
}

/** Spread over the unaccounted copies; with `end`, weight values by how likely they are to be a hand's smallest/largest of `size` cards. */
function spread(k: Knowledge, end?: { side: "low" | "high"; size: number; atLeast?: number; atMost?: number }): Dist {
  const u = [...k.unaccounted];
  const d = Array(MAX_VALUE + 1).fill(0);
  const U = u.reduce((a, b) => a + b, 0);
  if (U <= 0) return d;
  if (!end) {
    for (let v = 1; v <= MAX_VALUE; v++) d[v] = u[v] / U;
    return d;
  }
  // P(min = v) ≈ (S_v/U)^h − (S_{v+1}/U)^h with S_v = unknown cards ≥ v (mirror for max)
  const h = Math.max(1, end.size);
  const S = (v: number) => {
    let t = 0;
    for (let x = 1; x <= MAX_VALUE; x++) if ((end.side === "low" ? x >= v : x <= v) && x >= (end.atLeast ?? 1) && x <= (end.atMost ?? MAX_VALUE)) t += u[x];
    return t;
  };
  const tot = S(end.side === "low" ? 1 : MAX_VALUE);
  if (tot <= 0) return d;
  let sum = 0;
  for (let v = 1; v <= MAX_VALUE; v++) {
    if (u[v] <= 0 || v < (end.atLeast ?? 1) || v > (end.atMost ?? MAX_VALUE)) continue;
    const a = S(v) / tot;
    const b = (end.side === "low" ? S(v + 1) : S(v - 1)) / tot;
    d[v] = Math.max(0, a ** h - b ** h);
    sum += d[v];
  }
  if (sum > 0) for (let v = 1; v <= MAX_VALUE; v++) d[v] /= sum;
  return d;
}

/** Value distribution of the next card from `src`, as `seat` sees it. */
export function sourceDist(s: GameState, seat: Seat, src: Source, k: Knowledge, level: number): Dist {
  // the cards face up this turn are already placed in `k` (they are in the history)
  if (src.kind === "yard") {
    const known = k.yard.get(src.index);
    return known !== undefined ? point(known) : spread(k);
  }
  const p = peeled(s, src.seat);
  if (src.seat === seat) {
    const hand = s.hands[seat];
    return point(src.kind === "low" ? hand[p.low] : hand[hand.length - 1 - p.high]);
  }
  const k0 = src.kind === "low" ? p.low : p.high;
  const endKnown = src.kind === "low" ? k.minOf[src.seat] : k.maxOf[src.seat];
  const size = (s.hands[src.seat]?.length ?? 0) - p.low - p.high;
  if (k0 === 0) {
    if (endKnown !== null) return point(endKnown);
  } else {
    // we already peeled k0 copies of the target from this end; another copy follows only if they hold more
    const t = s.reveals[0]?.value;
    if (t !== undefined && endKnown === t && k.held[src.seat][t] >= k0 + 1) return point(t);
    if (t !== undefined) {
      const d = Array(MAX_VALUE + 1).fill(0);
      const left = k.unaccounted[t] + Math.max(0, k.held[src.seat][t] - k0);
      d[t] = Math.min(0.85, (left / Math.max(1, k.unknown)) * 2.2);
      return d;
    }
  }
  if (level >= 8) {
    const side = src.kind === "low" ? "low" : "high";
    // known cards in that hand bound its end: its smallest is ≤ any card it holds
    let bound: number | undefined;
    for (let v = 1; v <= MAX_VALUE; v++) if (k.held[src.seat][v] > 0) bound = side === "low" ? (bound ?? v) : v;
    return spread(k, { side, size, ...(bound === undefined ? {} : side === "low" ? { atMost: bound } : { atLeast: bound }) });
  }
  return spread(k);
}

/** Chance that `need` more copies of `v` can be found among the unused sources. */
function chanceRest(s: GameState, seat: Seat, v: number, need: number, used: Source | null, k: Knowledge, usedUnknown = false): number {
  if (need <= 0) return 1;
  let certain = 0;
  let uncertainSlots = 0;
  const shown = s.reveals.map((r) => r.value).filter((x) => x === v).length + (used ? 1 : 0);
  // own hand ends: exact
  const hand = s.hands[seat] ?? [];
  const p = peeled(s, seat);
  const usedOwnLow = used && used.kind === "low" && used.seat === seat ? 1 : 0;
  const usedOwnHigh = used && used.kind === "high" && used.seat === seat ? 1 : 0;
  let lo = p.low + usedOwnLow;
  let hi = hand.length - 1 - p.high - usedOwnHigh;
  while (lo <= hi && hand[lo] === v) {
    certain++;
    lo++;
  }
  while (hi >= lo && hand[hi] === v) {
    certain++;
    hi--;
  }
  for (let r = 0; r < s.seatCount; r++) {
    if (r === seat) continue;
    const pr = peeled(s, r);
    const left = (s.hands[r]?.length ?? 0) - pr.low - pr.high;
    if (left <= 0) continue;
    for (const side of ["low", "high"] as const) {
      if (used && used.kind === side && used.seat === r) continue;
      const kn = side === "low" ? k.minOf[r] : k.maxOf[r];
      const pk = side === "low" ? pr.low : pr.high;
      if (pk === 0 && kn === v) certain += Math.max(1, Math.min(left, k.held[r][v]));
      else if (pk === 0 && kn === null) uncertainSlots++;
    }
  }
  s.yard.forEach((yv, i) => {
    if (yv === null || s.reveals.some((r) => r.src.kind === "yard" && r.src.index === i)) return;
    if (used && used.kind === "yard" && used.index === i) return;
    const known = k.yard.get(i);
    if (known === v) certain++;
    else if (known === undefined) uncertainSlots++;
  });
  certain = Math.min(certain, COPIES - shown);
  if (certain >= need) return 1;
  let rest = need - certain;
  if (rest > uncertainSlots) return 0;
  // an unknown card we assumed to be v uses up one unaccounted copy
  let u = k.unaccounted[v] - (usedUnknown ? 1 : 0);
  let U = Math.max(1, k.unknown - (usedUnknown ? 1 : 0));
  let pr = 1;
  while (rest-- > 0) {
    pr *= Math.max(0, u) / Math.max(1, U);
    u--;
    U--;
  }
  return pr;
}

export interface Candidate {
  src: Source;
  /** chance this flip leads to a trio this turn (weighted) */
  score: number;
}

export function candidates(s: GameState, seat: Seat, level = 10): Candidate[] {
  const k = knowledgeOf(s, seat, level);
  const target = s.reveals[0]?.value;
  const need = COPIES - s.reveals.length;
  // a trio that wins now is worth the most; the 올해의 띠 (2 points) next
  const pts = pointsOf(s, seat);
  const weight = (v: number) => {
    const gain = v === s.lucky ? 2 : 1;
    if (pts + gain >= s.options.target) return LUCKY_WEIGHT * 1.4;
    return v === s.lucky ? LUCKY_WEIGHT : 1;
  };
  const out: Candidate[] = [];
  for (const src of legalSources(s)) {
    const d = sourceDist(s, seat, src, k, level);
    const exact = d.some((x) => x === 1);
    let score = 0;
    if (target !== undefined) score = d[target] * chanceRest(s, seat, target, need - 1, src, k, !exact) * weight(target);
    else for (let v = 1; v <= MAX_VALUE; v++) if (d[v] > 0) score += d[v] * chanceRest(s, seat, v, need - 1, src, k, !exact) * weight(v);
    // tiny nudge: an exact card beats a guess when the chances tie
    if (exact) score += 1e-4;
    out.push({ src, score });
  }
  return out;
}

function gumbel(rng: Rng): number {
  const u = Math.min(1 - 1e-9, Math.max(1e-9, rng()));
  return -Math.log(-Math.log(u));
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const list = candidates(state, seat, level);
  if (list.length === 0) return null;
  if (rng() < randomMoveChance(Math.round(level))) {
    const pick = list[Math.floor(rng() * list.length)];
    return { type: "REVEAL", seat, stage: state.stage, src: pick.src };
  }
  const t = BOT_TEMPERATURE[lvIdx(level)];
  let best = list[0];
  let bestScore = -Infinity;
  for (const c of list) {
    const sc = c.score + t * gumbel(rng);
    if (sc > bestScore) {
      bestScore = sc;
      best = c;
    }
  }
  return { type: "REVEAL", seat, stage: state.stage, src: best.src };
}
