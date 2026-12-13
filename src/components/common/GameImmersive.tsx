"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Immersion helpers for the shared game page (2026-12-14 "몰입 경험" pass):
 * screen wake lock, leave-on-refresh warning, landscape lock for realtime
 * games, "🔔 내 차례" tab-title alert, idle dimming of the fullscreen bar and
 * the "움직임 줄이기" preference. Each one is best-effort: unsupported
 * browsers simply skip it.
 */

/* ── 화면 꺼짐 방지 ────────────────────────────────────────────────────── */

type WakeLockSentinelLike = { release: () => Promise<void>; addEventListener?: (t: "release", f: () => void) => void };
type WakeLockNav = Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> } };

/** Keeps a phone's screen on while `on` (waiting for others' turns shouldn't let it sleep and drop the connection). */
export function useScreenWakeLock(on: boolean) {
  useEffect(() => {
    const nav = navigator as WakeLockNav;
    if (!on || !nav.wakeLock) return;
    let lock: WakeLockSentinelLike | null = null;
    let alive = true;
    const acquire = () => {
      if (document.visibilityState !== "visible" || lock) return;
      nav.wakeLock!.request("screen").then(
        (l) => {
          if (!alive) return void l.release().catch(() => {});
          lock = l;
          l.addEventListener?.("release", () => {
            if (lock === l) lock = null;
          });
        },
        () => {}, // battery saver / permissions policy
      );
    };
    // the browser drops the lock whenever the tab is hidden → take it again on return
    const onVis = () => acquire();
    acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release().catch(() => {});
      lock = null;
    };
  }, [on]);
}

/* ── 새로고침·탭 닫기 경고 ───────────────────────────────────────────────── */

/**
 * Online rooms set `html[data-match-live]` while a match is running
 * (useActiveRoomListing). Refresh/close then asks first. The back gesture is
 * already trapped per game by `useGameLeaveGuard`.
 */
export function setMatchLive(live: boolean) {
  const root = document.documentElement;
  if (live) root.dataset.matchLive = "1";
  else delete root.dataset.matchLive;
}

export function isMatchLive(): boolean {
  return typeof document !== "undefined" && !!document.documentElement.dataset.matchLive;
}

export function useUnloadWarning(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const onBefore = (e: BeforeUnloadEvent) => {
      if (!isMatchLive()) return;
      e.preventDefault();
      e.returnValue = ""; // older Chrome/Safari need it set to show the prompt
    };
    window.addEventListener("beforeunload", onBefore);
    return () => window.removeEventListener("beforeunload", onBefore);
  }, [on]);
}

/* ── 실시간 게임: 가로 고정 ──────────────────────────────────────────────── */

type LockableOrientation = ScreenOrientation & { lock?: (o: "landscape") => Promise<void>; unlock?: () => void };

const isPhone = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches && Math.min(window.screen.width, window.screen.height) < 600;

/**
 * Realtime games on a phone: lock to landscape while in native fullscreen
 * (Android allows it only then); returns true while a portrait phone should
 * be told to turn sideways (lock unavailable, e.g. iPhone).
 */
export function useLandscapeLock(on: boolean): boolean {
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    if (!on || !isPhone()) return;
    const o = screen.orientation as LockableOrientation | undefined;
    const tryLock = () => {
      if (document.fullscreenElement) void o?.lock?.("landscape").catch(() => {});
    };
    const read = () => setPortrait(window.innerHeight > window.innerWidth);
    tryLock();
    read();
    document.addEventListener("fullscreenchange", tryLock);
    window.addEventListener("resize", read);
    return () => {
      document.removeEventListener("fullscreenchange", tryLock);
      window.removeEventListener("resize", read);
      try {
        o?.unlock?.();
      } catch {
        /* not locked */
      }
      setPortrait(false);
    };
  }, [on]);
  return on && portrait;
}

/* ── 다른 탭에 있을 때 "🔔 내 차례" ──────────────────────────────────────── */

/** Phrases boards show when it's this player's move. */
export const MY_TURN_RE = /(내|당신의?|나의) ?(차례|턴|순서)(?!가 아니|이 아니)/;

/**
 * While the tab is hidden, watch the board for a "내 차례" line that wasn't
 * there when the player left, then flash the tab title until they return.
 */
export function useTurnTitleAlert(contentRef: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const el = contentRef.current;
    if (!on || !el) return;
    const original = document.title;
    let mo: MutationObserver | null = null;
    let flash: ReturnType<typeof setInterval> | null = null;
    let pending: ReturnType<typeof setTimeout> | null = null;
    let hadTurnText = false;
    // innerText: only what is on screen (a hidden rules panel saying "내 차례에…" must not count)
    const hasTurn = () => MY_TURN_RE.test(el.innerText ?? el.textContent ?? "");
    const stop = () => {
      mo?.disconnect();
      mo = null;
      if (pending) clearTimeout(pending);
      pending = null;
      if (flash) clearInterval(flash);
      flash = null;
      document.title = original;
    };
    const alert = () => {
      if (flash) return;
      mo?.disconnect();
      let tick = false;
      document.title = "🔔 내 차례!";
      flash = setInterval(() => {
        tick = !tick;
        document.title = tick ? original : "🔔 내 차례!";
      }, 1000);
    };
    const check = () => {
      pending = null;
      const now = hasTurn();
      if (now && !hadTurnText) alert();
      hadTurnText = now;
    };
    const onVis = () => {
      if (document.visibilityState === "visible") return stop();
      hadTurnText = hasTurn();
      mo = new MutationObserver(() => {
        if (!pending) pending = setTimeout(check, 500); // boards re-render a lot — read at most twice a second
      });
      mo.observe(el, { childList: true, subtree: true, characterData: true });
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      stop();
    };
  }, [contentRef, on]);
}

/* ── 전체화면 윗줄: 가만히 있으면 흐리게 ─────────────────────────────────── */

/** True after `ms` without pointer/keyboard activity (only while `on`). */
export function useIdle(on: boolean, ms = 3000): boolean {
  const [idle, setIdle] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!on) return;
    const wake = () => {
      setIdle(false);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setIdle(true), ms);
    };
    wake();
    const evs = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
    for (const e of evs) window.addEventListener(e, wake, { passive: true });
    return () => {
      for (const e of evs) window.removeEventListener(e, wake);
      if (timer.current) clearTimeout(timer.current);
      setIdle(false);
    };
  }, [on, ms]);
  return on && idle;
}

/* ── 움직임 줄이기 ──────────────────────────────────────────────────────── */

const MOTION_KEY = "reduce-motion-pref";

/** In-app "움직임 줄이기" (on top of the OS setting): sets html[data-reduce-motion]. */
export function readReduceMotionPref(): boolean {
  try {
    return localStorage.getItem(MOTION_KEY) === "on";
  } catch {
    return false;
  }
}

export function applyReduceMotionPref(on: boolean, persist = true) {
  if (persist) {
    try {
      localStorage.setItem(MOTION_KEY, on ? "on" : "off");
    } catch {
      /* private mode */
    }
  }
  const root = document.documentElement;
  if (on) root.dataset.reduceMotion = "1";
  else delete root.dataset.reduceMotion;
}
