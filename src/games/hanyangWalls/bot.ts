import { cellMap, legalSpots, pendingSeats, scoreMoves, type EngineAction, type HanyangState, type SeatIndex } from "./engine";

/**
 * 한양 성곽 잇기 bots. Every level scores all legal moves with the shared
 * projection (`scoreMoves`: banked points + expected payouts of open
 * features + banners in hand, against the field) and then plays the best
 * one — with noise that shrinks as the level rises. Lv.1–2 often just lay
 * a random tile that fits and rarely plant banners.
 */

type Rng = () => number;

export function chooseBotAction(state: HanyangState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  const hand = state.hands[seat];
  if (lv <= 2 && rng() < (lv === 1 ? 0.6 : 0.35)) {
    const cells = cellMap(state.board);
    const options = hand.flatMap((kind, hi) => legalSpots(state.board, kind, cells).map((sp) => ({ hi, sp })));
    if (options.length) {
      const pick = options[Math.floor(rng() * options.length)];
      return { type: "place", seat, step: state.step, hand: pick.hi, x: pick.sp.x, y: pick.sp.y, rot: pick.sp.rot, banner: null };
    }
  }
  const moves = scoreMoves(state, seat);
  if (!moves.length) return { type: "timeout", seat, step: state.step };
  // noise in points: Lv1 ≈ 5.4 … Lv8 ≈ 0.6, Lv9+ none
  const noise = lv >= 9 ? 0 : (9 - lv) * 0.75;
  let best = moves[0];
  let bestV = -Infinity;
  for (const m of moves) {
    const v = m.v + (noise ? (rng() - 0.5) * 2 * noise : 0) - (lv <= 3 && m.banner !== null ? 2 : 0);
    if (v > bestV) {
      bestV = v;
      best = m;
    }
  }
  return { type: "place", seat, step: state.step, hand: best.hand, x: best.x, y: best.y, rot: best.rot, banner: best.banner };
}
