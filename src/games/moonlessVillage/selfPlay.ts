import { seededRng } from "@/lib/rng";
import { applyAction, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * Plays one all-bot game (`levels[seat]`) — tests and balance sims. Bots act
 * in pending order; when nobody is pending the phase timer "expires".
 */
export function playOut(levels: number[], seed: number, options?: Partial<GameOptions>, override?: (s: GameState, seat: number) => EngineAction | null): { state: GameState; steps: number } {
  let s = startGame(levels.length, seed, options);
  const rng = seededRng(seed * 31 + 7);
  let steps = 0;
  while (s.phase !== "ended" && steps < 6000) {
    const pend = pendingSeats(s);
    let next = s;
    if (pend.length > 0) {
      const seat = pend[Math.floor(rng() * pend.length)];
      const move = override?.(s, seat) ?? chooseBotAction(s, seat, levels[seat] ?? 5, rng);
      if (move) next = applyAction(s, move);
      if (next === s) throw new Error(`bot move rejected in ${s.phase}: ${JSON.stringify(move)} role=${s.players[seat].role}/${s.players[seat].believed} need=${s.needs[seat]} alive=${s.players.map((p) => (p.alive ? 1 : 0)).join("")} dead-seen=${s.players[seat].mortSeen}`);
    } else if (stageDurationMs(s) > 0) {
      next = applyAction(s, { type: "TIMEOUT", step: s.step });
      if (next === s) throw new Error(`timeout rejected in ${s.phase}`);
    } else break;
    s = next;
    steps++;
  }
  return { state: s, steps };
}
