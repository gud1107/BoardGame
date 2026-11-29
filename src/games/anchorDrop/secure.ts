import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { anchorView, applyAction, MAX_PLAYERS, MISSIONS, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState, type Mission, type Width } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 닻 내리기 서버 판정 (src/lib/secureMatch). 서버만 시드·모든 라운드의 비밀 미션·앞으로의
 * 문제와 룰렛 숫자·남의 추정을 들고, 각 기기는 `anchorView(state, seat)`만 받는다.
 * 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

export const anchorSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    switch (a.type) {
      case "ANCHOR": {
        const m = a.move as Record<string, unknown> | undefined;
        if (!m || !num(m.value) || !int(m.phrase)) return null;
        return { type: "ANCHOR", seat, stage: a.stage, move: { value: m.value, phrase: m.phrase } };
      }
      case "ESTIMATE": {
        const e = a.est as Record<string, unknown> | undefined;
        if (!e || !num(e.value) || (e.width !== 0 && e.width !== 1 && e.width !== 2)) return null;
        const guess = e.guess === null ? null : MISSIONS.includes(e.guess as Mission) ? (e.guess as Mission) : undefined;
        if (guess === undefined) return null;
        return { type: "ESTIMATE", seat, stage: a.stage, est: { value: e.value, width: e.width as Width, guess } };
      }
      case "KEEP":
      case "READY":
        return { type: a.type, seat, stage: a.stage };
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: anchorView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [900, 3200],
};
