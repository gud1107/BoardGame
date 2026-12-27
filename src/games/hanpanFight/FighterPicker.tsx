"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import MoveList from "./MoveList";
import { Bust, Face } from "./art";
import { FIGHTERS, fighterAt } from "./data";
import { getHanpanSound } from "./hanpanSound";
import { usePadMenu } from "./padMenu";
import { loadPref, webglOk } from "./viewPref";

/**
 * 한판 붙자! 선수 고르기 (룰북 §4): 여섯 얼굴 + 고른 선수의 소개·능력·필살기.
 * 고르기는 언제나 바로 반영된다(확정 단추는 부르는 쪽이 `children`으로 넣는다).
 */

const STATS = ["힘", "빠르기", "거리", "쉬움"] as const;
const N = FIGHTERS.length;

export interface FacesProps {
  value: number;
  onPick: (ch: number) => void;
  /** 얼굴 위에 붙일 글자 (그 선수를 고른 다른 사람) */
  marks?: readonly (string | null)[];
  locked?: boolean;
  label?: string;
  /** 작은 얼굴 (상대 고르기) */
  small?: boolean;
  /** 맨 앞에 붙는 칸 (🎲 아무나) */
  first?: ReactNode;
}

/** 얼굴 여섯 개. ← → 로도 고른다 */
export function Faces({ value, onPick, marks, locked = false, label = "선수", small = false, first }: FacesProps) {
  const row = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={row}
      role="radiogroup"
      aria-label={label}
      className={`grid gap-1.5 ${first ? "grid-cols-7" : "grid-cols-6"}`}
      onKeyDown={(e) => {
        const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (!d || locked) return;
        e.preventDefault();
        e.stopPropagation();
        const next = (Math.max(0, value) + d + N) % N;
        onPick(next);
        row.current?.querySelector<HTMLElement>(`[data-ch="${next}"]`)?.focus();
      }}
    >
      {first}
      {FIGHTERS.map((f, i) => {
        const on = value === i;
        return (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${f.name} (${f.style})`}
            data-ch={i}
            tabIndex={on || (value < 0 && i === 0) ? 0 : -1}
            disabled={locked && !on}
            onClick={() => onPick(i)}
            className={`group relative min-w-0 overflow-hidden rounded-xl border-2 bg-slate-900 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${on ? "scale-[1.04] shadow-lg" : "border-white/15 opacity-80 hover:opacity-100 disabled:opacity-35 light:border-slate-300"}`}
            style={on ? { borderColor: f.color, boxShadow: `0 0 0 2px ${f.color}66, 0 6px 18px ${f.color}55` } : undefined}
          >
            <span className="absolute inset-0" style={{ background: `linear-gradient(160deg, ${f.color}aa, #0d1020 75%)` }} />
            <Face ch={i} className={`relative w-full ${small ? "aspect-square" : "aspect-[4/5]"}`} />
            <span className={`relative block truncate bg-black/70 px-0.5 text-center font-bold text-white ${small ? "text-[10px] leading-4" : "text-[11px] leading-5 sm:text-xs sm:leading-6"}`}>
              {on && <span aria-hidden>✓</span>}
              {f.name}
            </span>
            {marks?.[i] && <span className="absolute top-0.5 left-0.5 max-w-[95%] truncate rounded-full bg-amber-400 px-1.5 text-[10px] leading-4 font-bold text-slate-900">{marks[i]}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** 능력 다섯 칸 */
function Bars({ ch }: { ch: number }) {
  const f = fighterAt(ch);
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-white/85 sm:text-xs">
      {STATS.map((name, i) => (
        <div key={name} className="contents">
          <dt>{name}</dt>
          <dd className="flex gap-0.5" aria-label={`5점 중 ${f.stat[i]}점`}>
            {[0, 1, 2, 3, 4].map((k) => (
              <i key={k} className="h-2 w-[clamp(12px,1.6vw,20px)] -skew-x-12 rounded-[2px]" style={{ background: k < f.stat[i] ? f.accent : "rgba(255,255,255,0.16)" }} />
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** 고른 선수의 소개 (언제나 어두운 카드) */
export function FighterCard({ ch, tag, className = "" }: { ch: number; tag?: string; className?: string }) {
  const f = fighterAt(ch);
  return (
    <section
      aria-live="polite"
      className={`relative min-h-[212px] overflow-hidden rounded-2xl border-2 text-white shadow-lg ${className}`}
      style={{ borderColor: `${f.color}aa`, background: `radial-gradient(130% 110% at 82% 12%, ${f.color} 0%, ${f.color}66 30%, #0d1020 74%)` }}
    >
      <span aria-hidden className="absolute inset-0 opacity-25" style={{ background: "repeating-linear-gradient(115deg, transparent 0 26px, rgba(255,255,255,0.22) 26px 28px)" }} />
      <div key={ch} className="absolute inset-y-0 right-0 flex w-[62%] items-end justify-end [animation:hanpan-in_240ms_ease-out]">
        <Bust ch={ch} className="h-[104%] w-auto max-w-none translate-x-[6%] object-contain object-bottom drop-shadow-[0_8px_20px_rgba(0,0,0,0.55)]" />
      </div>
      <div className="relative flex h-full max-w-[56%] flex-col gap-1.5 bg-gradient-to-r from-[#0d1020]/85 via-[#0d1020]/55 to-transparent p-4">
        {tag && <span className="w-fit rounded-full bg-amber-400 px-2 text-xs font-bold text-slate-900">{tag}</span>}
        <p className="text-xs font-bold text-white/80">
          {f.emoji} {f.style}
        </p>
        <h3 className="text-3xl leading-none font-black tracking-tight drop-shadow-[0_3px_0_rgba(0,0,0,0.5)] sm:text-4xl">{f.name}</h3>
        <p className="text-xs leading-snug break-keep text-white/90 sm:text-sm">{f.line}</p>
        <div className="mt-auto pt-1">
          <Bars ch={ch} />
        </div>
      </div>
      <style>{"@keyframes hanpan-in{from{opacity:0;transform:translateX(28px)}to{opacity:1;transform:none}}"}</style>
    </section>
  );
}

export interface FighterPickerProps {
  value: number;
  onPick: (ch: number) => void;
  marks?: readonly (string | null)[];
  locked?: boolean;
  tag?: string;
  /** Enter · 게임패드 확인 */
  onGo?: () => void;
  children?: ReactNode;
}

export default function FighterPicker({ value, onPick, marks, locked = false, tag, onGo, children }: FighterPickerProps) {
  const pick = (ch: number) => {
    if (locked || ch === value) return;
    getHanpanSound().play("move");
    onPick(ch);
  };
  const step = (d: -1 | 1) => pick((value + d + N) % N);
  const go = () => onGo?.();
  usePadMenu({ move: step, ok: go });

  // 초점이 어디 있든 ← → 로 고르고 Enter로 시작한다 (단추·입력칸 위에서는 그쪽이 먼저)
  const keys = useRef({ step, go });
  useEffect(() => {
    keys.current = { step, go };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || t?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        keys.current.step(e.key === "ArrowLeft" ? -1 : 1);
      } else if (e.key === "Enter" && !e.repeat && (!t?.closest("button, a, summary") || t.closest("[role='radio']"))) {
        e.preventDefault();
        keys.current.go();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  // 잠깐 머문 선수의 3D 모델을 미리 받는다
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (loadPref().mode === "3d" && webglOk()) void import("./three/preload").then((m) => m.preloadFighter(value)).catch(() => {});
    }, 500);
    return () => window.clearTimeout(t);
  }, [value]);

  const [open, setOpen] = useState(false);
  useEffect(() => {
    // 넓은 화면에서는 필살기를 펼쳐 둔다 (마운트 뒤에 화면 크기를 읽는다)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(window.matchMedia?.("(min-width: 768px)").matches ?? true);
  }, []);

  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-stretch">
      <FighterCard ch={value} tag={tag} className="md:min-h-[300px]" />
      <div className="flex min-w-0 flex-col gap-3">
        <Faces value={value} onPick={pick} marks={marks} locked={locked} />
        <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="order-last rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 md:order-none light:border-slate-200 light:bg-white">
          <summary className="cursor-pointer text-sm font-bold text-white/80 light:text-slate-700">{fighterAt(value).name}의 필살기</summary>
          <div className="pt-2">
            <MoveList ch={value} only={["S", "FS", "DS", "SUP"]} />
          </div>
        </details>
        {children}
      </div>
    </div>
  );
}

/** 한 줄 고르기 단추들 (단계 · 무대 · 판 수) */
export function Choice<T extends string | number | boolean>({ label, value, options, onChange }: { label: ReactNode; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-1.5 text-sm text-white/75 light:text-slate-600" role="group" aria-label={typeof label === "string" ? label : undefined}>
      {label}
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={`min-h-9 min-w-9 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
              value === o.value ? "border-amber-400 bg-amber-400/20 text-amber-100 light:text-amber-800" : "border-white/15 text-white/65 hover:border-white/35 light:border-slate-300 light:text-slate-600"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const LAST_KEY = "hanpan-fight:last";
/** 지난번에 고른 선수 */
export function lastFighter(): number {
  try {
    const i = FIGHTERS.findIndex((f) => f.id === window.localStorage.getItem(LAST_KEY));
    return i < 0 ? 0 : i;
  } catch {
    return 0;
  }
}
export function rememberFighter(ch: number) {
  try {
    window.localStorage.setItem(LAST_KEY, fighterAt(ch).id);
  } catch {
    /* 저장 안 돼도 됨 */
  }
}
