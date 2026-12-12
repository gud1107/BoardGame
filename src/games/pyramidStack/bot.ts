import { pickByLevel, type ScoredCandidate } from "@/games/shared/bot/botDifficulty";
import {
  ABOVE,
  BELOW,
  CELLS,
  LEVEL_OFF,
  LV,
  TOP,
  allShapes,
  colorOf,
  currentActor,
  openTurn,
  shapesOf,
  type Color,
  type EngineAction,
  type PyramidState,
  type RuleSet,
  type SeatIndex,
} from "./engine";

/**
 * 피라미드 쌓기 bots (rulebook §10).
 *
 * Every root candidate is a WHOLE turn — the ball (place or raise) plus the
 * balls taken back if it completes a shape — searched with negamax
 * alpha-beta on a compact Int8Array board. Budgets are NODE counts, not
 * wall-clock time, so self-play is reproducible on any machine.
 *
 * Evaluation (side to move): reserve difference × 100 (balls are the whole
 * game: whoever runs out first loses, and the top goes to whoever still has
 * balls), + shapes one ball short with a supported hole (mine: I complete it
 * next; the rival's: I must block), + my raisable balls (a raise saves one).
 *
 * - Lv.1-3: depth 1 (one look), the shared `pickByLevel` mistake curve.
 * - Lv.4-5: depth 2 — sees the rival's square reply.
 * - Lv.6-7: depth 3 · Lv.8: depth 4 · Lv.9-10: depth 5-6 with bigger budgets.
 *
 * Bots always accept a takeback (friendly) and never offer one.
 */

type Rng = () => number;

interface Spec {
  depth: number;
  nodes: number;
  /** weight of the threat/mobility terms (low levels are greedier) */
  feel: number;
}

export function levelSpec(level: number): Spec {
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  const table: Record<number, Spec> = {
    1: { depth: 1, nodes: 2_000, feel: 0 },
    2: { depth: 1, nodes: 2_000, feel: 0.4 },
    3: { depth: 1, nodes: 2_000, feel: 1 },
    4: { depth: 2, nodes: 8_000, feel: 1 },
    5: { depth: 2, nodes: 15_000, feel: 1 },
    6: { depth: 3, nodes: 25_000, feel: 1 },
    7: { depth: 3, nodes: 40_000, feel: 1 },
    8: { depth: 4, nodes: 60_000, feel: 1 },
    9: { depth: 5, nodes: 110_000, feel: 1 },
    10: { depth: 6, nodes: 170_000, feel: 1 },
  };
  return table[lv];
}

// ───────────────────────── compact board ─────────────────────────

const WIN = 100_000;

/** board + reserves by COLOUR (index 1/2) + colour to move */
interface Pos {
  b: Int8Array;
  r: [number, number, number];
  t: Color;
  /** winner colour once the game is over */
  w: 0 | Color;
}
/** a whole turn: from = -1 for a placement; `rem` = balls taken back */
export interface Turn {
  from: number;
  to: number;
  rem: number[];
}

const sup = (b: Int8Array, c: number) => {
  const d = BELOW[c];
  return d.length === 0 || (b[d[0]] !== 0 && b[d[1]] !== 0 && b[d[2]] !== 0 && b[d[3]] !== 0);
};
const free = (b: Int8Array, c: number) => {
  const a = ABOVE[c];
  for (let k = 0; k < a.length; k++) if (b[a[k]] !== 0) return false;
  return true;
};
function freeOwn(b: Int8Array, t: Color): number[] {
  const o: number[] = [];
  for (let c = 0; c < CELLS; c++) if (b[c] === t && free(b, c)) o.push(c);
  return o;
}
const completes = (b: Int8Array, c: number, t: Color, rule: RuleSet) => shapesOf(rule)[c].some((s) => s.every((x) => b[x] === t));

function bases(p: Pos): Turn[] {
  const { b, t } = p;
  const out: Turn[] = [];
  if (p.r[t] > 0) for (let c = 0; c < CELLS; c++) if (b[c] === 0 && sup(b, c)) out.push({ from: -1, to: c, rem: [] });
  for (let c = 0; c < TOP; c++) {
    if (b[c] !== t || !free(b, c)) continue;
    b[c] = 0;
    for (let j = LEVEL_OFF[LV[c] + 1]; j < CELLS; j++) if (b[j] === 0 && sup(b, j)) out.push({ from: c, to: j, rem: [] });
    b[c] = t;
  }
  return out;
}

/** removal sets after a shape (already applied ball): 1 or 2 balls; `already` = taken back so far this turn */
function removals(b: Int8Array, t: Color, already: number, withNone: boolean): number[][] {
  const out: number[][] = withNone ? [[]] : [];
  if (already >= 2) return out;
  const seen = new Set<number>();
  for (const a of freeOwn(b, t)) {
    out.push([a]);
    if (already + 1 >= 2) continue;
    b[a] = 0;
    for (const d of freeOwn(b, t)) {
      const k = a < d ? a * 32 + d : d * 32 + a;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push([a, d]);
    }
    b[a] = t;
  }
  return out;
}

function turnsOf(p: Pos, rule: RuleSet): Turn[] {
  const out: Turn[] = [];
  for (const m of bases(p)) {
    const { b, t } = p;
    if (m.from >= 0) b[m.from] = 0;
    b[m.to] = t;
    if (m.to !== TOP && completes(b, m.to, t, rule)) for (const rem of removals(b, t, 0, false)) out.push({ from: m.from, to: m.to, rem });
    else out.push(m);
    b[m.to] = 0;
    if (m.from >= 0) b[m.from] = t;
  }
  return out;
}

function finishTurn(q: Pos) {
  const t = q.t;
  const n: Color = t === 1 ? 2 : 1;
  if (q.b[TOP] !== 0 || q.r[n] === 0) q.w = t;
  q.t = n;
}
function play(p: Pos, m: Turn): Pos {
  const q: Pos = { b: p.b.slice(), r: [0, p.r[1], p.r[2]], t: p.t, w: 0 };
  if (m.from >= 0) q.b[m.from] = 0;
  else q.r[q.t]--;
  q.b[m.to] = q.t;
  for (const x of m.rem) {
    q.b[x] = 0;
    q.r[q.t]++;
  }
  finishTurn(q);
  return q;
}

function evaluate(p: Pos, shapes: readonly (readonly number[])[], feel: number): number {
  if (p.w) return p.w === p.t ? WIN : -WIN;
  const me = p.t;
  const op: Color = me === 1 ? 2 : 1;
  const b = p.b;
  const v = (p.r[me] - p.r[op]) * 100;
  if (feel === 0) return v;
  let th = 0;
  for (const s of shapes) {
    let a = 0;
    let c = 0;
    let hole = -1;
    let holes = 0;
    for (let k = 0; k < s.length; k++) {
      const x = b[s[k]];
      if (x === me) a++;
      else if (x === op) c++;
      else {
        holes++;
        hole = s[k];
      }
    }
    if (holes === 1 && sup(b, hole)) {
      if (a === s.length - 1) th += 45;
      else if (c === s.length - 1) th -= 22;
    }
  }
  // raisable balls of each side: a raise saves a ball
  let mob = 0;
  for (let c = 0; c < TOP; c++) {
    const x = b[c];
    if (x === 0 || !free(b, c)) continue;
    b[c] = 0;
    let ok = false;
    for (let j = LEVEL_OFF[LV[c] + 1]; j < CELLS && !ok; j++) if (b[j] === 0 && sup(b, j)) ok = true;
    b[c] = x;
    if (ok) mob += x === me ? 7 : -5;
  }
  return v + (th + mob) * feel;
}

class Budget extends Error {}

/** Scores every root turn (best first) — exact within a margin of the best, bounds below it. */
function searchTurns(p: Pos, roots: Turn[], rule: RuleSet, spec: Spec, rng: Rng): ScoredCandidate<Turn>[] {
  const shapes = allShapes(rule);
  let nodes = 0;
  const order = (list: Turn[]) => list.sort((x, y) => y.rem.length - x.rem.length || (y.from >= 0 ? 1 : 0) - (x.from >= 0 ? 1 : 0) || LV[y.to] - LV[x.to]);
  const nm = (q: Pos, d: number, al: number, be: number, ply: number): number => {
    if (q.w) return q.w === q.t ? WIN - ply : -(WIN - ply);
    if (++nodes > spec.nodes) throw new Budget();
    if (d === 0) return evaluate(q, shapes, spec.feel);
    const list = order(turnsOf(q, rule));
    if (!list.length) return -(WIN - ply);
    let bv = -Infinity;
    for (const m of list) {
      const v = -nm(play(q, m), d - 1, -be, -al, ply + 1);
      if (v > bv) bv = v;
      if (v > al) al = v;
      if (al >= be) break;
    }
    return bv;
  };
  // shuffle then order: equal scores keep a seeded variety between games
  let cur = roots.slice();
  for (let i = cur.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cur[i], cur[j]] = [cur[j], cur[i]];
  }
  cur = order(cur);
  let scored: ScoredCandidate<Turn>[] = cur.map((m) => ({ move: m, score: -evaluate(play(p, m), shapes, spec.feel) }));
  scored.sort((a, z) => z.score - a.score);
  if (spec.depth <= 1) return scored;
  const MARGIN = 60;
  for (let d = 2; d <= spec.depth; d++) {
    try {
      const next: ScoredCandidate<Turn>[] = [];
      let best = -Infinity;
      for (const { move } of scored) {
        const floor = best === -Infinity ? -Infinity : best - MARGIN;
        const v = -nm(play(p, move), d - 1, -Infinity, -floor, 1);
        next.push({ move, score: v });
        if (v > best) best = v;
      }
      next.sort((a, z) => z.score - a.score);
      scored = next;
      if (Math.abs(best) > WIN / 2) break;
    } catch (e) {
      if (e instanceof Budget) break;
      throw e;
    }
  }
  return scored;
}

function toPos(s: PyramidState): Pos {
  const b = Int8Array.from(s.board);
  const lightSeat = s.light;
  const r: [number, number, number] = [0, s.reserve[lightSeat], s.reserve[1 - lightSeat]];
  return { b, r, t: colorOf(s, s.turn), w: 0 };
}

/** Whole-turn candidates for the seat on turn, scored by a bot of `level` (best first). */
export function scoredTurns(s: PyramidState, level: number, rng: Rng = Math.random): ScoredCandidate<Turn>[] {
  const spec = levelSpec(level);
  const rule = s.options.rule;
  const p = toPos(s);
  if (s.stage === "remove") {
    const open = openTurn(s)!;
    const opts = removals(p.b, p.t, open.removed.length, true).map((rem) => ({ from: -2, to: -2, rem }));
    // evaluate each finishing choice from the rival's side
    return searchRemove(p, opts, rule, spec, rng);
  }
  return searchTurns(p, turnsOf(p, rule), rule, spec, rng);
}

function searchRemove(p: Pos, opts: Turn[], rule: RuleSet, spec: Spec, rng: Rng): ScoredCandidate<Turn>[] {
  // a removal-only turn: apply the removals, finish; reuse the root search by wrapping `play`
  const shapes = allShapes(rule);
  const out: ScoredCandidate<Turn>[] = [];
  for (const m of opts) {
    const q: Pos = { b: p.b.slice(), r: [0, p.r[1], p.r[2]], t: p.t, w: 0 };
    for (const x of m.rem) {
      q.b[x] = 0;
      q.r[q.t]++;
    }
    finishTurn(q);
    let v: number;
    if (q.w) v = q.w === p.t ? WIN : -WIN;
    else if (spec.depth <= 1) v = -evaluate(q, shapes, spec.feel);
    else {
      const replies = turnsOf(q, rule);
      const sub = searchTurns(q, replies, rule, { ...spec, depth: spec.depth - 1, nodes: Math.floor(spec.nodes / Math.max(1, opts.length)) }, rng);
      v = sub.length ? -sub[0].score : WIN;
    }
    out.push({ move: m, score: v });
  }
  return out.sort((a, z) => z.score - a.score);
}

function firstAction(s: PyramidState, seat: SeatIndex, m: Turn): EngineAction {
  const step = s.step;
  if (s.stage === "remove") return m.rem.length ? { type: "remove", seat, step, cell: m.rem[0] } : { type: "done", seat, step };
  return m.from >= 0 ? { type: "raise", seat, step, from: m.from, to: m.to } : { type: "place", seat, step, cell: m.to };
}

export function chooseBotAction(state: PyramidState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  const actor = currentActor(state);
  if (actor === null || actor !== seat) return null;
  if (state.offer) return { type: "respond", seat, step: state.step, accept: true };
  const cands = scoredTurns(state, level, rng);
  if (!cands.length) return null;
  // board order (not score order) so a level's "random mistake" isn't biased toward the best turn
  const byBoard = [...cands].sort((x, y) => x.move.to - y.move.to || x.move.from - y.move.from || x.move.rem.join().localeCompare(y.move.rem.join()));
  return firstAction(state, seat, pickByLevel(byBoard, level, rng));
}

/** 💡 추천 — what a Lv.8 bot would do here (deterministic), as the first action + the whole turn. */
export function hintTurn(state: PyramidState): Turn | null {
  if (state.phase !== "play" || state.offer) return null;
  const cands = scoredTurns(state, 8, () => 0.5);
  return cands[0]?.move ?? null;
}

