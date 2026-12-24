import { seededRng } from "@/lib/rng";
import { applyAction, seatPending, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/** 봇만으로 한 판 끝까지 — 테스트·밸런스 시뮬레이션용. `levels[seat]` = 그 좌석 봇 레벨. */
export function playOut(levels: number[], seed: number, options?: Partial<GameOptions>, override?: (s: GameState, seat: number) => EngineAction | null): { state: GameState; steps: number } {
  let s = startGame(levels.length, seed, { length: "full", turnSeconds: 60, ...options });
  const rng = seededRng(seed * 31 + 7);
  let steps = 0;
  while (s.phase !== "ended" && steps < 20000) {
    const seat = Array.from({ length: s.seatCount }, (_, i) => i).find((i) => seatPending(s, i));
    if (seat === undefined) throw new Error(`nobody pending in phase ${s.phase}`);
    const move = override?.(s, seat) ?? chooseBotAction(s, seat, levels[seat], rng)!;
    const next = applyAction(s, move);
    if (next === s) throw new Error(`bot move rejected: ${JSON.stringify(move)} in ${s.phase}`);
    s = next;
    steps++;
  }
  return { state: s, steps };
}
