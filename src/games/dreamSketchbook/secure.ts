import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, dsView, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState } from "./engine";
import { CARD_COUNT, CLUE_MAX } from "./cards";
import { chooseBotAction } from "./bot";

/**
 * 꿈결 화첩 서버 판정 (src/lib/secureMatch). 서버만 시드·덱·모든 손패·이야기꾼 카드·제출·투표를
 * 들고, 각 기기는 `dsView(state, seat)`만 받는다 — 남의 손패, 공개 전 이야기꾼 카드, 누가 어떤 카드를
 * 냈는지, 누가 어디에 투표했는지가 아예 오지 않아서 개발자 도구로 볼 수 없다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;
const isCard = (v: unknown): v is number => int(v) && v >= 0 && v < CARD_COUNT;

export const dreamSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.step)) return null;
    if (a.type === "TELL") {
      if (!isCard(a.card) || typeof a.clue !== "string" || a.clue.length > CLUE_MAX * 4) return null;
      return { type: "TELL", seat, step: a.step, card: a.card, clue: a.clue };
    }
    if (a.type === "SWAP") {
      if (!isCard(a.card)) return null;
      return { type: "SWAP", seat, step: a.step, card: a.card };
    }
    if (a.type === "PICK") {
      if (!Array.isArray(a.cards) || a.cards.length > 2 || !a.cards.every(isCard)) return null;
      return { type: "PICK", seat, step: a.step, cards: [...(a.cards as number[])] };
    }
    if (a.type === "VOTE") {
      if (!isCard(a.card)) return null;
      return { type: "VOTE", seat, step: a.step, card: a.card };
    }
    return null; // TIMEOUT은 서버 시계만 보낸다
  },
  view: dsView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.step),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", step: s.step }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [1400, 3800],
};
