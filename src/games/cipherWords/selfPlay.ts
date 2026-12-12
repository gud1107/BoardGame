import { seededRng } from "@/lib/rng";
import { applyAction, pendingSeats, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { botHasWork, chooseBotAction } from "./bot";

/** Plays one all-bot game (`levels[seat]`) — used by the tests and balance sims. */
export function playOut(levels: number[], seed: number, options?: Partial<GameOptions>, override?: (s: GameState, seat: number) => EngineAction | null): { state: GameState; steps: number } {
  let s = startGame(levels.length, seed, options);
  const rng = seededRng(seed * 31 + 7);
  const bots = new Set(levels.map((_, i) => i));
  let steps = 0;
  while (s.phase !== "ended" && steps < 3000) {
    const seat = pendingSeats(s).find((p) => botHasWork(s, p, bots));
    if (seat === undefined) throw new Error(`no bot can act (phase ${s.phase})`);
    const move = override?.(s, seat) ?? chooseBotAction(s, seat, levels[seat], rng, bots)!;
    const next = applyAction(s, move);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(move)}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
