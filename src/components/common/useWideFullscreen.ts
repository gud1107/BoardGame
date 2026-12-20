"use client";

import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";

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

/**
 * Ref for the right-hand controls column of a side-by-side fullscreen
 * layout: caps its height at the room left between its top and the bottom of
 * the window, so the column scrolls inside instead of pushing the page past the
 * fold (1366×768: the lot/bid stack of 최고의 투자 ran 219px below the screen),
 * leaving room for whatever the board shows under the row.
 * Pair it with `overflow-y-auto`; keep a must-see row in view with `sticky bottom-0`.
 */
export function useFitToWindowBottom<T extends HTMLElement>(on: boolean, gap = 4): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const box = ref.current;
    if (!on || !box) return;
    const fit = () => {
      const top = box.getBoundingClientRect().top + window.scrollY;
      const h = `${Math.max(320, Math.floor(window.innerHeight - top - spaceBelow(box.parentElement) - gap))}px`;
      if (box.style.maxHeight !== h) box.style.maxHeight = h;
    };
    fit();
    // Whatever sits above the column (an opened rulebook, a banner) moves its top.
    const ro = new ResizeObserver(fit);
    ro.observe(document.body);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
      box.style.maxHeight = "";
    };
  }, [on, gap]);
  return ref;
}

/**
 * Height the page draws under `row` (the side-by-side grid): later siblings, paddings and
 * borders of each ancestor up to the page column. Measured from the row, not the capped
 * column inside it, so it doesn't move as the cap does. A side-by-side parent (flex row)
 * adds only its padding: a taller neighbour there (최고의 투자's rule sidebar) isn't below.
 */
function spaceBelow(row: HTMLElement | null): number {
  let below = 0;
  for (let n = row; n && !n.matches("[data-game-column]"); ) {
    const p: HTMLElement | null = n.parentElement;
    if (!p) break;
    const cs = getComputedStyle(p);
    const pad = parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
    if (cs.display.includes("flex") && cs.flexDirection.startsWith("row")) {
      below += pad;
    } else {
      let last = n.getBoundingClientRect().bottom;
      for (const c of p.children) {
        const pos = getComputedStyle(c).position;
        if (pos === "absolute" || pos === "fixed") continue;
        last = Math.max(last, c.getBoundingClientRect().bottom + parseFloat(getComputedStyle(c).marginBottom));
      }
      // Up to the last child, not the parent's bottom: a stretched parent's empty tail isn't content.
      below += last - n.getBoundingClientRect().bottom + pad;
    }
    n = p;
  }
  return Math.max(0, below);
}

/** The largest <canvas> inside `root` (the board's main drawing surface). */
function largestCanvas(root: HTMLElement): HTMLCanvasElement | null {
  let best: HTMLCanvasElement | null = null;
  let area = 0;
  for (const c of root.querySelectorAll("canvas")) {
    const r = c.getBoundingClientRect();
    if (r.width * r.height > area) {
      area = r.width * r.height;
      best = c;
    }
  }
  return best;
}

/**
 * For a board column capped at a fixed width (`max-w-[432px]`) whose main 2D
 * canvas scales with that width. Page fullscreen doesn't zoom canvas boards, so
 * on a monitor those boards stayed phone-sized in the middle of the screen
 * (멍냥 방어선: 432px on 1920×1080). While fullscreen is on this lifts the cap
 * just enough for the column to reach the bottom of the window — the canvas's
 * own aspect decides the width — and never below `basePx`, or `minPx` where
 * shrinking is safe (a short 1366×768 screen: the board gets a bit smaller
 * instead of the page scrolling).
 *
 * Measures the canvas, not the column: a canvas sized in React state lags the
 * column by a render, and both its width and height come from the same render.
 */
export function useFullscreenGrowWidth(ref: RefObject<HTMLElement | null>, basePx: number, minPx = basePx, gap = 8): boolean {
  const on = useGameFullscreenOn();
  useEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    let raf = 0;
    const fit = () => {
      raf = 0;
      const cv = largestCanvas(el);
      if (!cv) return;
      const c = cv.getBoundingClientRect();
      const w0 = el.getBoundingClientRect().width;
      if (c.height < 60 || w0 <= 0) return;
      const free = window.innerHeight - (el.getBoundingClientRect().bottom + window.scrollY) - spaceBelow(el) - gap;
      const want = Math.max(minPx, Math.floor(w0 - c.width + (c.width * (c.height + free)) / c.height));
      const cur = parseFloat(el.style.maxWidth) || 0;
      if (Math.abs(want - cur) > 6) el.style.maxWidth = `${want}px`;
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(fit);
    };
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    ro.observe(document.body);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", schedule);
      el.style.maxWidth = "";
    };
  }, [on, ref, minPx, gap]);
  return on;
}
