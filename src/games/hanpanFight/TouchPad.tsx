"use client";

import { memo, useRef } from "react";
import type { InputHub } from "./controls";
import { IN } from "./sim";

/**
 * 터치 조작 (룰북 §8): 왼쪽 아무 데나 끌면 조이스틱, 오른쪽은 단추 일곱 개.
 * 폰을 가로로 들면 무대 위에 겹치고, 세로로 들면 무대 아래에 게임기처럼 놓인다.
 */

const R = 46;

function Stick({ hub }: { hub: InputHub }) {
  const at = useRef<{ x: number; y: number; id: number } | null>(null);
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLDivElement>(null);
  const end = () => {
    at.current = null;
    hub.setStick(0, 0);
    if (base.current) base.current.style.opacity = "0";
    if (hint.current) hint.current.style.opacity = "1";
  };
  return (
    <div
      className="pointer-events-auto relative h-full w-[46%] touch-none select-none landscape:absolute landscape:bottom-0 landscape:left-0 landscape:h-[74%] landscape:w-[44%]"
      role="application"
      aria-label="이동 조이스틱"
      onPointerDown={(e) => {
        if (at.current) return;
        const box = e.currentTarget.getBoundingClientRect();
        at.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        e.currentTarget.setPointerCapture(e.pointerId);
        if (base.current && knob.current && hint.current) {
          base.current.style.opacity = "1";
          base.current.style.transform = `translate(${e.clientX - box.left - R}px, ${e.clientY - box.top - R}px)`;
          knob.current.style.transform = "translate(0, 0)";
          hint.current.style.opacity = "0";
        }
      }}
      onPointerMove={(e) => {
        const b = at.current;
        if (!b || b.id !== e.pointerId) return;
        let dx = e.clientX - b.x, dy = e.clientY - b.y;
        const l = Math.hypot(dx, dy);
        if (l > R) {
          // 손가락이 멀리 가면 바탕이 따라온다: 방향을 바꿀 때 되돌아오지 않아도 된다
          b.x += dx - (dx / l) * R;
          b.y += dy - (dy / l) * R;
          dx = (dx / l) * R;
          dy = (dy / l) * R;
          const box = e.currentTarget.getBoundingClientRect();
          if (base.current) base.current.style.transform = `translate(${b.x - box.left - R}px, ${b.y - box.top - R}px)`;
        }
        if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
        hub.setStick(dx / R, dy / R);
      }}
      onPointerUp={(e) => {
        if (at.current?.id === e.pointerId) end();
      }}
      onPointerCancel={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={base} className="pointer-events-none absolute top-0 left-0 grid size-[92px] place-items-center rounded-full border-2 border-white/50 bg-black/30 opacity-0">
        <div ref={knob} className="size-12 rounded-full border-2 border-white/80 bg-white/45" />
      </div>
      <div
        ref={hint}
        className="pointer-events-none absolute bottom-[max(18px,env(safe-area-inset-bottom))] left-[max(18px,env(safe-area-inset-left))] grid size-24 place-items-center rounded-full border-2 border-dashed border-white/40 text-center text-[11px] leading-snug font-semibold whitespace-pre-line text-white/75 portrait:top-1/2 portrait:bottom-auto portrait:left-1/2 portrait:-translate-x-1/2 portrait:-translate-y-1/2"
      >
        {"끌어서 이동\n위 = 점프\n아래 = 앉기"}
      </div>
    </div>
  );
}

const BASE = "pointer-events-auto relative grid size-[clamp(50px,15.5vmin,70px)] touch-none place-items-center rounded-full border-2 text-sm font-black text-white shadow-lg select-none active:scale-90 active:brightness-150";

function Key({ hub, bit, label, tone, className = "" }: { hub: InputHub; bit: number; label: string; tone: string; className?: string }) {
  const up = () => hub.release(bit);
  return (
    <button
      type="button"
      aria-label={label}
      className={`${BASE} ${tone} ${className}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        hub.press(bit);
      }}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(e) => e.preventDefault()}
    >
      {bit === IN.U ? (
        <span data-h="suptext" className="text-[12px] leading-none">
          초필살
        </span>
      ) : (
        label
      )}
    </button>
  );
}

export default memo(function TouchPad({ hub }: { hub: InputHub }) {
  return (
    <div className="relative flex h-[43%] min-h-[216px] shrink-0 bg-[#0d1326] landscape:pointer-events-none landscape:absolute landscape:inset-0 landscape:z-20 landscape:h-auto landscape:min-h-0 landscape:bg-transparent">
      <Stick hub={hub} />
      <div className="grid flex-1 grid-cols-3 content-center justify-items-center gap-2 pr-[max(8px,env(safe-area-inset-right))] landscape:absolute landscape:right-[max(12px,env(safe-area-inset-right))] landscape:bottom-[max(10px,env(safe-area-inset-bottom))] landscape:flex-none landscape:grid-cols-4 landscape:pr-0">
        <span className="hidden landscape:block" />
        <Key hub={hub} bit={IN.B} label="막기" tone="border-sky-200/80 bg-sky-600/65" />
        <Key hub={hub} bit={IN.G} label="잡기" tone="border-orange-200/80 bg-orange-600/65" />
        <span data-h="sup" className="group rounded-full opacity-45 data-[on=1]:animate-pulse data-[on=1]:opacity-100">
          <Key hub={hub} bit={IN.U} label="초필살" tone="border-amber-200 bg-gradient-to-br from-fuchsia-600/85 to-amber-500/85" />
        </span>
        <Key hub={hub} bit={IN.D} label="대시" tone="border-white/60 bg-slate-700/65" className="portrait:order-last portrait:col-start-2" />
        <Key hub={hub} bit={IN.L} label="약" tone="border-emerald-200/80 bg-emerald-600/65 text-lg" />
        <Key hub={hub} bit={IN.H} label="강" tone="border-rose-200/80 bg-rose-600/65 text-lg" />
        <Key hub={hub} bit={IN.S} label="필살" tone="border-violet-200/80 bg-violet-600/65" />
      </div>
    </div>
  );
});
