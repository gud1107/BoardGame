import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, veilView, type EngineAction, type GameOptions, type GameState, type Side } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 무지의 장막 서버 판정 (src/lib/secureMatch). 서버만 시드·덱·이번 세대의 신분·남의 신념·투표를
 * 들고, 각 기기는 `veilView(state, seat)`만 받는다 — 내가 누구로 태어날지조차 장막이 걷히기
 * 전엔 내 기기에 오지 않는다(힌트만 온다). 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;
const isSide = (v: unknown): v is Side => v === 1 || v === -1 || v === 0;

export const veilSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    if (a.type === "CREED") return int(a.creed) ? { type: "CREED", seat, stage: a.stage, creed: a.creed } : null;
    if (a.type === "VOTE") {
      if (!Array.isArray(a.sides) || a.sides.length !== 2 || !isSide(a.sides[0]) || !isSide(a.sides[1])) return null;
      if (a.loud !== -1 && a.loud !== 0 && a.loud !== 1) return null;
      return { type: "VOTE", seat, stage: a.stage, sides: [a.sides[0], a.sides[1]], loud: a.loud };
    }
    return null; // TIMEOUT은 서버 시계만 보낸다
  },
  view: veilView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [700, 1900],
};
