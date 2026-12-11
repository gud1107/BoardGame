import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, brewView, MAX_BUYS, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState, type ShopItem } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 탕약 달이기 서버 판정 (src/lib/secureMatch). 서버만 시드·주머니 순서·남의 선택/장보기를 들고,
 * 각 기기는 `brewView(state, seat)`만 받는다 — 다음에 뽑힐 약재를 미리 계산할 방법이 없다.
 * 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const brewSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    switch (a.type) {
      case "CHOOSE":
        if (typeof a.draw !== "boolean") return null;
        return { type: "CHOOSE", seat, stage: a.stage, draw: a.draw };
      case "SHOP":
        if (!Array.isArray(a.items) || a.items.length > MAX_BUYS || !a.items.every((x) => typeof x === "string")) return null;
        return { type: "SHOP", seat, stage: a.stage, items: a.items as ShopItem[] };
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: brewView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [600, 1800],
};
