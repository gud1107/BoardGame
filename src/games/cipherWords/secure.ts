import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, BOARD, cipherView, MAX_NUMBER, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { botHasWork, chooseBotAction } from "./bot";

/**
 * 암호 단어 작전 서버 판정 (src/lib/secureMatch). 서버만 시드와 정답 지도(누가 어느 단어인지)를
 * 들고, 각 기기는 `cipherView(state, seat)`만 받는다 — 암호관이 아닌 사람의 기기에는 가려진
 * 카드의 정체가 아예 오지 않아서 개발자 도구로도 볼 수 없다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const cipherSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    if (a.type === "CLUE") {
      if (typeof a.word !== "string" || a.word.length > 24 || !int(a.number) || a.number < 1 || a.number > MAX_NUMBER) return null;
      return { type: "CLUE", seat, stage: a.stage, word: a.word, number: a.number };
    }
    if (a.type === "VOTE") {
      if (a.target !== null && !(int(a.target) && a.target >= -1 && a.target < BOARD)) return null;
      return { type: "VOTE", seat, stage: a.stage, target: a.target as number | null };
    }
    return null; // TIMEOUT은 서버 시계만 보낸다
  },
  view: cipherView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat) && botHasWork(s, seat, bots)) ?? null,
  // 서버는 봇 명단을 넘겨주지 않는다 — 사람 팀원이 이미 표를 냈으면 그 표를 따르는 것으로 충분하다(pendingBot이 그때만 부른다).
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [1200, 3200],
};
