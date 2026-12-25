import { getDeviceId } from "@/lib/identity/deviceId";

/** Event names accepted by /api/analytics/angel and supabase/angel_events.sql (keep the three in sync). */
export const ANGEL_ANALYTICS_EVENTS = ["angel_on", "angel_off", "angel_decline", "angel_graduate", "first_start", "first_complete", "first_takeover", "fold_seen", "fold_open"] as const;
export type AngelAnalyticsEvent = (typeof ANGEL_ANALYTICS_EVENTS)[number];

/**
 * 😇 천사 도우미 analytics (admin 😇 천사 tab): on/off/decline/graduate and the
 * first-match start/complete pair with its cohort. Fire-and-forget; the server
 * drops it outside production and for automated browsers.
 */
export function trackAngelEvent(gameId: string, event: AngelAnalyticsEvent, detail = ""): void {
  if (typeof window === "undefined") return;
  try {
    const body = JSON.stringify({ gameId, event, detail, deviceId: getDeviceId(), automated: navigator.webdriver === true });
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon?.("/api/analytics/angel", blob)) return;
    void fetch("/api/analytics/angel", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    // Best-effort only.
  }
}
