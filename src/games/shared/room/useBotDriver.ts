"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
 * Conservative: while anyone in presence still carries `isHost: true`, nothing
 * changes — only the creator drives. Once no one has for
 * `DISCONNECT_VOTE_GRACE_MS` (a phone flipping apps comes back sooner), a
 * connected human takes over — the one whose device is in the best shape to
 * do it (`driverScore`):
 *
 *  1. Tab on screen. A backgrounded tab's timers are throttled to about once
 *     a minute, so bots "think" for a minute per move — by far the biggest
 *     cause of slow bot turns. Visible always beats hidden.
 *  2. Not busy. Measured main-thread lag (how late a 1s timer fires) — a
 *     phone that's struggling with the 3D table shouldn't also run bot AI.
 *  3. Hardware and network hints: CPU cores, device memory, data saver,
 *     effective connection type / RTT where the browser exposes them.
 *
 * While the host is away every client broadcasts its score every few seconds
 * on the game's existing realtime channel (`bot-driver-score`); everyone picks
 * the same best seat (ties → lowest seat). The current driver keeps the job
 * unless someone beats it by `SWITCH_MARGIN`, so scores jittering doesn't
 * bounce the role around. With no scores yet (or no channel passed) it falls
 * back to the lowest connected seat — the rule the 19 `canDriveBots` games
 * already use. The game page shows a banner while the host is away.
 */

type SeatLike = string | number;
type OccupantLike = { seat?: SeatLike | null; isHost?: boolean };
type ChannelLike = {
  on: (type: "broadcast", filter: { event: string }, cb: (msg: { payload?: unknown }) => void) => unknown;
  send: (msg: { type: "broadcast"; event: string; payload: unknown }) => unknown;
};

const EVENT = "bot-driver-score";
const SCORE_EVERY_MS = 4000;
const SCORE_FRESH_MS = 12_000;
/** A challenger must beat the current driver by this much to take over. */
export const SWITCH_MARGIN = 25;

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

const seatKey = (s: SeatLike) => String(s);
function seatLess(a: SeatLike, b: SeatLike): boolean {
  return typeof a === "number" && typeof b === "number" ? a < b : String(a) < String(b);
}

function lowestSeat(occupants: readonly OccupantLike[]): SeatLike | null {
  const seats = occupants.map((o) => o.seat).filter((s): s is SeatLike => s !== null && s !== undefined);
  if (seats.length === 0) return null;
  return seats.reduce((a, b) => (seatLess(b, a) ? b : a));
}

/** Device signals that go into `driverScore` (all optional — browsers expose different subsets). */
export interface DriverSignals {
  visible: boolean;
  /** Main-thread lag in ms (how late a timer fired), smoothed. */
  lagMs: number;
  cores?: number;
  memoryGb?: number;
  saveData?: boolean;
  effectiveType?: string;
  rttMs?: number;
}

/** Higher = better placed to run bots. Visibility dominates; the rest breaks ties. */
export function driverScore(s: DriverSignals): number {
  let score = s.visible ? 100 : 0;
  score -= Math.min(40, Math.max(0, s.lagMs - 50) / 10);
  score += Math.min(s.cores ?? 4, 8) * 3;
  score += Math.min(s.memoryGb ?? 4, 8) * 1.5;
  if (s.saveData) score -= 15;
  if (s.effectiveType === "2g" || s.effectiveType === "slow-2g") score -= 25;
  else if (s.effectiveType === "3g") score -= 10;
  if (s.rttMs) score -= Math.min(20, s.rttMs / 25);
  return Math.round(score);
}

/**
 * Pure part, for tests: which connected seat should drive, given the fresh
 * scores we know of and who is driving now. Falls back to the lowest seat.
 */
export function chooseDriverSeat(
  occupants: readonly OccupantLike[],
  scores: ReadonlyMap<string, number>,
  currentDriver: SeatLike | null,
): SeatLike | null {
  const seats = occupants.map((o) => o.seat).filter((s): s is SeatLike => s !== null && s !== undefined);
  const scored = seats.filter((s) => scores.has(seatKey(s)));
  if (scored.length === 0) return lowestSeat(occupants);
  let best = scored[0];
  for (const s of scored) {
    const d = scores.get(seatKey(s))! - scores.get(seatKey(best))!;
    if (d > 0 || (d === 0 && seatLess(s, best))) best = s;
  }
  if (currentDriver !== null && scored.some((s) => seatKey(s) === seatKey(currentDriver))) {
    const cur = scores.get(seatKey(currentDriver))!;
    if (scores.get(seatKey(best))! - cur < SWITCH_MARGIN) return currentDriver;
  }
  return best;
}

/** Pure part, for tests: may this client drive bots right now? */
export function decideBotDriver(args: {
  isHost: boolean;
  hostAway: boolean;
  occupants: readonly OccupantLike[];
  mySeat: SeatLike | null;
  driverSeat?: SeatLike | null;
}): boolean {
  if (args.isHost) return true;
  if (!args.hostAway || args.mySeat === null) return false;
  const present = (s: SeatLike | null | undefined) =>
    s !== null && s !== undefined && args.occupants.some((o) => o.seat !== null && o.seat !== undefined && seatKey(o.seat) === seatKey(s));
  // A driver who just left falls back to the lowest seat until scores catch up.
  const driver = present(args.driverSeat) ? args.driverSeat! : lowestSeat(args.occupants);
  return driver !== null && seatKey(driver) === seatKey(args.mySeat);
}

// One realtime binding per channel (realtime-js has no `off`), fanned out to
// whichever hook instances are listening right now.
const fanout = new WeakMap<object, Set<(payload: { seat: SeatLike; score: number }) => void>>();
function listen(channel: ChannelLike, cb: (payload: { seat: SeatLike; score: number }) => void): () => void {
  let subs = fanout.get(channel);
  if (!subs) {
    const set = new Set<(payload: { seat: SeatLike; score: number }) => void>();
    subs = set;
    fanout.set(channel, set);
    channel.on("broadcast", { event: EVENT }, ({ payload }) => {
      const p = payload as { seat?: SeatLike; score?: number } | undefined;
      if (p && (typeof p.seat === "number" || typeof p.seat === "string") && typeof p.score === "number") {
        set.forEach((fn) => fn({ seat: p.seat as SeatLike, score: p.score as number }));
      }
    });
  }
  subs.add(cb);
  return () => subs.delete(cb);
}

function readSignals(lagMs: number): DriverSignals {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean; effectiveType?: string; rtt?: number };
  };
  return {
    visible: document.visibilityState === "visible",
    lagMs,
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory,
    saveData: nav.connection?.saveData,
    effectiveType: nav.connection?.effectiveType,
    rttMs: nav.connection?.rtt,
  };
}

export function useBotDriver({
  isHost,
  occupants,
  mySeat,
  playing,
  channelRef,
}: {
  isHost: boolean;
  occupants: readonly OccupantLike[];
  mySeat: SeatLike | null;
  playing: boolean;
  /** The game's realtime channel — lets clients compare device scores. Without it: lowest seat drives. */
  channelRef?: { readonly current: unknown };
}): boolean {
  const hostPresent = occupants.some((o) => o.isHost);
  const watching = playing && !isHost && !hostPresent;
  const [graceOver, setGraceOver] = useState(false);
  const [driverSeat, setDriverSeat] = useState<SeatLike | null>(null);
  // Kept across presence changes so a re-run doesn't forget everyone's score
  // (with only its own score left, every client would briefly pick itself).
  const scoresRef = useRef(new Map<string, { score: number; at: number }>());
  const driverRef = useRef<SeatLike | null>(null);

  useEffect(() => {
    if (!watching) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setGraceOver(false);
      return;
    }
    const t = window.setTimeout(() => setGraceOver(true), DISCONNECT_VOTE_GRACE_MS);
    return () => window.clearTimeout(t);
  }, [watching]);

  // Score exchange — starts as soon as the host is missing, so the best
  // driver is already known when the grace period ends.
  const occupantKey = occupants.map((o) => `${o.seat}`).join(",");
  useEffect(() => {
    const channel = (channelRef?.current ?? null) as ChannelLike | null;
    if (!watching || mySeat === null || !channel) return;
    const scores = scoresRef.current;
    let lag = 0;
    let expected = Date.now() + 1000;
    const recompute = () => {
      const now = Date.now();
      const fresh = new Map<string, number>();
      for (const [k, v] of scores) if (now - v.at < SCORE_FRESH_MS) fresh.set(k, v.score);
      driverRef.current = chooseDriverSeat(occupants, fresh, driverRef.current);
      setDriverSeat(driverRef.current);
    };
    const sendMine = () => {
      const score = driverScore(readSignals(lag));
      scores.set(seatKey(mySeat), { score, at: Date.now() });
      channel.send({ type: "broadcast", event: EVENT, payload: { seat: mySeat, score } });
      recompute();
    };
    const stop = listen(channel, ({ seat, score }) => {
      scores.set(seatKey(seat), { score, at: Date.now() });
      recompute();
    });
    const lagTimer = window.setInterval(() => {
      const now = Date.now();
      lag = lag * 0.7 + Math.max(0, now - expected) * 0.3;
      expected = now + 1000;
    }, 1000);
    const sendTimer = window.setInterval(sendMine, SCORE_EVERY_MS);
    const onVis = () => sendMine();
    document.addEventListener("visibilitychange", onVis);
    sendMine();
    return () => {
      stop();
      window.clearInterval(lagTimer);
      window.clearInterval(sendTimer);
      document.removeEventListener("visibilitychange", onVis);
    };
    // occupantKey stands in for `occupants` (new array identity every presence sync).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watching, mySeat, channelRef, occupantKey]);

  useEffect(() => {
    if (watching) return;
    // Host back (or match over): forget the away-time scores and driver.
    scoresRef.current.clear();
    driverRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDriverSeat(null);
  }, [watching]);

  const hostAway = watching && graceOver;
  const iDrive = decideBotDriver({ isHost, hostAway, occupants, mySeat, driverSeat });

  useEffect(() => {
    publish(hostAway ? { away: true, iDrive } : OFF);
  }, [hostAway, iDrive]);
  useEffect(() => () => publish(OFF), []);

  return iDrive;
}
