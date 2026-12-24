import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, MAX_PLAYERS, pendingSeats, roboView, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 로봇청소기 대소동 서버 판정 (src/lib/secureMatch). 서버만 시드(뽑을 카드·먼지가 떨어질 자리)와
 * 남의 손패·이번 라운드 프로그램을 들고, 각 기기는 `roboView(state, seat)`만 받는다 — 남이 무슨
 * 카드를 꽂았는지 미리 보고 피할 수 없다. 봇·시간 초과·리플레이 마감도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const roboSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    if (a.type === "READY") return { type: "READY", seat, stage: a.stage };
    if (a.type !== "PROGRAM" || !Array.isArray(a.cards) || a.cards.length > 5 || !a.cards.every(int)) return null;
    return { type: "PROGRAM", seat, stage: a.stage, cards: [...(a.cards as number[])] }; // TIMEOUT은 서버 시계만 보낸다
  },
  view: roboView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [900, 2600],
};
