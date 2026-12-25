"use client";

import { useSyncExternalStore } from "react";

/**
 * "My seat is on autopilot" — true while an AI bot plays this player's seat
 * (bot takeover, the "AI 봇이 대신 플레이하고 있어요 · 다시 플레이하기" banner).
 *
 * The shared `BotTakeoverSelfBanner` holds it while it shows in reclaim mode,
 * so every game that uses that banner gets it without per-game wiring. While
 * it's held, `MyTurnOverlay` stays quiet and procedural suites skip their
 * "myTurn" cue (15 boards chime it themselves): the bot is the one taking the turn,
 * and a MY TURN pop + chime every round would tell the player to act when they
 * can't (seen in the 2026-12-25 lobby recordings). Pressing "다시 플레이하기"
 * releases it, and if it's that seat's turn right then, the banner shows — and
 * the shared bell rings even on boards that pass `sound={false}` (their own
 * "myTurn" cue only fires when the turn changes, which a reclaim doesn't do;
 * see `seatAutopilotEndedWithin`).
 *
 * A counter, not a flag, so two banners mounted at once (or a remount) can't
 * leave it stuck on or off.
 */
let holds = 0;
/** When the last hold was released (ms epoch), 0 = never. */
let endedAt = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

/** Marks the seat as bot-played until the returned release is called (idempotent). */
export function holdSeatAutopilot(): () => void {
  holds++;
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds = Math.max(0, holds - 1);
    if (holds === 0) endedAt = Date.now();
    emit();
  };
}

export function isSeatOnAutopilot(): boolean {
  return holds > 0;
}

/** True if a bot stopped playing this seat less than `ms` ago ("다시 플레이하기" just pressed). */
export function seatAutopilotEndedWithin(ms: number, now = Date.now()): boolean {
  return holds === 0 && endedAt > 0 && now - endedAt < ms;
}

export function subscribeSeatAutopilot(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** React hook: re-renders when a bot starts or stops playing this player's seat. */
export function useSeatOnAutopilot(): boolean {
  return useSyncExternalStore(subscribeSeatAutopilot, isSeatOnAutopilot, () => false);
}
