import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, mapView, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState, type Move } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 골목 지도 그리기 서버 판정 (src/lib/secureMatch). 서버만 시드(다음 주사위·배달 주문)와
 * 이번 라운드 남의 그림을 들고, 각 기기는 `mapView(state, seat)`만 받는다 — 남의 지도를 보고
 * 따라 그리거나 다음 주사위를 미리 계산할 수 없다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const alleySecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage) || a.type !== "PLACE" || !Array.isArray(a.moves) || a.moves.length > 2) return null;
    const moves: Move[] = [];
    for (const m of a.moves as unknown[]) {
      if (!m || typeof m !== "object") return null;
      const x = m as Record<string, unknown>;
      if (!int(x.die) || !int(x.cell) || !int(x.rot)) return null;
      moves.push({ die: x.die, cell: x.cell, rot: x.rot });
    }
    return { type: "PLACE", seat, stage: a.stage, moves }; // TIMEOUT은 서버 시계만 보낸다
  },
  view: mapView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [900, 2600],
};
