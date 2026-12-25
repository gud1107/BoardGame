import type { TapTally } from "@/games/zodiacClap/touch";

/** `sid` = random id of one board session (the server keeps its latest snapshot); `finished` = sent at the end, not on leaving. */
export type TouchSignals = TapTally & { confirm: boolean; sid: string; finished: boolean };

/**
 * One row per board session (latest snapshot wins; also sent on leaving mid-game): how many flips came "too fast to
 * have read the previous card" and how many of those were 꽝, with the input
 * kind and screen width — a mis-tap proxy for /api/analytics/touch. No device
 * id, nickname or room: only counts. Fire-and-forget; the route drops it
 * outside production and for automated browsers.
 */
export function sendTouchSignals(gameId: string, t: TouchSignals): void {
  if (typeof window === "undefined") return;
  try {
    const w = window.innerWidth;
    const body = JSON.stringify({
      gameId,
      pointer: window.matchMedia?.("(pointer: coarse)").matches ? "coarse" : "fine",
      width: w < 640 ? "phone" : w < 1024 ? "tablet" : "desktop",
      sid: t.sid,
      finished: t.finished,
      confirm: t.confirm,
      turns: t.turns,
      timeouts: t.timeouts,
      armedTimeouts: t.armedTimeouts,
      flips: t.flips,
      later: t.later,
      quickLater: t.quickLater,
      fails: t.fails,
      quickFails: t.quickFails,
      automated: navigator.webdriver === true,
    });
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon?.("/api/analytics/touch", blob)) return;
    void fetch("/api/analytics/touch", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    // Best-effort only.
  }
}
