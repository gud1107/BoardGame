"use client";

import { useSyncExternalStore } from "react";

/** Narrowest window that gets the side-by-side fullscreen layout. */
export const WIDE_FS_MIN_W = 1100;

/** True while the page-level ⛶ fullscreen is on (GameFullscreen sets `html[data-game-full]`) on a wide, landscape screen. */
export function isWideFullscreen(): boolean {
  if (typeof document === "undefined") return false;
  if (!("gameFull" in document.documentElement.dataset)) return false;
  return window.innerWidth >= WIDE_FS_MIN_W && window.innerWidth >= window.innerHeight * 1.3;
}

function subscribe(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-game-full"] });
  window.addEventListener("resize", onChange);
  return () => {
    mo.disconnect();
    window.removeEventListener("resize", onChange);
  };
}

/**
 * Boards with a 3D view on top and tall controls underneath use this to switch,
 * in page fullscreen on a desktop-shaped screen, to "3D on the left, controls
 * on the right" — stacked, they ran far past the bottom of a 1080p monitor.
 */
export function useWideFullscreen(): boolean {
  return useSyncExternalStore(subscribe, isWideFullscreen, () => false);
}

function isGameFullscreen(): boolean {
  return typeof document !== "undefined" && "gameFull" in document.documentElement.dataset;
}

/** True while the page-level ⛶ fullscreen is on (any screen size). */
export function useGameFullscreenOn(): boolean {
  return useSyncExternalStore(subscribe, isGameFullscreen, () => false);
}
