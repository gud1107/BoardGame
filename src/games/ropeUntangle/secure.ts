import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, MAX_MOVES, MAX_PLAYERS, pendingSeats, ropeView, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState, type Move } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 엉킨 줄 풀기 서버 판정 (src/lib/secureMatch). 서버만 시드(다음 판 퍼즐)와 기준 풀이,
 * 남의 수순을 들고, 각 기기는 `ropeView(state, seat)`만 받는다 — 먼저 푼 사람(봇 포함)의
 * 수순을 베끼거나 다음 판을 미리 풀어 둘 수 없다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const ropeSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage) || a.type !== "SUBMIT" || !Array.isArray(a.moves) || a.moves.length > MAX_MOVES || typeof a.ms !== "number" || !Number.isFinite(a.ms)) return null;
    const moves: Move[] = [];
    for (const m of a.moves as unknown[]) {
      if (!m || typeof m !== "object") return null;
      const x = m as Record<string, unknown>;
      if (!int(x.rope) || !int(x.end) || !int(x.to)) return null;
      moves.push({ rope: x.rope, end: x.end, to: x.to });
    }
    return { type: "SUBMIT", seat, stage: a.stage, moves, ms: a.ms }; // TIMEOUT은 서버 시계만 보낸다
  },
  view: ropeView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [900, 2600],
};
