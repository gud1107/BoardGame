import type { SecureGameDef } from "@/lib/secureMatch/core";
import { isRole, type RoleId } from "./roles";
import { applyAction, MAX_SEATS, pendingSeats, stageDurationMs, startGame, villageView, type EngineAction, type GameOptions, type GameState, type Statement } from "./engine";
import { chooseBotAction } from "./bot";

/**
 * 그믐 마을 서버 판정 (src/lib/secureMatch). 서버만 모든 역할·중독·밤 선택·진행자 초안을 들고,
 * 각 기기는 `villageView(state, seat)`만 받는다 — 남의 역할, 누가 중독됐는지, 남의 귓속말,
 * 아직 진행 중인 투표가 내 기기에 아예 오지 않는다. 방장 진행자 좌석은 전체(그리모어)를 본다.
 * 봇·시간 초과도 서버가 처리한다.
 */

const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isSeat = (v: unknown): v is number => int(v) && v >= 0 && v < MAX_SEATS;
const text = (v: unknown, max = 200): string | null => (typeof v === "string" && v.length <= max ? v : null);
const seats = (v: unknown, max: number): number[] | null => (Array.isArray(v) && v.length <= max && v.every(isSeat) ? (v as number[]) : null);

function stmts(v: unknown): Statement[] | null {
  if (!Array.isArray(v) || v.length > 8) return null;
  const out: Statement[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const ss = seats(r.seats, 6);
    if (typeof r.kind !== "string" || !ss || !int(r.night) || !int(r.value)) return null;
    const st: Statement = { kind: r.kind as Statement["kind"], night: r.night, seats: ss, value: r.value };
    if (r.role !== undefined) {
      if (!isRole(r.role)) return null;
      st.role = r.role;
    }
    if (r.about !== undefined) {
      if (!isSeat(r.about)) return null;
      st.about = r.about;
    }
    out.push(st);
  }
  return out;
}

export const villageSecure: SecureGameDef<GameState, EngineAction> = {
  start: (playerCount, seed, options) => startGame(playerCount, seed, (options ?? {}) as Partial<GameOptions>),
  apply: applyAction,
  clientAction(_state, seat, raw) {
    if (!raw || typeof raw !== "object" || !isSeat(seat)) return null;
    const a = raw as Record<string, unknown>;
    const step = int(a.step) ? a.step : -1;
    switch (a.type) {
      case "NIGHT": {
        const t = seats(a.targets, 3);
        return t ? { type: "NIGHT", seat, step, targets: t } : null;
      }
      case "READY":
      case "PASS":
      case "ST_CONFIRM":
      case "ST_NEXT":
      case "ST_EXTEND":
        return { type: a.type, seat, step };
      case "CLAIM": {
        const ss = stmts(a.stmts);
        const role = a.role === null ? null : isRole(a.role) ? (a.role as RoleId) : undefined;
        if (!ss || role === undefined) return null;
        const t = a.text === undefined ? undefined : text(a.text);
        if (t === null) return null;
        return { type: "CLAIM", seat, role, stmts: ss, ...(t ? { text: t } : {}), ...(a.ready === true ? { ready: true } : {}) };
      }
      case "CHAT":
      case "ST_SAY": {
        const t = text(a.text);
        return t ? { type: a.type, seat, text: t } : null;
      }
      case "WHISPER": {
        const t = text(a.text);
        return t && isSeat(a.to) ? { type: "WHISPER", seat, to: a.to, text: t } : null;
      }
      case "NOMINATE":
      case "DEFEND": {
        const t = a.text === undefined ? undefined : text(a.text);
        if (t === null) return null;
        if (a.type === "NOMINATE") return isSeat(a.target) ? { type: "NOMINATE", seat, step, target: a.target, ...(t ? { text: t } : {}) } : null;
        return { type: "DEFEND", seat, step, ...(t ? { text: t } : {}) };
      }
      case "VOTE":
        return typeof a.yes === "boolean" ? { type: "VOTE", seat, step, yes: a.yes } : null;
      case "HUNT":
      case "MAGPIE":
        return isSeat(a.target) ? { type: a.type, seat, target: a.target } : null;
      case "DRUM": {
        const t = seats(a.targets, 3);
        return t ? { type: "DRUM", seat, targets: t } : null;
      }
      case "ST_PICK":
        return int(a.draft) && int(a.pick) ? { type: "ST_PICK", seat, step, draft: a.draft, pick: a.pick } : null;
      case "ST_BLUFFS":
        return Array.isArray(a.roles) && a.roles.length === 3 && a.roles.every(isRole) ? { type: "ST_BLUFFS", seat, step, roles: a.roles as RoleId[] } : null;
      default:
        return null; // TIMEOUT은 서버 시계만 보낸다
    }
  },
  view: villageView,
  seatCount: (s) => s.seatCount,
  stageKey: (s) => String(s.step),
  stageDurationMs,
  timeoutAction: (s) => (s.phase === "ended" ? null : { type: "TIMEOUT", step: s.step }),
  pendingBot: (s, bots) => pendingSeats(s).find((seat) => bots.has(seat)) ?? null,
  botAction: (s, seat, level, rng) => chooseBotAction(s, seat, level, rng),
  botDelayMs: [700, 1700],
};
