import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { COPIES, heldValues, isHiddenNumber, levelOf, pendingSeats, publicValue, revealedCount, sealView, soloValues, type EngineAction, type GameState, type Seat, type Stone } from "./engine";

/**
 * 봉인 해제단 bots — they reason from their own `sealView` only (own row +
 * public table), never the hidden numbers.
 *
 * For every hidden stone in a teammate's row the bot builds a rough
 * distribution over its number:
 *  - copies still unaccounted for (4 − revealed − in my row − shown clues);
 *  - the row is sorted, so the nearest public stones on each side bound it and
 *    its position between them suggests a value (Lv.4+);
 *  - ↑/↓ marks from earlier misses (all levels);
 *  - "still holds" notes from teammates' misses (Lv.7+);
 *  - the chance it is a ☠ curse stone (Lv.7+ avoid it).
 * Then it names the (stone, number I hold) with the best hit chance, with
 * level-scaled noise. A 단독 해제 is always taken when available (Lv.3+).
 */

type Rng = () => number;

/** Gumbel-noise temperature per level (index = level − 1): lower = sharper picks. */
export const BOT_TEMPERATURE = [0.9, 0.6, 0.4, 0.28, 0.18, 0.12, 0.08, 0.05, 0.025, 0.01];

export interface Candidate {
  target: Seat;
  index: number;
  value: number;
  hit: number;
  curse: number;
}

interface Info {
  /** use the nearest public stones as bounds + positional guess */
  anchors: boolean;
  claims: boolean;
  curseAware: boolean;
}

function infoFor(level: number): Info {
  return { anchors: level >= 4, claims: level >= 7, curseAware: level >= 7 };
}

/** Hit/curse chances for every legal guess `seat` could make now. */
export function candidates(state: GameState, seat: Seat, level = 10): Candidate[] {
  const v = state.viewer === seat ? state : sealView(state, seat);
  const info = infoFor(level);
  const lv = levelOf(v);
  const max = lv.maxValue;
  const mine = heldValues(v, seat);
  if (mine.length === 0) return [];

  // copies of each number nobody has accounted for publicly or in my row
  const avail: number[] = Array(max + 2).fill(0);
  for (let n = 1; n <= max; n++) avail[n] = COPIES - revealedCount(v, n);
  for (const st of v.rows[seat]) if (isHiddenNumber(st)) avail[st.v]--;
  let unknownStones = 0;
  for (let r = 0; r < v.seatCount; r++) {
    if (r === seat) continue;
    for (const st of v.rows[r]) {
      if (st.revealed) continue;
      if (st.known) avail[st.v]--;
      else unknownStones++;
    }
  }
  const cursedLeft = lv.cursed - v.rows.reduce((a, row) => a + row.filter((st) => st.revealed && st.cursed).length, 0) - v.rows[seat].filter((st) => st.cursed && !st.revealed).length;
  const pCurseBase = unknownStones > 0 ? Math.max(0, cursedLeft) / unknownStones : 0;

  const out: Candidate[] = [];
  for (let r = 0; r < v.seatCount; r++) {
    if (r === seat) continue;
    const row = v.rows[r];
    for (let i = 0; i < row.length; i++) {
      const st = row[i];
      if (st.revealed) continue;
      if (st.known) {
        if (mine.includes(st.v)) out.push({ target: r, index: i, value: st.v, hit: 1, curse: 0 });
        continue;
      }
      const dist = stoneDistribution(row, i, st, avail, max, info, info.claims ? v.claims[r] : []);
      if (!dist) continue;
      // a curse stone needs a half-value gap inside the bounds
      const pCurse = pCurseBase > 0 && dist.lowEdge < dist.highEdge ? pCurseBase : 0;
      for (const value of mine) {
        const p = (dist.w[value] ?? 0) / dist.total;
        out.push({ target: r, index: i, value, hit: p * (1 - pCurse), curse: pCurse });
      }
    }
  }
  return out;
}

function stoneDistribution(row: Stone[], i: number, st: Stone, avail: number[], max: number, info: Info, claims: number[]): { w: number[]; total: number; lowEdge: number; highEdge: number } | null {
  let lowEdge = 0.5;
  let highEdge = max + 0.5;
  let ja = -1;
  let jb = row.length;
  if (info.anchors) {
    for (let j = i - 1; j >= 0; j--) {
      const pv = publicValue(row[j]);
      if (pv !== null) {
        lowEdge = pv;
        ja = j;
        break;
      }
    }
    for (let j = i + 1; j < row.length; j++) {
      const pv = publicValue(row[j]);
      if (pv !== null) {
        highEdge = pv;
        jb = j;
        break;
      }
    }
  }
  const lo = Math.max(Math.ceil(lowEdge), st.lo + 1);
  const hi = Math.min(Math.floor(highEdge), st.hi - 1);
  const w: number[] = Array(max + 2).fill(0);
  let total = 0;
  const m = jb - ja - 1;
  const pos = i - ja;
  const expected = lowEdge + ((highEdge - lowEdge) * pos) / (m + 1);
  const sigma = Math.max(0.9, ((highEdge - lowEdge) / (m + 1)) * 1.4);
  const inRange = claims.filter((c) => c >= lo && c <= hi);
  for (let n = Math.max(1, lo); n <= Math.min(max, hi); n++) {
    if (avail[n] <= 0) continue;
    let x = avail[n];
    if (info.anchors) x *= Math.exp(-((n - expected) ** 2) / (2 * sigma * sigma));
    if (inRange.includes(n)) x *= 1 + 2 / Math.max(1, m);
    w[n] = x;
    total += x;
  }
  if (total <= 0) return null;
  return { w, total, lowEdge, highEdge };
}

function gumbel(rng: Rng): number {
  const u = Math.min(1 - 1e-9, Math.max(1e-9, rng()));
  return -Math.log(-Math.log(u));
}

export function chooseGuess(state: GameState, seat: Seat, level: number, rng: Rng = Math.random): Candidate | null {
  const list = candidates(state, seat, level);
  if (list.length === 0) return null;
  const info = infoFor(level);
  const t = BOT_TEMPERATURE[Math.min(10, Math.max(1, Math.round(level))) - 1];
  let best: Candidate | null = null;
  let bestScore = -Infinity;
  for (const c of list) {
    const base = c.hit - (info.curseAware ? c.curse * 1.5 : 0);
    const score = base + t * gumbel(rng);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const v = state.viewer === seat ? state : sealView(state, seat);
  const stage = state.stage;
  const solo = soloValues(v, seat);
  if (solo.length > 0 && (level >= 3 || rng() < 0.5)) return { type: "SOLO", seat, stage, value: solo[0] };
  const g = chooseGuess(v, seat, level, rng);
  if (g) return { type: "GUESS", seat, stage, target: g.target, index: g.index, value: g.value };
  if (solo.length > 0) return { type: "SOLO", seat, stage, value: solo[0] };
  // nothing looked possible (inconsistent table) — any legal guess beats stalling the turn
  const value = heldValues(v, seat)[0];
  if (value === undefined) return null;
  for (let r = 0; r < v.seatCount; r++) {
    if (r === seat) continue;
    const index = v.rows[r].findIndex((st) => !st.revealed);
    if (index >= 0) return { type: "GUESS", seat, stage, target: r, index, value };
  }
  return null;
}
