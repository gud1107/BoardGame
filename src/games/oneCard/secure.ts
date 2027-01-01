import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, MAX_PLAYERS, oneView, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction, pendingBotSeat } from "./bot";

/**
 * 원카드 서버 판정 (src/lib/secureMatch). 서버만 모든 손패·덱 순서·시드를 들고, 각 기기는
 * `oneView(state, seat)`만 받는다 — 남의 손패와 다음에 뽑힐 카드가 내 기기에 아예 오지 않아서
 * 개발자 도구로 훔쳐볼 수 없다. 시간 초과·원카드 창 마감·봇도 서버 시계가 처리한다.
 * 원카드/잡았다는 먼저 도착한 쪽이 이긴다(같은 stage 값을 들고 온 두 번째 요청은 무시).
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const oneSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    if (a.type === "PLAY") {
      if (!int(a.card) || a.card < 0 || a.card > 53) return null;
      const suit = int(a.suit) && a.suit >= 0 && a.suit <= 3 ? a.suit : undefined;
      return { type: "PLAY", seat, stage: a.stage, card: a.card, ...(suit !== undefined ? { suit } : {}), ...(a.call === true ? { call: true } : {}) };
    }
    // DECLINE is bot-only and TIMEOUT comes from the server clock
    if (a.type === "DRAW" || a.type === "CALL" || a.type === "CATCH") return { type: a.type, seat, stage: a.stage };
    return null;
  },
  view: oneView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingBotSeat(s, bots),
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  // slow enough to see each card land and the turn move on before the next one
  botDelayMs: [1000, 1700],
};
