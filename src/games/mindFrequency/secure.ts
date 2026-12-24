import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, DIAL_MAX, freqView, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { CLUE_MAX } from "./spectrums";
import { chooseBotAction } from "./bot";

/**
 * 마음 주파수 서버 판정 (src/lib/secureMatch). 서버만 시드·덱·비밀 주파수·모든 바늘을 들고, 각
 * 기기는 `freqView(state, seat)`만 받는다 — DJ가 아닌 사람의 기기엔 비밀 주파수가, 공개 전엔
 * 다른 청취자의 바늘이 아예 오지 않아서 개발자 도구로 볼 수 없다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const freqSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    if (a.type === "CLUE") {
      if (!int(a.card) || typeof a.clue !== "string" || a.clue.length > CLUE_MAX * 4) return null;
      return { type: "CLUE", seat, stage: a.stage, card: a.card, clue: a.clue };
    }
    if (a.type === "TUNE") {
      if (!int(a.pos) || a.pos < 0 || a.pos > DIAL_MAX) return null;
      return { type: "TUNE", seat, stage: a.stage, pos: a.pos, boost: a.boost === true };
    }
    return null; // TIMEOUT은 서버 시계만 보낸다
  },
  view: freqView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [1200, 3400],
};
