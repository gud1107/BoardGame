"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { DISCONNECT_VOTE_GRACE_MS } from "./disconnectGrace";

/**
 * Who runs the bots' turns when the room's creator is gone (2026-12-25).
 *
 * 65 turn-based rooms gated `useBotAutoplay` on `isHost` — the client that
 * *created* the room. `isHost` is fixed at entry, so if that player crashed
 * (error screen → 다시 시도 remounts the game and resets it) or closed the tab,
 * and came back through the invite code, they rejoined as a guest and no
 * client ran bots any more: every bot turn, and every seat converted by a
 * takeover vote, froze for the rest of the match with nothing on screen.
 *
 * Same rule the 19 games with `canDriveBots` already use (see DalmutiGame),
 * made conservative: while anyone in presence still carries `isHost: true`,
 * nothing changes — only the creator drives. Once no one has for
 * `DISCONNECT_VOTE_GRACE_MS` (a phone flipping apps comes back sooner), the
 * connected human with the lowest seat takes over. Every client derives the
 * same answer from presence, so no extra messages are needed. While the host
 * is away, the game page shows a banner (`HostAwayBanner`).
 */

type SeatLike = string | number;
type OccupantLike = { seat?: SeatLike | null; isHost?: boolean };

export interface HostAwayInfo {
  away: boolean;
  /** This client is the one running the bots now. */
  iDrive: boolean;
}

const OFF: HostAwayInfo = { away: false, iDrive: false };
let current: HostAwayInfo = OFF;
const listeners = new Set<() => void>();

function publish(next: HostAwayInfo) {
  if (next.away === current.away && next.iDrive === current.iDrive) return;
  current = next;
  listeners.forEach((l) => l());
}

export function useHostAwayInfo(): HostAwayInfo {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => OFF,
  );
}

function lowestSeat(occupants: readonly OccupantLike[]): SeatLike | null {
  const seats = occupants.map((o) => o.seat).filter((s): s is SeatLike => s !== null && s !== undefined);
  if (seats.length === 0) return null;
  return seats.reduce((a, b) => (typeof a === "number" && typeof b === "number" ? (b < a ? b : a) : String(b) < String(a) ? b : a));
}

/** Pure part, for tests: may this client drive bots right now? */
export function decideBotDriver(args: {
  isHost: boolean;
  hostAway: boolean;
  occupants: readonly OccupantLike[];
  mySeat: SeatLike | null;
}): boolean {
  if (args.isHost) return true;
  if (!args.hostAway || args.mySeat === null) return false;
  return lowestSeat(args.occupants) === args.mySeat;
}

export function useBotDriver({
  isHost,
  occupants,
  mySeat,
  playing,
}: {
  isHost: boolean;
  occupants: readonly OccupantLike[];
  mySeat: SeatLike | null;
  playing: boolean;
}): boolean {
  const hostPresent = occupants.some((o) => o.isHost);
  const watching = playing && !isHost && !hostPresent;
  const [graceOver, setGraceOver] = useState(false);

  useEffect(() => {
    if (!watching) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setGraceOver(false);
      return;
    }
    const t = window.setTimeout(() => setGraceOver(true), DISCONNECT_VOTE_GRACE_MS);
    return () => window.clearTimeout(t);
  }, [watching]);

  const hostAway = watching && graceOver;
  const iDrive = decideBotDriver({ isHost, hostAway, occupants, mySeat });

  useEffect(() => {
    publish(hostAway ? { away: true, iDrive } : OFF);
  }, [hostAway, iDrive]);
  useEffect(() => () => publish(OFF), []);

  return iDrive;
}
