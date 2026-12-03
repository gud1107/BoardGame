/**
 * Presence `leave` → wait a moment before treating it as a real disconnect.
 *
 * A phone that flips to another app for a second, a CPU-starved tab, or a
 * Wi-Fi→LTE hand-off drops the realtime socket and re-joins a few seconds
 * later. Every turn-based room used to open the "연결이 끊겼어요 — AI로
 * 바꿀까요?" vote on the very first `leave`, so a player who was back two
 * seconds later still got voted off. Real-time rooms already wait
 * (`LEAVE_GRACE_MS`); this gives turn-based rooms the same grace.
 *
 * After `DISCONNECT_VOTE_GRACE_MS`, anyone whose device — or seat/role — is
 * in the channel's presence again is dropped, and `onStillGone` gets only the
 * players who really stayed away (not called when none did).
 */

export const DISCONNECT_VOTE_GRACE_MS = 8000;

type PresenceLike = { deviceId?: string; seat?: unknown; role?: unknown };
type PresenceChannel = { presenceState: () => Record<string, unknown[]>; state?: string };

export function isBackInPresence(left: PresenceLike, present: readonly PresenceLike[]): boolean {
  return present.some(
    (p) =>
      (left.deviceId !== undefined && p.deviceId === left.deviceId) ||
      (left.seat !== undefined && left.seat !== null && p.seat === left.seat) ||
      (left.role !== undefined && left.role !== null && p.role === left.role),
  );
}

export function afterDisconnectGrace<T>(
  channel: PresenceChannel,
  leftPresences: readonly T[],
  onStillGone: (stillGone: T[]) => void,
  graceMs: number = DISCONNECT_VOTE_GRACE_MS,
): void {
  if (leftPresences.length === 0) return;
  setTimeout(() => {
    // Channel torn down (left the room / unmounted) — nothing to vote on.
    if (channel.state !== undefined && channel.state !== "joined") return;
    const present = Object.values(channel.presenceState()).flat() as PresenceLike[];
    const stillGone = leftPresences.filter((p) => !isBackInPresence(p as PresenceLike, present));
    if (stillGone.length > 0) onStillGone(stillGone);
  }, graceMs);
}
