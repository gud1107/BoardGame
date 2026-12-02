import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { MAX_PLAYERS, applyAction, oneView, pendingSeats, stageDurationMs, startGame, type Act, type EngineAction, type GameOptions, type GameState } from "./engine";
import { CATEGORIES, type Category } from "./puzzles";
import { chooseBotAction } from "./bot";

/**
 * 한끗 차이 서버 판정 (src/lib/secureMatch). 서버만 시드·정답·바뀐 칸·모두가 짚은 칸·귓속말을
 * 들고, 각 기기는 `oneView(state, seat)`만 받는다 — 정답과 남이 짚은 칸은 라운드가 끝날 때까지
 * 기기에 아예 오지 않는다. 출제자 모드의 정답 입력도 서버로만 간다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;
const str = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

function parseAct(raw: unknown): Act | null {
  const c = raw as Record<string, unknown> | undefined;
  if (!c || typeof c !== "object") return null;
  if (c.kind === "probe") return int(c.pos) ? { kind: "probe", pos: c.pos } : null;
  if (c.kind === "guess") return str(c.word, 12) ? { kind: "guess", word: c.word } : null;
  if (c.kind === "hint" || c.kind === "pass") return { kind: c.kind };
  return null;
}

export const oneLetterSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    switch (a.type) {
      case "ACT": {
        const act = parseAct(a.act);
        return act ? { type: "ACT", seat, stage: a.stage, act } : null;
      }
      case "COMPOSE": {
        const cells = Array.isArray(a.cells) ? a.cells : null;
        if (!str(a.answer, 8) || !cells || cells.length < 1 || cells.length > 2 || !cells.every(int) || !str(a.syllables, 2) || !CATEGORIES.includes(a.category as Category)) return null;
        return { type: "COMPOSE", seat, stage: a.stage, answer: a.answer, cells: cells as number[], syllables: a.syllables, category: a.category as Category };
      }
      case "READY":
        return { type: "READY", seat, stage: a.stage };
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: oneView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [900, 3200],
};
