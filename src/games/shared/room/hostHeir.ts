/** How long one candidate gets to take the game over before the next one tries. */
export const HEIR_TURN_MS = 2500;

/**
 * Which seat should take over a real-time game whose host device vanished.
 *
 * `seats` are the people still in the room; the lowest seat goes first, or
 * `first` when it is among them. A candidate can be present yet unable to take
 * over: someone who has just reloaded is back in the room but holds no game
 * state, and used to leave everybody waiting for them forever (a host who
 * reloaded within the grace period, 2026-12-26). So each candidate has
 * `HEIR_TURN_MS`; a snapshot from the new host resets the caller's clock.
 *
 * @param overdueMs time since the grace period ran out (negative while it runs)
 * @returns the seat whose turn it is, or -1 when nobody is left
 */
export function hostHeir(seats: number[], overdueMs: number, first?: number): number {
  const order = [...new Set(seats)].sort((a, b) => Number(b === first) - Number(a === first) || a - b);
  if (!order.length) return -1;
  return order[Math.floor(Math.max(0, overdueMs) / HEIR_TURN_MS) % order.length];
}
