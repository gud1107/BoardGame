import { seededRng } from "@/lib/rng";
import { applyAction, startGame, type EscapeOptions, type EscapeState } from "./engine";
import { botOperatorPlan } from "./bot";

/**
 * Plays one all-bot game: each device's operator bot enters its plan (maybe a
 * fumble, then the answer) on a virtual clock. Used by the tests and the
 * time-limit sanity sim (bots don't have to talk, so this is a lower bound).
 */
export function playOut(levels: number[], seed: number, options?: Partial<EscapeOptions>): { state: EscapeState; steps: number } {
  const bots = levels.map((_, i) => i);
  let s = startGame(levels.length, seed, options, bots, 0);
  const rng = seededRng(seed * 31 + 7);
  let clock = 0;
  let steps = 0;
  while (s.phase !== "gameOver" && steps < 200) {
    const op = s.puzzles[s.stage].operator;
    const plan = botOperatorPlan(s, levels[op], rng);
    const opened = clock;
    for (const step of plan) {
      clock = opened + step.atMs;
      const next = applyAction(s, { type: "answer", seat: op, stage: s.stage, value: step.value, at: clock });
      if (next === s) {
        s = applyAction(s, { type: "timeUp", at: clock });
        break;
      }
      s = next;
      steps++;
      if (s.phase === "gameOver") break;
    }
  }
  return { state: s, steps };
}
