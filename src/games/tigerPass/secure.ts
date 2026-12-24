import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, PLAYERS, pendingSeats, stageDurationMs, startGame, tigerView, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 호랑이 고개 서버 판정 (src/lib/secureMatch). 서버만 네 사람의 손패·덱 순서·시드를 들고,
 * 각 기기는 `tigerView(state, seat)`만 받는다 — 남의 손패와 큰 장담 때 아직 안 받은 6장이
 * 내 기기에 아예 오지 않아서 개발자 도구로 훔쳐볼 수 없다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < PLAYERS;
const isCards = (v: unknown, max: number): v is number[] => Array.isArray(v) && v.length > 0 && v.length <= max && v.every((x) => int(x) && x >= 0 && x < 56);

export const tigerSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    switch (a.type) {
      case "GRAND":
        return { type: "GRAND", seat, call: a.call === true };
      case "EXCHANGE":
        return isCards(a.cards, 3) && a.cards.length === 3 ? { type: "EXCHANGE", seat, cards: a.cards } : null;
      case "CALL":
        return { type: "CALL", seat };
      case "PLAY":
        if (!int(a.stage) || !isCards(a.cards, 14)) return null;
        return { type: "PLAY", seat, stage: a.stage, cards: a.cards, wish: int(a.wish) ? a.wish : null };
      case "PASS":
        return int(a.stage) ? { type: "PASS", seat, stage: a.stage } : null;
      case "GIFT":
        return int(a.stage) && isSeat(a.to) ? { type: "GIFT", seat, stage: a.stage, to: a.to } : null;
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: tigerView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [900, 2000],
};
