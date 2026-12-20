"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { LoadTracker } from "./loadProgress";

/** Give up waiting for a slow seat after this long: show the table, let that seat walk in late. */
const SLOW_SEAT_MS = 8000;
/** Fade-out ("lights on") length; matches `.table-opening-leave` in globals.css. */
const LEAVE_MS = 450;
/** The cover's fade-in delay (globals.css): ready before this, it was never seen — no fade-out either. */
const SHOW_DELAY_MS = 300;

/**
 * Cover over a 3D table while it opens (2026-12-20 "체감 렉" pass). The canvas draws nothing
 * until its scene is compiled (PrewarmGate) and the characters arrive one by one, so the
 * players used to stare at an empty box that looked frozen.
 *
 * Shows only real steps — the table being set (scene compiled) and players taking their
 * seats (models in / total) — like an elevator's floor display, never a timed bar.
 * It fades in only after 300 ms (globals.css), so a cached second entry never flashes it,
 * fades out over the finished scene, and never comes back mid-game. One slow model doesn't
 * hold the room: after {@link SLOW_SEAT_MS} the table opens and a small chip counts the rest.
 */
export default function TableOpening({ tracker, warm, background }: { tracker: LoadTracker; warm: boolean; background: string }) {
  const snap = useSyncExternalStore(tracker.subscribe, tracker.get, tracker.get);
  const [slow, setSlow] = useState(false);
  const [phase, setPhase] = useState<"open" | "leaving" | "gone">("open");
  const seatsIn = snap.done >= snap.total;
  const ready = warm && (seatsIn || slow);

  const mountedAt = useRef(0);
  useEffect(() => {
    mountedAt.current = performance.now();
    const id = window.setTimeout(() => setSlow(true), SLOW_SEAT_MS);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!ready || phase !== "open") return;
    setPhase(performance.now() - mountedAt.current < SHOW_DELAY_MS ? "gone" : "leaving");
  }, [ready, phase]);
  useEffect(() => {
    if (phase !== "leaving") return;
    const id = window.setTimeout(() => setPhase("gone"), LEAVE_MS);
    return () => window.clearTimeout(id);
  }, [phase]);

  if (phase === "gone") {
    if (seatsIn) return null;
    return (
      <div className="pointer-events-none absolute bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-[11px] font-semibold text-white/85">
        👤 캐릭터 불러오는 중 {snap.done}/{snap.total}
      </div>
    );
  }

  const steps: { label: string; done: boolean }[] = [
    { label: warm ? "테이블 세팅 완료" : "테이블 세팅 중", done: warm },
    {
      label: snap.total > 0 ? `플레이어 입장 ${snap.done}/${snap.total}` : "플레이어 입장",
      done: snap.total > 0 && seatsIn,
    },
  ];
  return (
    <div
      role="status"
      aria-live="polite"
      className={`table-opening absolute inset-0 z-10 flex items-center justify-center ${phase === "leaving" ? "table-opening-leave" : ""}`}
      style={{ background: `radial-gradient(70% 60% at 50% 45%, rgba(255,255,255,0.07), transparent 70%), ${background}` }}
    >
      <ul className="flex flex-col gap-2 rounded-2xl bg-black/45 px-5 py-4 text-sm font-semibold text-white/90 ring-1 ring-white/10">
        {steps.map((s) => (
          <li key={s.label.slice(0, 4)} className="flex items-center gap-2.5">
            <span
              aria-hidden
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${s.done ? "bg-emerald-500 text-white" : "table-opening-spin border-2 border-white/25 border-t-white/80"}`}
            >
              {s.done ? "✓" : ""}
            </span>
            <span className={s.done ? "text-white/60" : ""}>{s.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
