import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { ALL_LOCS, MAX_PLAYERS, PITCH_TYPES, ZONE_CELLS, applyAction, duelView, pendingSeats, stageDurationMs, startGame, type BatChoice, type EngineAction, type GameOptions, type GameState, type PitchChoice, type PitchType } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 야구 수싸움 서버 판정 (src/lib/secureMatch). 서버만 시드(타구 판정 난수)와 이번 공의 양쪽
 * 선택을 들고, 각 기기는 `duelView(state, seat)`만 받는다 — 투수가 고른 구종·코스는 공개 전까지
 * 타자 쪽 기기에 아예 오지 않고, 그 반대도 마찬가지. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;
const isType = (v: unknown): v is PitchType => PITCH_TYPES.includes(v as PitchType);

function pitchChoice(raw: unknown): PitchChoice | null {
  const c = raw as Record<string, unknown> | undefined;
  if (!c || typeof c !== "object") return null;
  if (c.kind === "pitch") return isType(c.type) && int(c.loc) && ALL_LOCS.includes(c.loc) ? { kind: "pitch", type: c.type, loc: c.loc } : null;
  if (c.kind === "pitchout" || c.kind === "ibb") return { kind: c.kind };
  return null;
}

function batChoice(raw: unknown): BatChoice | null {
  const c = raw as Record<string, unknown> | undefined;
  if (!c || typeof c !== "object" || typeof c.steal !== "boolean") return null;
  if (c.kind === "swing") {
    if (!int(c.aim) || !ZONE_CELLS.includes(c.aim)) return null;
    if (c.sit !== null && !isType(c.sit)) return null;
    return { kind: "swing", aim: c.aim, sit: c.sit as PitchType | null, steal: c.steal };
  }
  if (c.kind === "take" || c.kind === "bunt") return { kind: c.kind, steal: c.steal };
  return null;
}

export const duelSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    switch (a.type) {
      case "PITCH": {
        const choice = pitchChoice(a.choice);
        return choice ? { type: "PITCH", seat, stage: a.stage, choice } : null;
      }
      case "BAT": {
        const choice = batChoice(a.choice);
        return choice ? { type: "BAT", seat, stage: a.stage, choice } : null;
      }
      case "RELIEF":
      case "READY":
        return { type: a.type, seat, stage: a.stage };
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: duelView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [700, 2600],
};
