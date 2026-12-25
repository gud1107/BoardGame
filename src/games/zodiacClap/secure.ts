import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { applyAction, clapView, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState, type Source } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 짝짝짝 십이지 서버 판정 (src/lib/secureMatch). 서버만 모든 손패·마당 카드와 시드를 들고, 각 기기는
 * `clapView(state, seat)`만 받는다 — 남의 손패와 엎어 둔 마당 카드가 내 기기에 아예 오지 않고,
 * 🧠 기억력 모드에서는 지난 공개 기록도 오지 않아서 개발자 도구로 훔쳐볼 수 없다.
 * 봇·시간 초과·공개 연출(실패/짝짝짝) 넘김도 서버 시계가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

function parseSource(raw: unknown): Source | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.kind === "yard") return int(r.index) && r.index >= 0 && r.index < 36 ? { kind: "yard", index: r.index } : null;
  if (r.kind === "low" || r.kind === "high") return isSeat(r.seat) ? { kind: r.kind, seat: r.seat } : null;
  return null;
}

export const clapSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (a.type !== "REVEAL" || !int(a.stage)) return null; // TIMEOUT은 서버 시계만 보낸다
    const src = parseSource(a.src);
    return src ? { type: "REVEAL", seat, stage: a.stage, src } : null;
  },
  view: clapView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [700, 1500],
};
