import { clampBotLevel, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { autoInDecision, HIDDEN_SIGN, pendingSeats, SIGN_INFO, TOOL_FLASH, TOOL_MIRROR, type Decision, type EngineAction, type GameState, type Passenger, type Seat } from "./engine";

/**
 * 공포의 엘리베이터 bot — a perception model, not a cheat sheet reader with
 * perfect eyes. It runs on the full state (host / server), so it knows which
 * passenger carries which sign, and rolls whether it *notices* that sign:
 *
 *  - easier signs (tier 1) are noticed more often than subtle ones (tier 3);
 *  - signs that need a tool (🔦 no shadow, 🪞 mirror) are mostly missed when
 *    the bot didn't reach for that tool; on dark nights body signs below the
 *    waist are hard to see without the flashlight;
 *  - list / log checks (📋 not on list, wrong floor, 👥 twin) cost reading time;
 *  - humans get turned away by mistake now and then — more for weak bots, and
 *    more when there's a red herring (visitor badge, soaked on a rainy night).
 *
 * Level shapes noticing, tool habits, false alarms and thinking time
 * (Lv.1 ≈ 3.4 s a passenger, Lv.10 ≈ 1.3 s). Too slow = the passenger walks in by itself.
 */

const NOTICE = [0.62, 0.42, 0.2];
const NOTICE_PER_LV = 0.042;

export function botHasWork(s: GameState, seat: Seat): boolean {
  return pendingSeats(s).includes(seat);
}

export function botDecision(s: GameState, p: Passenger, lv: number, rng: () => number): Decision {
  const n = s.tonight;
  const limit = n.seconds * 1000;
  const flash = (n.dark ? rng() < 0.35 + lv * 0.07 : rng() < 0.08 + lv * 0.07) ? TOOL_FLASH : 0;
  const mirror = rng() < 0.06 + lv * 0.075 ? TOOL_MIRROR : 0;
  let think = (3.4 - lv * 0.235) * (0.7 + rng() * 0.6);
  if (flash) think += 0.45;
  if (mirror) think += 0.45;
  let board: boolean;
  if (p.monster && p.sign) {
    const info = SIGN_INFO[p.sign];
    // the hidden one is in no rule sheet, but it plainly isn't a person
    let chance = NOTICE[p.sign === HIDDEN_SIGN ? 1 : info.tier - 1] + lv * NOTICE_PER_LV;
    if (info.tool === "flash" && !flash) chance *= 0.2;
    if (info.tool === "mirror" && !mirror) chance *= 0.2;
    if (n.dark && !flash && (p.sign === "fingers" || p.sign === "feet" || p.sign === "float" || p.sign === "noFeet")) chance *= 0.5;
    if (info.tool === "list" || info.tool === "log") think += Math.max(0.25, 0.8 - lv * 0.055);
    board = rng() >= Math.min(0.985, chance);
  } else {
    let falseAlarm = 0.2 - lv * 0.019;
    if (p.badge) falseAlarm += 0.08 * (1 - lv / 9);
    if (p.body.wet) falseAlarm += 0.06 * (1 - lv / 9);
    board = rng() >= Math.max(0.01, falseAlarm);
  }
  const ms = Math.round(think * 1000);
  if (ms >= limit) return autoInDecision(n, flash | mirror);
  return { board, ms, tools: flash | mirror };
}

/** The bot's whole night as one SUBMIT. */
export function chooseBotAction(s: GameState, seat: Seat, level: BotLevel = 5, rng: () => number = Math.random): EngineAction | null {
  if (!botHasWork(s, seat)) return null;
  const lv = clampBotLevel(level) - 1;
  const decisions = s.tonight.passengers.map((p) => botDecision(s, p, lv, rng));
  return { type: "SUBMIT", seat, stage: s.stage, decisions };
}
