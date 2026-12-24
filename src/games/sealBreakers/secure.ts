import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, MAX_PLAYERS, pendingSeats, sealView, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 봉인 해제단 서버 판정 (src/lib/secureMatch). 서버만 모든 룬 숫자와 시드를 들고, 각 기기는
 * `sealView(state, seat)`만 받는다 — 팀원의 숨은 숫자가 내 기기에 아예 오지 않아서 개발자
 * 도구로 훔쳐볼 수 없다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const sealSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage) || !int(a.value)) return null;
    switch (a.type) {
      case "GUESS":
        if (!isSeat(a.target) || !int(a.index) || a.index < 0 || a.index > 64) return null;
        return { type: "GUESS", seat, stage: a.stage, target: a.target, index: a.index, value: a.value };
      case "SOLO":
        return { type: "SOLO", seat, stage: a.stage, value: a.value };
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: sealView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [1400, 3200],
};
