import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, caveView, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 도깨비 동굴 서버 판정 (src/lib/secureMatch). 서버만 시드·카드 순서·남의 선택을 들고,
 * 각 기기는 `caveView(state, seat)`만 받는다 — 다음 카드를 미리 계산할 방법이 없다.
 * 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const caveSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    switch (a.type) {
      case "CHOOSE":
        if (typeof a.deeper !== "boolean") return null;
        return { type: "CHOOSE", seat, stage: a.stage, deeper: a.deeper };
      case "READY":
        return { type: "READY", seat, stage: a.stage };
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: caveView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [700, 2200],
};
