import { bestBrew, bestBuy, canBrew, pendingSeats, planStep, planToAction, purgeTarget, type AlchemyState, type EngineAction, type SeatIndex } from "./engine";

/**
 * 연금술 공방 bots. Strong levels follow the shared turn plan (`planStep`:
 * brew the best set of orders → melt junk → buy the best-value cards → end).
 * Low levels brew the first order they can instead of the best set, often
 * skip melting, and buy a random affordable card instead of the best one.
 */

type Rng = () => number;

export function chooseBotAction(state: AlchemyState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  if (lv >= 8) return planToAction(state, seat, planStep(state, seat));
  const sloppy = (8 - lv) / 9; // Lv1 0.78 … Lv7 0.11
  // brew: the best set, or (sloppy) just the first order that fits
  if (bestBrew(state.pool, state.orders)) {
    if (rng() < sloppy * 0.6) {
      const slot = state.orders.findIndex((o) => canBrew(state.pool, o));
      return { type: "brew", seat, step: state.step, slot };
    }
    return planToAction(state, seat, { type: "brew", slot: bestBrew(state.pool, state.orders)!.slot });
  }
  if (state.pool.purge > 0 && rng() > sloppy * 0.8) {
    const t = purgeTarget(state, seat);
    if (t) return { type: "purge", seat, step: state.step, cardId: t.id };
  }
  const buy = bestBuy(state, seat, rng() < sloppy ? (opts) => opts[Math.floor(rng() * opts.length)] : undefined);
  if (buy && !(lv <= 2 && state.pool.buys < 2 && rng() < 0.5)) return { type: "buy", seat, step: state.step, ...buy };
  return { type: "end", seat, step: state.step };
}
