import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { DEFAULT_WEIGHTS, pendingSeats, planProgram, programChoices, REGISTERS, roboView, simulateMine, type EngineAction, type GameState, type PlanWeights, type Seat } from "./engine";

/**
 * 로봇청소기 대소동 bots — they decide from their own `roboView` only (my hand,
 * the public board; never others' hands or programs).
 *
 * Every candidate program is simulated with the real engine while the other
 * robots stand still, then scored by `evaluatePlan`: dust banked this round,
 * dust in the bin (worth less near the end), distance home × how full the bin
 * is, distance to the nearest dust, falls, sock tangles.
 *
 * Lv.1–2 pick among a few random programs (Lv.1 doesn't even mind the stairs),
 * Lv.3–5 search a sample with noise, Lv.6–8 search every distinct program,
 * Lv.7+ avoid standing at a stairs edge with a robot behind, Lv.9–10 also
 * like shoving others (spills, stairs).
 */

type Rng = () => number;

interface LevelPlan {
  sample?: number;
  noise: number;
  weights: PlanWeights;
}

export function levelPlan(level: number): LevelPlan {
  const L = Math.max(1, Math.min(10, Math.round(level)));
  if (L === 1) return { sample: 6, noise: 30, weights: { ...DEFAULT_WEIGHTS, fall: 2 } };
  if (L === 2) return { sample: 12, noise: 22, weights: { ...DEFAULT_WEIGHTS, fall: 8 } };
  if (L === 3) return { sample: 40, noise: 14, weights: DEFAULT_WEIGHTS };
  if (L === 4) return { sample: 90, noise: 9, weights: DEFAULT_WEIGHTS };
  if (L === 5) return { sample: 200, noise: 6, weights: DEFAULT_WEIGHTS };
  if (L === 6) return { noise: 3.5, weights: DEFAULT_WEIGHTS };
  if (L === 7) return { noise: 2, weights: { ...DEFAULT_WEIGHTS, edge: 3 } };
  if (L === 8) return { noise: 1, weights: { ...DEFAULT_WEIGHTS, edge: 4 } };
  if (L === 9) return { noise: 0.5, weights: { ...DEFAULT_WEIGHTS, edge: 5, deny: 1.5 } };
  return { noise: 0.2, weights: { ...DEFAULT_WEIGHTS, edge: 6, deny: 2.5 } };
}

export function botHasWork(s: GameState, seat: Seat): boolean {
  return pendingSeats(s).includes(seat);
}

/** The bot's program (deck indices), chosen from its own view. */
export function decideProgram(state: GameState, seat: Seat, level: number, rng: Rng = Math.random): number[] {
  const v = state.viewer === seat ? state : roboView(state, seat);
  const plan = levelPlan(level);
  if (level <= 1 && rng() < 0.35) {
    // 아무 카드나 막 꽂기 (그래도 계단으로 바로 돌진하는 건 반쯤 피한다)
    const all = programChoices(v.hands[seat], Math.min(REGISTERS, v.hands[seat].length));
    const pick = all[Math.floor(rng() * all.length)];
    if (rng() < 0.5 || !simulateMine(v, seat, pick).end.robots[seat].out) return pick;
  }
  return planProgram(v, seat, { weights: plan.weights, noise: plan.noise, sample: plan.sample, rng });
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!botHasWork(state, seat)) return null;
  if (state.phase === "replay") return { type: "READY", seat, stage: state.stage };
  return { type: "PROGRAM", seat, stage: state.stage, cards: decideProgram(state, seat, level, rng) };
}
