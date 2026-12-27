"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Bust } from "./art";
import { STAGES, fighterAt } from "./data";
import { getHanpanSound } from "./hanpanSound";
import { calmScreen } from "./viewPref";

/**
 * 한판 붙자! 대진 화면 (룰북 §10): 두 선수가 양쪽에서 들어와 부딪힌다. 3D 선수를 불러오는 시간을 가린다.
 * 판마다 새로 붙인다(`key`). 넓은 무대는 좌우로, 세로로 긴 무대는 위아래로 나눈다.
 */

const TIPS = [
  "약 → 약 → 약 → 필살 — 가장 쉬운 이어 치기예요 (마루는 앞 + 필살)",
  "막고만 있는 상대는 잡기로 메쳐요",
  "뛰어드는 상대에게는 아래 + 필살",
  "뒤로 누르고 있으면 막아요. 다리를 노리면 앉아서 막아요",
  "맞기 직전에 막으면 정확히 막기! 피해도 없고 내가 먼저 움직여요",
  "기력이 반 넘게 찼을 때 맞는 중에 초필살을 누르면 탈출해요",
  "잡히는 순간 잡기를 누르면 풀 수 있어요",
  "앞 + 강은 앉아 막는 상대를 뚫어요",
  "아래 + 강은 다리를 걸어 넘어뜨려요",
  "넘어질 때 대시를 누르면 굴러서 바로 일어나요",
  "상대가 헛손질한 순간이 가장 큰 기회예요",
  "기력은 때리면 많이, 맞거나 막아도 조금 차요",
] as const;

export interface VersusProps {
  chars: readonly [number, number];
  names: readonly [string, string];
  notes?: readonly [string, string];
  stage: number;
  /** 위쪽 작은 글자 (몇 번째 상대 · 결승 라운드) */
  title: string;
  /** 불러오기가 길어질 때 */
  slow?: boolean;
  /** 응원 단추 */
  children?: ReactNode;
}

function Half({ k, ch, name, note }: { k: 0 | 1; ch: number; name: string; note?: string }) {
  const f = fighterAt(ch);
  const right = k === 1;
  return (
    <div
      data-half={k}
      className={`absolute inset-0 overflow-hidden ${
        right
          ? "[clip-path:polygon(57%_0,100%_0,100%_100%,43%_100%)] [@container_(max-aspect-ratio:1/1)]:[clip-path:polygon(0_57%,100%_43%,100%_100%,0_100%)]"
          : "[clip-path:polygon(0_0,57%_0,43%_100%,0_100%)] [@container_(max-aspect-ratio:1/1)]:[clip-path:polygon(0_0,100%_0,100%_43%,0_57%)]"
      }`}
      style={{ background: `linear-gradient(${right ? 235 : 125}deg, ${f.color} 0%, ${f.color}88 34%, #0a0c18 88%)` }}
    >
      <span aria-hidden className="absolute inset-0 opacity-30" style={{ background: `repeating-linear-gradient(${right ? 65 : 115}deg, transparent 0 34px, rgba(255,255,255,0.18) 34px 36px)` }} />
      <div
        data-bust={k}
        className={`absolute bottom-0 h-[96%] ${right ? "right-[1%]" : "left-[1%]"} [@container_(max-aspect-ratio:1/1)]:h-[52%] ${
          right ? "[@container_(max-aspect-ratio:1/1)]:right-0 [@container_(max-aspect-ratio:1/1)]:bottom-0" : "[@container_(max-aspect-ratio:1/1)]:bottom-[46%] [@container_(max-aspect-ratio:1/1)]:left-0"
        }`}
      >
        <Bust ch={ch} flip={right} className="h-full w-auto max-w-none drop-shadow-[0_10px_24px_rgba(0,0,0,0.6)]" />
      </div>
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-[52%] bg-gradient-to-t from-[#07080f]/90 via-[#07080f]/55 to-transparent [@container_(max-aspect-ratio:1/1)]:hidden" />
      <div
        data-name={k}
        className={`absolute bottom-[13%] flex max-w-[44%] flex-col ${right ? "right-[4%] items-end text-right" : "left-[4%] items-start"} [@container_(max-aspect-ratio:1/1)]:max-w-[60%] ${
          right ? "[@container_(max-aspect-ratio:1/1)]:right-auto [@container_(max-aspect-ratio:1/1)]:bottom-[12%] [@container_(max-aspect-ratio:1/1)]:left-[5%] [@container_(max-aspect-ratio:1/1)]:items-start [@container_(max-aspect-ratio:1/1)]:text-left" : "[@container_(max-aspect-ratio:1/1)]:right-[5%] [@container_(max-aspect-ratio:1/1)]:bottom-[62%] [@container_(max-aspect-ratio:1/1)]:left-auto [@container_(max-aspect-ratio:1/1)]:items-end [@container_(max-aspect-ratio:1/1)]:text-right"
        }`}
      >
        {note && <span className="mb-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-[clamp(11px,1.5cqw,18px)] font-bold text-slate-900">{note}</span>}
        <b className="max-w-full truncate text-[clamp(24px,6cqw,84px)] leading-none font-black tracking-tight drop-shadow-[0_4px_0_rgba(0,0,0,0.6)]">{name}</b>
        <span className="mt-1 text-[clamp(12px,1.7cqw,22px)] font-bold text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
          {f.emoji} {name === f.name ? f.style : `${f.name} · ${f.style}`}
        </span>
      </div>
    </div>
  );
}

export default function Versus({ chars, names, notes, stage, title, slow = false, children }: VersusProps) {
  const root = useRef<HTMLDivElement>(null);
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]);
  useEffect(() => {
    getHanpanSound().play("versus");
  }, []);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !el.animate) return;
    const $ = (q: string) => el.querySelector(q);
    if (calmScreen()) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: "backwards" });
      return;
    }
    const tall = el.clientHeight > el.clientWidth;
    const off = (k: 0 | 1, d: number) => (tall ? `translateY(${k ? d : -d}%)` : `translateX(${k ? d : -d}%)`);
    const slide = { duration: 300, easing: "cubic-bezier(0.16, 0.9, 0.3, 1)", fill: "backwards" } as const;
    for (const k of [0, 1] as const) {
      $(`[data-half="${k}"]`)?.animate([{ transform: off(k, 100) }, { transform: "none" }], slide);
      $(`[data-bust="${k}"]`)?.animate([{ transform: `translateX(${k ? 24 : -24}%)`, opacity: 0 }, { transform: "none", opacity: 1 }], { ...slide, duration: 480, delay: 110 });
      $(`[data-name="${k}"]`)?.animate([{ transform: `translateX(${k ? 40 : -40}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { ...slide, duration: 320, delay: 330 });
    }
    $("[data-vs]")?.animate([{ transform: "scale(3.4) rotate(-14deg)", opacity: 0 }, { transform: "scale(0.86) rotate(-6deg)", opacity: 1, offset: 0.7 }, { transform: "scale(1) rotate(-6deg)", opacity: 1 }], { duration: 360, delay: 250, easing: "ease-out", fill: "backwards" });
    $("[data-flash]")?.animate([{ opacity: 0 }, { opacity: 0.75, offset: 0.15 }, { opacity: 0 }], { duration: 420, delay: 430, fill: "backwards" });
  }, []);
  const place = STAGES[stage];
  return (
    <div ref={root} className="absolute inset-0 overflow-hidden bg-[#0a0c18] font-sans text-white select-none [container-type:size]" role="status" aria-label={`${names[0]} 대 ${names[1]}`}>
      <Half k={0} ch={chars[0]} name={names[0]} note={notes?.[0]} />
      <Half k={1} ch={chars[1]} name={names[1]} note={notes?.[1]} />
      <div className="absolute inset-x-0 top-[max(4%,env(safe-area-inset-top))] flex flex-col items-center gap-1 text-center">
        <b className="rounded-full bg-black/70 px-4 py-1 text-[clamp(13px,1.9cqw,26px)] font-black">{title}</b>
        <span className="rounded-full bg-black/55 px-3 py-0.5 text-[clamp(11px,1.4cqw,18px)] font-semibold text-white/90">
          {place.emoji} {place.ko}
        </span>
      </div>
      <div className="absolute inset-0 grid place-items-center">
        <span data-vs className="-rotate-6 text-[clamp(54px,13cqmin,190px)] leading-none font-black text-amber-300 italic drop-shadow-[0_6px_0_rgba(0,0,0,0.75)] [@container_(max-aspect-ratio:1/1)]:text-[26cqw]" style={{ WebkitTextStroke: "2px rgba(120,30,0,0.7)" }}>
          VS
        </span>
      </div>
      <div className="absolute inset-x-0 bottom-[max(2.5%,env(safe-area-inset-bottom))] flex flex-col items-center gap-1.5 px-3 text-center">
        {children}
        <p className="rounded-full bg-black/65 px-4 py-1 text-[clamp(11px,1.45cqw,18px)] font-semibold break-keep text-white/95">{slow ? "3D 선수를 불러오는 중이에요…" : `💡 ${tip}`}</p>
      </div>
      <span data-flash aria-hidden className="pointer-events-none absolute inset-0 bg-white opacity-0" />
    </div>
  );
}
