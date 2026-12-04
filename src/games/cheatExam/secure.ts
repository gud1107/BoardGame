import type { SecureGameDef } from "@/lib/secureMatch/core";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { AIDS, CHOICES, COLS, type AidKind } from "./data";
import { applyAction, examView, MAX_PLAYERS, pendingSeats, stageDurationMs, startGame, type EngineAction, type GameOptions, type GameState, type ProctorMove, type StudentMove, type Watch } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 제1교시 부정행위 서버 판정 (src/lib/secureMatch). 서버만 모두의 실제 행동·흔적·커닝 점수·
 * 감독관의 선택·난수를 들고, 각 기기는 `examView(state, seat)`만 받는다. 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_PLAYERS;

/** 모양만 본다 — 규칙에 맞는지는 엔진(studentMoveError)이 판단한다 */
function parseStudent(raw: unknown): StudentMove | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  switch (m.kind) {
    case "solve":
      return int(m.answer) && m.answer >= 0 && m.answer < CHOICES ? { kind: "solve", answer: m.answer } : null;
    case "note":
      return isSeat(m.target) ? { kind: "note", target: m.target } : null;
    case "toilet":
      return { kind: "toilet" };
    default:
      return null;
  }
}

function parseProctor(raw: unknown): ProctorMove | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const w = m.watch as Record<string, unknown> | undefined;
  if (!w || typeof w !== "object") return null;
  let watch: Watch;
  if (w.kind === "col" && int(w.col) && w.col >= 0 && w.col < COLS) watch = { kind: "col", col: w.col };
  else if (w.kind === "front" || w.kind === "hallway") watch = { kind: w.kind };
  else if (w.kind === "search" && isSeat(w.target)) watch = { kind: "search", target: w.target };
  else return null;
  if (m.accuse !== null && m.accuse !== undefined && !isSeat(m.accuse)) return null;
  return { watch, accuse: isSeat(m.accuse) ? m.accuse : null };
}

export const examSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    if (!int(a.stage)) return null;
    switch (a.type) {
      case "STUDENT": {
        const move = parseStudent(a.move);
        return move ? { type: "STUDENT", seat, stage: a.stage, move } : null;
      }
      case "PROCTOR": {
        const move = parseProctor(a.move);
        return move ? { type: "PROCTOR", seat, stage: a.stage, move } : null;
      }
      case "AID":
        return typeof a.aid === "string" && Object.hasOwn(AIDS, a.aid) ? { type: "AID", seat, stage: a.stage, aid: a.aid as AidKind } : null;
      case "READY":
        return { type: "READY", seat, stage: a.stage };
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: examView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.stage),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", stage: s.stage }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level as BotLevel, rng),
  botDelayMs: [700, 2200],
};
