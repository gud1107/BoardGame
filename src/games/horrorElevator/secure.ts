import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, elevatorView, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, type Decision, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 공포의 엘리베이터 서버 판정 (src/lib/secureMatch). 서버만 시드(다음 밤 손님)와 이번 밤의
 * 정답(누가 괴물인지·어떤 징후인지·누구를 흉내 냈는지), 남의 판단을 들고, 각 기기는
 * `elevatorView(state, seat)`만 받는다 — 밤이 끝나기 전엔 아무도 정답을 모른다.
 * 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;
/** most passengers in one night (NIGHTS) */
const MAX_DECISIONS = 12;

export const elevatorSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage) || a.type !== "SUBMIT" || !Array.isArray(a.decisions) || a.decisions.length > MAX_DECISIONS) return null;
    const decisions: Decision[] = [];
    for (const d of a.decisions as unknown[]) {
      if (!d || typeof d !== "object") return null;
      const x = d as Record<string, unknown>;
      if (!(x.board === null || typeof x.board === "boolean") || typeof x.ms !== "number" || !Number.isFinite(x.ms) || !int(x.tools)) return null;
      decisions.push({ board: x.board as boolean | null, ms: x.ms, tools: x.tools });
    }
    return { type: "SUBMIT", seat, stage: a.stage, decisions }; // TIMEOUT은 서버 시계만 보낸다
  },
  view: elevatorView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [900, 2600],
};
