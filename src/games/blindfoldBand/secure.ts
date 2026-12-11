import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, bandView, MAX_PLAYERS, NUMS, PART_IDS, pendingSeats, stageDurationMs, startGame, type Clue, type EngineAction, type GameOptions, type GameState, type Part } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 눈 가린 악단 서버 판정 (src/lib/secureMatch). 서버만 시드·덱 순서·내 손패를 들고,
 * 각 기기는 `bandView(state, seat)`만 받는다 — 내 카드는 앞면이 아예 오지 않아
 * 개발자 도구로도 볼 수 없다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

function parseClue(raw: unknown): Clue | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  if (c.kind === "part" && PART_IDS.includes(c.part as Part)) return { kind: "part", part: c.part as Part };
  if (c.kind === "num" && NUMS.includes(c.num as (typeof NUMS)[number])) return { kind: "num", num: c.num as number };
  return null;
}

export const bandSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    switch (a.type) {
      case "PLAY":
      case "DISCARD":
        if (!int(a.index)) return null;
        return { type: a.type, seat, stage: a.stage, index: a.index };
      case "CUE": {
        const clue = parseClue(a.clue);
        if (!clue || !isSeat(a.target)) return null;
        return { type: "CUE", seat, stage: a.stage, target: a.target, clue };
      }
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: bandView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [1400, 2800],
};
