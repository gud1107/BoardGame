/**
 * Touch helpers for 짝짝짝 십이지 — pure, so they can be tested without a DOM.
 *
 * - "두 번 눌러 뒤집기": the first tap lifts a card, a second tap on the same
 *   card flips it. On by default until this device has finished one game,
 *   then off unless the player turned it on (the choice is remembered).
 * - Tap signals: per match, how many of my flips came "too fast to have read
 *   the previous card" and how many of those were 꽝 — a mis-tap proxy that is
 *   sent once at the end (see `src/lib/analytics/touchSignals.ts`).
 */
import type { Seat, Source, TurnRecord } from "./engine";

/** A second flip sooner than this after the previous card became visible counts as "quick". */
export const QUICK_FLIP_MS = 600;
/** In confirm mode the second tap must come at least this late, so a thumb bounce can't confirm. */
export const CONFIRM_MIN_MS = 200;

export const CONFIRM_KEY = "zodiac-clap:confirm-tap";
export const GAMES_DONE_KEY = "zodiac-clap:games-done";

type KV = Pick<Storage, "getItem" | "setItem"> | null;

export function readConfirmPref(store: KV): boolean {
  // no storage → the choice could never be remembered, so don't force the slower mode every game
  if (!store) return false;
  try {
    const v = store?.getItem(CONFIRM_KEY);
    if (v === "on") return true;
    if (v === "off") return false;
    return Number(store?.getItem(GAMES_DONE_KEY) ?? 0) < 1;
  } catch {
    return false;
  }
}

export function writeConfirmPref(store: KV, on: boolean): void {
  try {
    store?.setItem(CONFIRM_KEY, on ? "on" : "off");
  } catch {
    // private mode etc.
  }
}

export function markGameDone(store: KV): void {
  try {
    store?.setItem(GAMES_DONE_KEY, String(Number(store.getItem(GAMES_DONE_KEY) ?? 0) + 1));
  } catch {
    // ignore
  }
}

export function srcKey(src: Source): string {
  return src.kind === "yard" ? `y:${src.index}` : `${src.kind}:${src.seat}`;
}

export interface Armed {
  stage: number;
  key: string;
  at: number;
}

/** What a tap on `key` does in confirm mode. */
export function confirmTap(armed: Armed | null, stage: number, key: string, now: number): "arm" | "flip" | "ignore" {
  if (!armed || armed.stage !== stage || armed.key !== key) return "arm";
  return now - armed.at < CONFIRM_MIN_MS ? "ignore" : "flip";
}

export interface TapTally {
  /** my turns that started */
  turns: number;
  /** my turns that ran out of time (with or without cards face up) */
  timeouts: number;
  /** of those, turns that ran out while a card was lifted in confirm mode — the turn the extra tap cost */
  armedTimeouts: number;
  /** every flip I made */
  flips: number;
  /** flips that were the 2nd/3rd card of a turn (the only ones that can be 꽝) */
  later: number;
  quickLater: number;
  fails: number;
  quickFails: number;
}

export const emptyTally = (): TapTally => ({ turns: 0, timeouts: 0, armedTimeouts: 0, flips: 0, later: 0, quickLater: 0, fails: 0, quickFails: 0 });

/** Count one flip; `index` = cards already face up this turn, `gapMs` = since the last one appeared. Returns whether it was quick. */
export function noteFlip(t: TapTally, index: number, gapMs: number): boolean {
  t.flips++;
  if (index < 1) return false;
  t.later++;
  const quick = gapMs < QUICK_FLIP_MS;
  if (quick) t.quickLater++;
  return quick;
}

export function noteFail(t: TapTally, quick: boolean): void {
  t.fails++;
  if (quick) t.quickFails++;
}

/**
 * Count how one of my turns ended. There is no voluntary pass, so "pass" (no
 * card face up) and "timeout" (cards face up) both mean the clock ran out.
 * `armedTurn` = the turn in which a card is still lifted (null if none).
 */
export function noteTurnEnd(t: TapTally, rec: Pick<TurnRecord, "actor" | "result" | "turn">, me: Seat, armedTurn: number | null): void {
  if (rec.actor !== me || (rec.result !== "timeout" && rec.result !== "pass")) return;
  t.timeouts++;
  if (armedTurn === rec.turn) t.armedTimeouts++;
}
