"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Dispatched on window when the board's layout changes wholesale (fullscreen
 * on/off — `GameFullscreen`): held heights start over from the current one.
 */
export const HELD_HEIGHT_RESET_EVENT = "game:held-height-reset";

/**
 * Keeps a box at the tallest height it has reached, so swapping what's inside
 * (an action panel → a one-line "waiting…" → a result list) never shortens it.
 *
 * Why: in fullscreen the DOM board is zoomed to fit the window height
 * (`GameFullscreen`), so every time a phase panel grows or shrinks the whole
 * board zooms in or out. A slot that only ever grows settles after the first
 * round and the screen stops bouncing.
 *
 * Grow-only between layout changes: the box's own width also follows the
 * fitted zoom, and resetting on that would let the fit and the slot chase each
 * other. It starts over only when the window width changes (rotation, resized
 * window — not the phone address bar, which only moves the height) or on
 * `HELD_HEIGHT_RESET_EVENT` (fullscreen toggled), so a height held for portrait
 * doesn't leave a gap in landscape.
 * Sets `style.minHeight` directly (no React state), so it costs no renders.
 */
export function useHeldMinHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let held = 0;
    let winW = window.innerWidth;
    const hold = () => {
      const h = el.offsetHeight; // layout px: not scaled by an ancestor's CSS zoom
      if (h > held) {
        held = h;
        el.style.minHeight = `${h}px`;
      }
    };
    const reset = () => {
      held = 0;
      el.style.minHeight = "";
      hold();
    };
    const onResize = () => {
      if (window.innerWidth === winW) return;
      winW = window.innerWidth;
      reset();
    };
    hold();
    const ro = new ResizeObserver(hold);
    ro.observe(el);
    window.addEventListener("resize", onResize);
    window.addEventListener(HELD_HEIGHT_RESET_EVENT, reset);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener(HELD_HEIGHT_RESET_EVENT, reset);
    };
  }, []);
  return ref;
}
