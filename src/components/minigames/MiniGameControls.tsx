"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { MINI_INFO, MINI_KINDS, type MiniKind, type MiniParticipant } from "@/lib/minigames/engine";
import type { MiniGameRoom } from "@/lib/minigames/useMiniGameRoom";

/** 떠 있는 미니게임 버튼/카드 기본 위치 — 채팅 버튼(왼쪽 아래)과 반대편. */
export const DEFAULT_DOCK_ANCHOR = "bottom-4 right-4";

/** 대기실 "선 정하기" 방식. `random`은 지금까지와 같은 게임 기본 방식. */
export type FirstPlayerMode = "random" | MiniKind;

export const FIRST_PLAYER_MODE_LABEL: Record<FirstPlayerMode, string> = {
  random: "🎲 기본(바로 시작)",
  rps: `${MINI_INFO.rps.icon} ${MINI_INFO.rps.label}`,
  dice: `${MINI_INFO.dice.icon} ${MINI_INFO.dice.label}`,
  reaction: `${MINI_INFO.reaction.icon} ${MINI_INFO.reaction.label}`,
  number: `${MINI_INFO.number.icon} ${MINI_INFO.number.label}`,
};

/**
 * 대기실용 "선 정하기" 선택 줄. 방장만 바꿀 수 있고, 나머지에겐 현재 값만 보인다.
 * 좌석이 다 차서 게임이 시작될 때 이 방식으로 미니게임을 먼저 하고 승자가 선이 된다.
 */
export function FirstPlayerModePicker({ value, onChange, canEdit, playerCount }: { value: FirstPlayerMode; onChange: (m: FirstPlayerMode) => void; canEdit: boolean; playerCount: number }) {
  const modes: FirstPlayerMode[] = ["random", ...MINI_KINDS];
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-semibold text-white/60 light:text-slate-500">선(先) 정하기</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="선 정하기 방식">
        {modes.map((m) => {
          const on = m === value;
          const hint = m !== "random" ? MINI_INFO[m].bestFor : "";
          const weak = m === "number" && playerCount === 2;
          return (
            <button
              key={m}
              role="radio"
              aria-checked={on}
              disabled={!canEdit}
              onClick={() => onChange(m)}
              title={hint}
              className={`min-h-9 rounded-full border px-3 py-1 text-xs transition ${
                on
                  ? "border-violet-300 bg-violet-500/25 font-bold text-white light:text-violet-800"
                  : "border-white/15 text-white/70 hover:border-white/35 disabled:hover:border-white/15 light:border-slate-300 light:text-slate-600"
              } ${!canEdit && !on ? "opacity-50" : ""}`}
            >
              {on && <span aria-hidden>✓ </span>}
              {FIRST_PLAYER_MODE_LABEL[m]}
              {weak && <span className="ml-1 text-[10px] opacity-70">(2인은 운)</span>}
            </button>
          );
        })}
      </div>
      {!canEdit && <p className="text-[11px] text-white/40 light:text-slate-400">방장이 정해요</p>}
    </div>
  );
}

/**
 * 자유 미니게임 시작 버튼 묶음(유령 대기실 등). 종류를 고르면 지금 참가자 전원으로 한 판을 연다.
 * 진행 중인 판이 있으면 숨는다(그 판 화면이 대신 보인다).
 */
export function MiniGameLauncher({
  room,
  participants,
  title,
  hint,
  anchorClassName = DEFAULT_DOCK_ANCHOR,
}: {
  room: MiniGameRoom;
  participants: MiniParticipant[];
  title?: string;
  hint?: string;
  /** 화면 고정 위치(채팅 버튼 등과 겹치지 않게 게임마다 조정). MiniGameArena dock과 같은 값을 쓸 것. */
  anchorClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  // 판 화면(MiniGameArena dock)이 떠 있는 동안은 같은 자리를 쓰므로 숨는다.
  if (room.view && !room.dismissed && !room.hostGone) return null;
  const enough = participants.length >= 2;
  const tallyRows = Object.entries(room.tally).sort((a, b) => b[1].wins - a[1].wins);
  if (typeof document === "undefined") return null;

  return createPortal(
    <div className={`fixed z-40 flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 ${anchorClassName}`}>
      {open && (
        <div className="w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl border border-white/15 bg-[#151022]/95 p-3 shadow-2xl backdrop-blur light:border-slate-200 light:bg-white/95">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-bold text-white light:text-slate-900">{title ?? "🎮 미니게임"}</p>
            <button onClick={() => setOpen(false)} aria-label="닫기" className="rounded px-1.5 text-white/60 hover:bg-white/10 light:text-slate-500">
              ✕
            </button>
          </div>
          {hint && <p className="mb-2 text-xs text-white/55 light:text-slate-500">{hint}</p>}
          <p className="mb-2 text-xs text-white/55 light:text-slate-500">참가 {participants.length}명: {participants.map((p) => `${p.bot ? "🤖" : ""}${p.name}`).join(", ") || "없음"}</p>
          <div className="grid grid-cols-2 gap-1.5">
            {MINI_KINDS.map((k) => (
              <button
                key={k}
                disabled={!enough || !room.connected}
                onClick={() => {
                  if (room.startSession({ kind: k, purpose: "free", title, participants })) setOpen(false);
                }}
                className="flex min-h-14 flex-col items-center justify-center rounded-xl border border-white/15 bg-white/5 px-2 py-2 text-white hover:border-white/40 disabled:opacity-40 light:border-slate-200 light:bg-white light:text-slate-800"
              >
                <span className="text-xl" aria-hidden>
                  {MINI_INFO[k].icon}
                </span>
                <span className="text-xs font-semibold">{MINI_INFO[k].label}</span>
              </button>
            ))}
          </div>
          {!enough && <p className="mt-2 text-[11px] text-white/45 light:text-slate-400">2명 이상 모이면 시작할 수 있어요.</p>}
          {tallyRows.length > 0 && (
            <div className="mt-2 border-t border-white/10 pt-2 text-xs text-white/70 light:border-slate-200 light:text-slate-600">
              <p className="mb-1 font-semibold">🏆 이번 방 승수</p>
              {tallyRows.map(([id, row]) => (
                <p key={id} className="flex justify-between">
                  <span>{row.name}</span>
                  <span className="tabular-nums">{row.wins}승</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="min-h-11 rounded-full border border-white/20 bg-violet-700/90 px-4 py-2 text-sm font-bold text-white shadow-lg hover:bg-violet-600"
      >
        🎮 미니게임
      </button>
    </div>,
    document.body,
  );
}
