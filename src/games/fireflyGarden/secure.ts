import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { WISH_IDS, type WishId } from "./cards";
import { applyAction, COMPOST_MAX, gardenView, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, STROLL_TAKE, type EngineAction, type GameOptions, type GameState } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 반딧불 정원 서버 판정 (src/lib/secureMatch). 서버만 시드·더미 순서·모든 손패·소원을 들고,
 * 각 기기는 `gardenView(state, seat)`만 받는다 — 남의 손패·소원, 더미 다음 카드, 남이 더미에서
 * 뽑은 카드·씨앗으로 낸 카드가 기기에 오지 않는다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;
const isTuck = (v: unknown): v is { card: number; host: number } => !!v && typeof v === "object" && int((v as Record<string, unknown>).card) && int((v as Record<string, unknown>).host);

export const gardenSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    switch (a.type) {
      case "WISH":
        if (typeof a.wish !== "string" || !WISH_IDS.includes(a.wish as WishId)) return null;
        return { type: "WISH", seat, stage: a.stage, wish: a.wish as WishId };
      case "PLANT":
        if (!int(a.card) || !Array.isArray(a.pay) || a.pay.length > 12 || !a.pay.every(int) || !int(a.seeds)) return null;
        if (a.tuck !== undefined && a.tuck !== null && !isTuck(a.tuck)) return null;
        return { type: "PLANT", seat, stage: a.stage, card: a.card, pay: a.pay as number[], seeds: a.seeds, tuck: (a.tuck as { card: number; host: number } | null | undefined) ?? null };
      case "STROLL":
        if (!Array.isArray(a.picks) || a.picks.length > STROLL_TAKE || !a.picks.every((p) => p === "deck" || int(p))) return null;
        return { type: "STROLL", seat, stage: a.stage, picks: a.picks as ("deck" | number)[] };
      case "COMPOST":
        if (!Array.isArray(a.tucks) || a.tucks.length === 0 || a.tucks.length > COMPOST_MAX || !a.tucks.every(isTuck)) return null;
        return { type: "COMPOST", seat, stage: a.stage, tucks: (a.tucks as { card: number; host: number }[]).map((t) => ({ card: t.card, host: t.host })) };
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: gardenView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [700, 1900],
};
