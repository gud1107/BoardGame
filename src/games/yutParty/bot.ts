import { planMoves, rankMoves, type EngineAction, type SeatIndex, type Weights, type YutState } from "./engine";

/**
 * 윷판 대소동 bots. Throwing is luck, so a level is about how a bot spends
 * its results: Lv.1 mostly moves whatever, mid levels chase captures and
 * stacks, Lv.7+ also weigh how likely a rival is to land on them next turn.
 * Noise shrinks with level; Lv.10 plays `moveValue` straight.
 */

type Rng = () => number;

export function botWeights(level: number): Weights {
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  return {
    risk: lv >= 7 ? 1 : lv >= 4 ? 0.55 : 0.12,
    capture: lv >= 3 ? 1 : 0.5,
    stack: lv >= 5 ? 1 : 0.3,
  };
}

export function chooseBotAction(state: YutState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  if (state.phase === "gameOver" || state.turn !== seat) return null;
  if (state.phase === "throw") return { type: "throw", seat, step: state.step };
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  // Lv.8+ plan the whole turn (every order of spending the pooled results); below that, one move at a time
  const ranked = lv >= 8 ? planMoves(state, botWeights(lv), lv >= 10 ? 3 : 2) : rankMoves(state, botWeights(lv));
  if (!ranked.length) return { type: "timeout", seat, step: state.step };
  let pick = ranked[0];
  if (lv <= 2 && rng() < (lv === 1 ? 0.6 : 0.35)) pick = ranked[Math.floor(rng() * ranked.length)];
  else {
    const noise = (10 - lv) * 0.9;
    let best = -Infinity;
    for (const r of ranked) {
      const u = r.value + (noise ? (rng() - 0.5) * noise : 0);
      if (u > best) {
        best = u;
        pick = r;
      }
    }
  }
  return { type: "move", seat, step: state.step, value: pick.sim.value, unit: pick.sim.unit };
}
