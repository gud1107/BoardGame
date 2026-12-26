import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { enact, pendingSeats, veilView, type EngineAction, type GameState, type Seat, type Side } from "./engine";
import { CREEDS, creedOf, societyOf } from "./society";

/**
 * 무지의 장막 bots (rulebook §8) — they act from their own `veilView` only.
 *
 * A bot picks a creed at random, then weighs each bill by what it does to
 * (a) its expected income over the classes its hint still allows, compared with
 * what everyone else would get, and (b) its creed's condition now and, a little,
 * in later generations (laws stay). Under the thick veil (a) cancels out, so the
 * creed alone decides — and as the veil thins, self-interest creeps in. Exactly
 * the drift the game is about.
 */

type Rng = () => number;

/** Judgement noise (Gumbel scale, in points), index = level − 1. */
export const VOTE_NOISE = [4, 3.2, 2.5, 1.9, 1.4, 1, 0.7, 0.45, 0.25, 0.1];
/** From this level on a bot sees a revolution coming. */
export const REVOLT_SIGHT_LEVEL = 4;
/** A voice token is worth 1 point unspent, so shout only when the bill matters this much. */
export const LOUD_AT = 3.5;

const lvIdx = (level: number) => Math.max(0, Math.min(9, Math.round(level) - 1));

function gumbel(rng: Rng): number {
  return -Math.log(-Math.log(Math.max(1e-9, Math.min(1 - 1e-9, rng()))));
}

/** Expected points for `seat` this generation (relative to the others) if `laws` were in force. */
export function lawValue(v: GameState, seat: Seat, laws: number[], level: number): number {
  const s = societyOf(v.comp, laws, v.era);
  const income = level >= REVOLT_SIGHT_LEVEL ? s.income : s.before;
  const n = v.seatCount;
  const total = income.reduce((a, x, c) => a + x * v.comp[c], 0);
  const hint = v.hints[seat] ?? [];
  const weight = hint.reduce((a, c) => a + v.comp[c], 0) || 1;
  const self = hint.reduce((a, c) => a + (v.comp[c] / weight) * (income[c] - (total - income[c]) / (n - 1)), 0);
  const creed = v.creeds[seat];
  if (creed < 0) return self;
  const left = v.options.generations - v.gen - 1;
  const c = creedOf(creed);
  const later = Math.min(2, left) * 0.35 * (c.met(societyOf(v.comp, laws, 0)) ? c.points : 0);
  return self + (c.met(s) ? c.points : 0) + later;
}

/** How much better (+) or worse (−) this seat is if each bill passes, averaged over the other bill's fate. */
export function billValues(v: GameState, seat: Seat, level: number): [number, number] {
  const value = (a: boolean, b: boolean) =>
    lawValue(
      v,
      seat,
      enact(
        v.laws,
        v.bills.filter((_, i) => (i === 0 ? a : b)),
      ).laws,
      level,
    );
  const nn = value(false, false);
  const yn = value(true, false);
  const ny = value(false, true);
  const yy = value(true, true);
  return [(yn - nn + yy - ny) / 2, (ny - nn + yy - yn) / 2];
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const v = state.viewer === seat ? state : veilView(state, seat);
  if (v.phase === "creed") return { type: "CREED", seat, stage: v.stage, creed: Math.floor(rng() * CREEDS.length) };
  const noise = VOTE_NOISE[lvIdx(level)];
  const values = billValues(v, seat, level).map((x) => x + noise * (gumbel(rng) - gumbel(rng))) as [number, number];
  const sides = values.map((x): Side => (x === 0 ? 0 : x > 0 ? 1 : -1)) as [Side, Side];
  const strong: 0 | 1 = Math.abs(values[0]) >= Math.abs(values[1]) ? 0 : 1;
  const loud = v.voices[seat] > 0 && Math.abs(values[strong]) >= LOUD_AT ? strong : -1;
  return { type: "VOTE", seat, stage: v.stage, sides, loud };
}
