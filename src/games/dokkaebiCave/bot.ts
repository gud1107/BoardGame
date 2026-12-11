import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { caveView, collapseChance, computeRankings, insideSeats, pendingSeats, relicValue, scoreOf, type EngineAction, type GameState, type Seat } from "./engine";

/**
 * 도깨비 동굴 bots — they decide from their own `caveView` only (deck make-up,
 * never its order).
 *
 * Core rule (Lv.3+): one-step look-ahead. Walking back now is worth my pouch
 * plus my share of the path (all of it plus the relics if I'm likely to leave
 * alone). Going deeper risks `collapseChance` of losing the pouch for the
 * expected 💎 share of the next card. Lv.6+ also guess who else walks back
 * (that decides whether the path is shared and who gets the relics) and swing
 * harder when trailing on the last night. Lower levels use a gut-feel pouch
 * threshold.
 */

type Rng = () => number;

/** Extra courage (gems) per level Lv.3..10, tuned by self-play best-response sweeps (rulebook §6). */
export const BOT_NERVE = { base: [0.3, 0.5, 0.7, 0.8, 0.9, 0.9, 1.0, 1.0] };

/** Rough chance another inside player walks back now (same myopic rule, no look at me). */
function guessLeave(v: GameState, seat: Seat, p: number, share: number): number {
  const pouch = v.pouch[seat];
  const risk = p * (pouch + (v.talisman[seat] ? -pouch / 2 : 0));
  const gain = (1 - p) * share;
  const x = (risk - gain) / Math.max(1.5, share);
  return Math.min(0.95, Math.max(0.05, 1 / (1 + Math.exp(-2.2 * x))));
}

/** Expected 💎 per player from the next card (gem cards only; floor ignored). */
function expectedShare(v: GameState, inside: number): number {
  if (v.deck.length === 0) return 0;
  const gems = v.deck.reduce((a, c) => a + (c.kind === "gem" ? c.v : 0), 0);
  return gems / v.deck.length / Math.max(1, inside);
}

export function decideDeeper(state: GameState, seat: Seat, level: number, rng: Rng = Math.random, bias = 0): boolean {
  const v = state.viewer === seat ? state : caveView(state, seat);
  const inside = insideSeats(v);
  const n = inside.length;
  const pouch = v.pouch[seat];
  const p = collapseChance(v);
  if (v.deck.length === 0) return false;

  // Lv.1–2: gut feel — a pouch threshold drawn fresh each time, risk ignored most of the time
  if (level <= 2) {
    const threshold = 4 + rng() * (level === 1 ? 24 : 18);
    if (level === 2 && p > 0.3 && rng() < 0.5) return false;
    return pouch < threshold && rng() > 0.08;
  }

  const share = expectedShare(v, n);
  const relicsOnPath = v.pathRelics.reduce((a, r) => a + relicValue(r), 0);
  const others = inside.filter((i) => i !== seat);

  // who else walks back now?
  let pAlone: number;
  let expOthers: number;
  if (level >= 6) {
    const qs = others.map((o) => guessLeave(v, o, p, share));
    pAlone = qs.reduce((a, q) => a * (1 - q), 1);
    expOthers = qs.reduce((a, q) => a + q, 0);
  } else {
    pAlone = others.length === 0 ? 1 : 0.35;
    expOthers = others.length * 0.4;
  }
  // leavers including me, given I'm not alone
  const crowd = 1 + (pAlone < 1 ? expOthers / (1 - pAlone) : 0);
  const pathShareIfShared = v.pathGems / Math.max(2, crowd);
  const leaveNow = pouch + pAlone * (v.pathGems + relicsOnPath) + (1 - pAlone) * pathShareIfShared;

  // bust outcome: 🧧 keeps half (and the talisman is gone — worth a few gems while nights remain)
  const nightsLeft = v.options.nights - v.night;
  const talismanWorth = 2 + nightsLeft * 1.5;
  const bustValue = v.talisman[seat] && pouch > 0 ? Math.floor(pouch / 2) - talismanWorth : 0;

  // going on keeps the leave option for later, plus a bit of option value for going deeper still
  const option = level >= 6 ? share * 0.35 * (1 - p) : share * 0.15;
  const goValue = (1 - p) * (leaveNow + share + option) + p * bustValue;

  let margin = goValue - leaveNow;

  // last night: trailing → swing, leading → bank
  if (level >= 6 && nightsLeft === 0) {
    const ranks = computeRankings(v);
    const mine = scoreOf(v, seat) + pouch;
    const best = Math.max(...ranks.filter((r) => r.seat !== seat).map((r) => r.score + (v.status[r.seat] === "inside" ? v.pouch[r.seat] : 0)));
    const gap = mine - best;
    if (gap < 0 && -gap > pouch * 0.5) margin += Math.min(4, -gap * 0.15);
    else if (gap > 0) margin -= Math.min(3, gap * 0.1);
  }

  // high levels keep a little randomness too: the best nerve depends on the table, so being readable loses
  const noise = (10 - level) * 0.6 + 0.8;
  margin += (rng() - 0.5) * noise + BOT_NERVE.base[Math.min(10, Math.max(3, level)) - 3] + bias;
  return margin > 0;
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const stage = state.stage;
  if (state.phase === "choose") return { type: "CHOOSE", seat, stage, deeper: decideDeeper(state, seat, level, rng) };
  if (state.phase === "review") return { type: "READY", seat, stage };
  return null;
}
