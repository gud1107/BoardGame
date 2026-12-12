import { pendingSeats, planToAction, ringDist, scorePlans, TOWN_COUNT, type EngineAction, type PeddlerState, type SeatIndex } from "./engine";

/**
 * 보부상 장돌림 bots. Every level scores the sensible plans with the shared
 * judgement (`scorePlans`: fame from sales + value of the buys + how well
 * placed the cargo still in the deck is) and plays the best one — with noise
 * that shrinks as the level rises. Lv.1–2 often just wander to a random
 * reachable town and sell whatever sells there, buying nothing clever.
 */

type Rng = () => number;

export function chooseBotAction(state: PeddlerState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  const plans = scorePlans(state, seat);
  if (!plans.length) return { type: "timeout", seat, step: state.step };
  if (lv <= 2 && rng() < (lv === 1 ? 0.55 : 0.3)) {
    const from = state.towns[seat];
    const near = plans.filter((p) => p.trash === null && ringDist(from, p.dest) <= 1 + Math.floor(rng() * TOWN_COUNT));
    const p = near[Math.floor(rng() * near.length)] ?? plans[0];
    return planToAction(state, seat, { ...p, buy: rng() < 0.5 ? p.buy.slice(0, 1) : p.buy });
  }
  // noise in points: Lv1 ≈ 4.8 … Lv8 ≈ 0.6, Lv9+ none
  const noise = lv >= 9 ? 0 : (9 - lv) * 0.6;
  let best = plans[0];
  let bestV = -Infinity;
  for (const p of plans) {
    const v = p.v + (noise ? (rng() - 0.5) * 2 * noise : 0) - (lv <= 3 && p.trash !== null ? 1.5 : 0);
    if (v > bestV) {
      bestV = v;
      best = p;
    }
  }
  return planToAction(state, seat, best);
}
