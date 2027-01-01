"use client";

import type { MouseEvent, PointerEvent } from "react";
import { FLOORS } from "./engine";

/**
 * The car's operating panel under the scene: floor display, floor lamps and the two door buttons.
 * ◀▶ 열림 holds the doors for the passenger (let in), ▶◀ 닫힘 shuts them. Right after a press the
 * other button still turns it around: 닫힘 slams the doors on whoever is dashing in, 열림 catches
 * the closing doors. The same two buttons on the wall of the scene call the same handler.
 */

export type DoorKey = "open" | "close";
export type LiftDir = "up" | "down" | null;

export interface DoorControls {
  /** which button is lit (just pressed) — while the other one is still enabled, it can be turned around */
  lit: DoorKey | null;
  canOpen: boolean;
  canClose: boolean;
  onPress: (key: DoorKey) => void;
}

/**
 * Fires the moment the finger or mouse button goes down, not on release: a click waits for the
 * release and is lost when the finger slides a little. onClick stays for keyboard / assistive
 * presses only (detail 0), so one press never counts twice.
 */
export function pressHandlers(press: () => void) {
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button === 0) press();
    },
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) press();
    },
  };
}

export const DOOR_KEY_LABEL: Record<DoorKey, string> = { open: "열림", close: "닫힘" };

/** ◀|▶ / ▶|◀ — drawn, because the emoji arrows look different on every device */
export function DoorIcon({ k, className }: { k: DoorKey; className?: string }) {
  return (
    <svg viewBox="0 0 40 24" className={className} aria-hidden fill="currentColor">
      <rect x={18.6} y={2} width={2.8} height={20} rx={1} />
      {k === "open" ? <path d="M15,4 L15,20 L3,12Z M25,4 L25,20 L37,12Z" /> : <path d="M3,4 L3,20 L15,12Z M37,4 L37,20 L25,12Z" />}
    </svg>
  );
}

const KEY_STYLE: Record<DoorKey, { lit: string; glow: string; ring: string; sub: string; flip: string; key: string }> = {
  open: { lit: "#6ee7b7", glow: "rgba(52,211,153,.75)", ring: "#34d399", sub: "사람 — 태우기", flip: "다시 열기!", key: "1" },
  close: { lit: "#fda4af", glow: "rgba(251,113,133,.75)", ring: "#fb7185", sub: "괴물 — 안 태우기", flip: "지금 막기!", key: "2" },
};

function DoorButton({ k, lit, enabled, flip, onPress }: { k: DoorKey; lit: boolean; enabled: boolean; flip: boolean; onPress: (k: DoorKey) => void }) {
  const s = KEY_STYLE[k];
  const sub = flip ? s.flip : s.sub;
  return (
    <button
      {...pressHandlers(() => onPress(k))}
      disabled={!enabled}
      aria-label={`${DOOR_KEY_LABEL[k]} 버튼 (${sub})`}
      className={`flex min-h-16 touch-manipulation select-none items-center justify-center gap-2.5 rounded-xl px-2 py-2 transition duration-75 ${enabled || lit ? "" : "opacity-45"} ${enabled ? "hover:brightness-125 active:translate-y-0.5" : ""}`}
      style={{
        background: "linear-gradient(180deg,#5b6068,#3a3e45 55%,#2b2e34)",
        boxShadow: lit ? `inset 0 3px 8px rgba(0,0,0,.65), 0 0 18px ${s.glow}` : "inset 0 1px 0 rgba(255,255,255,.25), 0 3px 0 #15171a, 0 5px 10px rgba(0,0,0,.5)",
        transform: lit ? "translateY(2px)" : undefined,
      }}
    >
      <span
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        style={{ background: lit ? s.lit : "#101215", color: lit ? "#0b0d10" : s.lit, border: `2px solid ${s.ring}`, boxShadow: lit ? `0 0 14px ${s.glow}` : "inset 0 2px 5px rgba(0,0,0,.8)" }}
      >
        <DoorIcon k={k} className="h-5 w-7" />
      </span>
      <span className="text-left leading-tight">
        <b className="block text-lg font-black" style={{ color: "#ffffff" }}>
          {DOOR_KEY_LABEL[k]}
        </b>
        <span className="block whitespace-nowrap text-[11px] font-semibold" style={{ color: flip ? s.lit : "rgba(255,255,255,.7)" }}>
          {sub} <span className="hidden sm:inline">· {s.key}</span>
        </span>
      </span>
    </button>
  );
}

export default function DoorPanel({ floorLabel, dir, litFloor, doors, status }: { floorLabel: string; dir: LiftDir; litFloor: string | null; doors: DoorControls; status: string }) {
  return (
    <div className="rounded-2xl p-2" style={{ background: "repeating-linear-gradient(90deg,rgba(255,255,255,.03) 0 1px,transparent 1px 3px),linear-gradient(180deg,#83898f,#5c6167 45%,#474b51)", border: "1px solid #9aa0a6", boxShadow: "inset 0 1px 0 rgba(255,255,255,.35)" }}>
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-8 w-14 shrink-0 items-center justify-center gap-1 rounded-md font-mono text-base font-black tabular-nums" style={{ background: "#070505", color: "#ff5a3c", textShadow: "0 0 8px #ff2a10" }} aria-label={`현재 ${floorLabel}층`}>
          <span className="text-[10px]">{dir === "up" ? "▲" : dir === "down" ? "▼" : ""}</span>
          {floorLabel}
        </span>
        <div className="min-w-0 flex-1">
          {/* lamps, not buttons: the passenger's floor lights up once they're in */}
          <div className="flex justify-between gap-px" aria-hidden>
            {FLOORS.map((f) => {
              const on = f === litFloor;
              return (
                <span
                  key={f}
                  className="flex h-4 w-4 items-center justify-center rounded-full text-[8px] font-bold sm:h-5 sm:w-5 sm:text-[9px]"
                  style={{ background: on ? "#ffd27a" : "#22252a", color: on ? "#3b2400" : "#c9ced4", boxShadow: on ? "0 0 8px #ffb02e" : "inset 0 1px 2px rgba(0,0,0,.8)" }}
                >
                  {f}
                </span>
              );
            })}
          </div>
          <p className="mt-0.5 truncate text-[11px] font-semibold" style={{ color: "#14161a" }} aria-live="polite">
            {status}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <DoorButton k="open" lit={doors.lit === "open"} enabled={doors.canOpen} flip={doors.lit === "close" && doors.canOpen} onPress={doors.onPress} />
        <DoorButton k="close" lit={doors.lit === "close"} enabled={doors.canClose} flip={doors.lit === "open" && doors.canClose} onPress={doors.onPress} />
      </div>
    </div>
  );
}
