import { useCallback, useEffect, useState } from "react";

/**
 * Whether an element (a 3D `<Canvas>`) is anywhere near the viewport. A table scrolled out of
 * view on a phone (reading the log / hand below it) kept drawing 60 frames a second for
 * nobody, starving the page it was scrolled to (2026-12-20 "렉" pass). `margin` keeps it
 * running just before it scrolls back in, so it never shows a stale frame.
 *
 * Returns a callback ref and the flag; starts `true` so the first frames are never held.
 */
export function useOnScreen<T extends Element>(margin = "160px"): [(el: T | null) => void, boolean] {
  const [el, setEl] = useState<T | null>(null);
  const [onScreen, setOnScreen] = useState(true);
  const ref = useCallback((node: T | null) => setEl(node), []);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [el, margin]);
  return [ref, onScreen];
}
