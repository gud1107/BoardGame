/**
 * Which detail tier an "auto" 3D scene opens at — the device's remembered verdict.
 *
 * Measured 2026-12-25 (8-seat Avalon table, real GPU, scripts/3d-perf/switch-run.mjs):
 *   opening at high detail  → smooth after 12.8 s (worst frame 1.2 s), then 42 fps on a mid laptop
 *   opening at low detail   → smooth after 1.3 s (worst frame 0.25 s), then 60 fps
 *   low → high mid-game     → ~6.6 s of main-thread freeze (every lit material recompiles for
 *                              shadows, the post-FX chain and VRM outlines build their programs)
 * and on prod a real-time game falling back high → low froze 1.9 s at the moment it switched.
 *
 * So every auto scene opens low, and nothing switches while a game is on screen. While it runs,
 * the probe (qualityProbe.ts) times each frame; a device that has plenty of room at low detail is
 * remembered as "high" and opens high from the next table on, and one that struggles at high is
 * remembered as "low" again. Deliberately free of `three` so boards can import it.
 */

import { useState, useSyncExternalStore } from "react";

export type Tier = "high" | "low";

const KEY = "bg.gfx.verdict.v1";

export const PROBE = {
  /** ignore frames right after a canvas is created — its opening compiles and uploads */
  settleMs: 5000,
  /** one judged window; the verdict needs two windows in a row that agree */
  windowMs: 3000,
  /** at low detail, a median main-thread frame (useFrame callbacks + render) at most this long
   *  leaves room for high detail, which measured 1.3–1.9× the work of low */
  upgradeWorkMs: 6,
  /** …and the frames must really be arriving at ~60 fps (GPU not the bottleneck either) */
  upgradeIntervalMs: 18,
  /** at high detail, a median frame interval this long (≤ 40 fps) sends the device back to low */
  downgradeIntervalMs: 25,
} as const;

/** What one window says: switch the remembered tier, or nothing. */
export function judgeWindow(tier: Tier, medianWorkMs: number, medianIntervalMs: number): Tier | null {
  if (tier === "low") return medianWorkMs <= PROBE.upgradeWorkMs && medianIntervalMs <= PROBE.upgradeIntervalMs ? "high" : null;
  return medianIntervalMs >= PROBE.downgradeIntervalMs ? "low" : null;
}

export function median(xs: readonly number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function readVerdict(): Tier | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as { tier?: unknown } | null;
    return v?.tier === "high" || v?.tier === "low" ? v.tier : null;
  } catch {
    return null;
  }
}

export function recordVerdict(tier: Tier, detail: { workMs: number; intervalMs: number }) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ tier, at: Date.now(), workMs: Math.round(detail.workMs * 10) / 10, intervalMs: Math.round(detail.intervalMs * 10) / 10 }));
  } catch {
    /* private mode — the next table opens low again, which is the safe side */
  }
}

/** The tier an auto scene opens at: high only once this device has proved it has room for it. */
export function autoTier(): Tier {
  return typeof window !== "undefined" && readVerdict() === "high" ? "high" : "low";
}

/**
 * The player's own choice in the ••• menu ("🎨 3D 화질"), shared by every game. "auto" follows
 * {@link autoTier}; "high" / "low" override it, also for the real-time games' own "자동".
 */
export type DetailPref = "auto" | Tier;

const PREF_KEY = "bg.gfx.pref.v1";
const prefListeners = new Set<() => void>();

export function readDetailPref(): DetailPref {
  try {
    const v = window.localStorage.getItem(PREF_KEY);
    return v === "high" || v === "low" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function writeDetailPref(pref: DetailPref) {
  try {
    if (pref === "auto") window.localStorage.removeItem(PREF_KEY);
    else window.localStorage.setItem(PREF_KEY, pref);
  } catch {
    /* private mode — the choice still applies until the page reloads */
  }
  prefListeners.forEach((f) => f());
}

function subscribeDetailPref(onChange: () => void) {
  prefListeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === PREF_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    prefListeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** The ••• menu choice, live (another tab changing it counts too). */
export function useDetailPref(): DetailPref {
  return useSyncExternalStore(subscribeDetailPref, readDetailPref, () => "auto");
}

/** The tier an auto scene opens at, after the player's own choice. */
export function savedTier(): Tier {
  if (typeof window === "undefined") return "low";
  const pref = readDetailPref();
  return pref === "auto" ? autoTier() : pref;
}

/**
 * {@link savedTier} read once when the board mounts — a verdict the probe records mid-game must
 * not flip the scene that is on screen (that switch is the freeze this file exists to avoid).
 */
export function useOpeningTier(): Tier {
  const [tier] = useState(savedTier);
  return tier;
}

let active: Tier | null = null;

/** Boards report the tier their scene is drawn at, so the probe knows what its timings mean. */
export function noteActiveTier(tier: Tier): Tier {
  active = tier;
  return tier;
}

export function activeTier(): Tier | null {
  return active;
}
