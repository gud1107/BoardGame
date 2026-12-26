import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, MAX_PLAYERS, pendingSeats, quatsShape, shadowView, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 그림자 조각가 서버 판정 (src/lib/secureMatch). 서버만 조각의 제작법(정답 각도 포함)과 다음 판,
 * 남의 마지막 각도를 들고, 각 기기는 `shadowView(state, seat)`만 받는다. 기기가 보낸 각도로
 * 서버가 그림자를 다시 만들어 맞았는지 직접 잰다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const shadowSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    if (a.type === "HINT") return { type: "HINT", seat, stage: a.stage };
    if (a.type !== "SUBMIT" || typeof a.ms !== "number" || !Number.isFinite(a.ms)) return null;
    if (!quatsShape(a.quats, state.spec?.kind === "pair" ? 2 : 1)) return null;
    return { type: "SUBMIT", seat, stage: a.stage, quats: a.quats, ms: a.ms }; // TIMEOUT은 서버 시계만 보낸다
  },
  view: shadowView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [900, 2600],
};
