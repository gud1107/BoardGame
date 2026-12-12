"use client";

import { useCallback, useEffect, useRef } from "react";
import type { MiniKind, MiniParticipant } from "./engine";
import type { MiniGameRoom } from "./useMiniGameRoom";

export type SeatedParticipant = MiniParticipant & { seat: number };

/** 승자 발표를 보여 주고 본게임을 여는 데까지 기다리는 시간. */
export const FIRST_PLAYER_REVEAL_MS = 2_800;

/**
 * "선 정하기" 미니게임을 열고, 끝나면 승자의 좌석으로 `onDecided`를 한 번 부른다.
 *
 * 사용법(예: SplendorGame.tsx) — 좌석이 다 차서 자동 시작할 때
 * `if (!decision.begin(mode, seats)) sendGameStart(null)`; 미니게임을 열었으면 끝날 때
 * `onDecided(seat)`에서 `sendGameStart(seat)`. 미니게임 채널이 아직 안 붙었거나 시작이
 * 거부되면 begin이 false를 돌려주므로 호출자는 그냥 기본 방식으로 시작하면 된다.
 */
export function useFirstPlayerDecision({ room, onDecided }: { room: MiniGameRoom; onDecided: (seat: number) => void }) {
  const pendingRef = useRef<{ sid: string; seatOf: Map<string, number> } | null>(null);
  const onDecidedRef = useRef(onDecided);
  useEffect(() => {
    onDecidedRef.current = onDecided;
  }, [onDecided]);

  const { connected, startSession } = room;
  const begin = useCallback(
    (mode: MiniKind | "random", seats: SeatedParticipant[]): boolean => {
      if (mode === "random" || seats.length < 2 || !connected) return false;
      const sid = startSession({
        kind: mode,
        purpose: "first-player",
        participants: seats.map(({ id, name, bot }) => ({ id, name, ...(bot ? { bot: true } : {}) })),
      });
      if (!sid) return false;
      pendingRef.current = { sid, seatOf: new Map(seats.map((s) => [s.id, s.seat])) };
      return true;
    },
    [connected, startSession],
  );

  const view = room.view;
  const doneSid = view?.done && view.winner ? view.start.sid : null;
  const winner = view?.winner ?? null;
  useEffect(() => {
    const pending = pendingRef.current;
    if (!doneSid || !winner || !pending || pending.sid !== doneSid) return;
    const seat = pending.seatOf.get(winner);
    if (seat === undefined) return;
    // pending은 콜백 안에서 비운다 — effect가 다시 돌면(StrictMode 등) 타이머가 새로 걸리도록.
    const t = window.setTimeout(() => {
      if (pendingRef.current?.sid !== doneSid) return;
      pendingRef.current = null;
      onDecidedRef.current(seat);
    }, FIRST_PLAYER_REVEAL_MS);
    return () => window.clearTimeout(t);
  }, [doneSid, winner]);

  /** 미니게임 진행 중인가(방장이 연 선 정하기 판). */
  const deciding = !!view && view.start.purpose === "first-player" && !view.done;
  return { begin, deciding };
}
