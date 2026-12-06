/**
 * Room clocks tick every 200–250ms so timeouts fire on time, but most boards only show a
 * whole-second countdown. Re-rendering the room (and its 3D table) 4×/s for a number that
 * changes once a second is the "렉" users notice on turn-based 3D games.
 *
 * Use as `setNowMs((prev) => secondTick(prev, now, anchorRef.current))`: it keeps the previous
 * value (so React skips the render) until the shown second changes. `anchor` is the deadline or
 * the phase start the countdown is measured from, so `ceil((deadline - nowMs) / 1000)` steps at
 * exactly the same moments as before; with no anchor it steps on wall-clock seconds.
 */
export function secondTick(prev: number, now: number, anchor: number | null): number {
  const base = anchor ?? 0;
  return Math.floor((prev - base) / 1000) === Math.floor((now - base) / 1000) ? prev : now;
}
