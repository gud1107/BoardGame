import { lookaheadFor, pendingSeats, permitCostFor, searchBuilds, type CityState, type EngineAction, type SeatIndex } from "./engine";

/**
 * 주사위 도시계획 bots. Every level searches every legal build; levels differ
 * in how far they look ahead (room to grow), whether they chase public goals,
 * when they spend 🔧 permits, and how much noise blurs their judgement.
 * Lv.1 builds almost at random; Lv.10 plays the search straight.
 */

type Rng = () => number;

export function chooseBotAction(state: CityState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  const look = lookaheadFor(state) * (lv >= 7 ? 1 : lv >= 4 ? 0.6 : 0.2);
  const permitCost = lv >= 4 ? permitCostFor(state, seat) + (10 - lv) * 0.25 : lv >= 2 ? 3 : -1;
  const cands = searchBuilds(state, seat, { lookahead: look, permitCost, goalWeight: lv >= 6 ? 1 : lv >= 3 ? 0.5 : 0.2 });
  if (!cands.length) return null;
  if (lv <= 2 && rng() < (lv === 1 ? 0.6 : 0.35)) {
    return { type: "build", seat, step: state.step, picks: cands[Math.floor(rng() * cands.length)].picks };
  }
  const noise = (10 - lv) * 1.0;
  let best = cands[0];
  let bestU = -Infinity;
  for (const c of cands) {
    const u = c.value + (noise ? (rng() - 0.5) * noise : 0);
    if (u > bestU) {
      bestU = u;
      best = c;
    }
  }
  return { type: "build", seat, step: state.step, picks: best.picks };
}
