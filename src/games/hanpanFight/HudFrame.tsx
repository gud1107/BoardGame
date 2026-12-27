"use client";

import { memo, type MutableRefObject, type ReactNode } from "react";
import { Bust, Face } from "./art";
import { fighterAt } from "./data";

/**
 * 시합 화면 위의 체력바·시간·알림 자리 (룰북 §8). 값은 `Hud`가 매 프레임 `data-h` 조각에 직접 쓴다.
 * 크기는 무대 너비(cqw)를 따라가서 폰의 작은 창부터 큰 모니터까지 같은 모양이다.
 */

export interface HudFrameProps {
  chars: readonly [number, number];
  names: readonly [string, string];
  /** 이겨야 하는 라운드 수 (1이면 동그라미를 숨긴다) */
  need: number;
  /** 이름 옆 작은 글자 (연승 · 봇 단계) */
  notes?: readonly [string, string];
  /** 머리 위 표시 */
  marks: readonly [string, string];
  tags: MutableRefObject<(HTMLElement | null)[]>;
  /** 시계 아래 (메뉴 단추) */
  children?: ReactNode;
}

function Side({ k, ch, name, need, note }: { k: 0 | 1; ch: number; name: string; need: number; note?: string }) {
  const right = k === 1;
  const who = fighterAt(ch);
  const skew = { transform: `skewX(${right ? 14 : -14}deg)` };
  return (
    <div className={`flex min-w-0 flex-1 items-start gap-[clamp(5px,0.8cqw,14px)] ${right ? "flex-row-reverse" : ""}`}>
      <span className="shrink-0 overflow-hidden rounded-md border-2 bg-slate-900/85 shadow-lg" style={{ borderColor: who.color }}>
        <Face ch={ch} flip={right} className="size-[clamp(32px,5.2cqw,84px)]" />
      </span>
      <div className={`min-w-0 flex-1 ${right ? "text-right" : ""}`}>
        <div className={`flex items-baseline gap-1.5 text-[clamp(11px,1.45cqw,22px)] leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${right ? "flex-row-reverse" : ""}`}>
          <b className="truncate">{name}</b>
          <span className="hidden shrink-0 text-[0.8em] text-white/75 @min-[560px]:inline">
            {name === who.name ? who.style : `${who.name} · ${who.style}`}
          </span>
          {note && <span className="shrink-0 rounded-full bg-amber-400 px-1.5 text-[0.75em] font-bold text-slate-900">{note}</span>}
        </div>
        <div data-h={`bar${k}`} className="group relative mt-[2px] h-[clamp(13px,1.95cqw,30px)] overflow-hidden rounded-[3px] border-2 border-white/80 bg-[#1b0f14]/85 shadow-[0_2px_8px_rgba(0,0,0,0.5)]" style={skew}>
          <div data-h={`lag${k}`} className="absolute inset-0 bg-rose-500" style={{ transformOrigin: right ? "left" : "right" }} />
          <div
            data-h={`hp${k}`}
            className="absolute inset-0 bg-gradient-to-b from-lime-200 via-emerald-400 to-emerald-600 group-data-[low=1]:from-amber-200 group-data-[low=1]:via-orange-500 group-data-[low=1]:to-red-600"
            style={{ transformOrigin: right ? "left" : "right" }}
          />
          <span className={`absolute inset-y-0 hidden items-center px-1.5 text-[0.7em] group-data-[low=1]:flex ${right ? "right-0" : "left-0"}`} aria-hidden>
            ❗
          </span>
        </div>
        <div className={`mt-[3px] flex items-center gap-1.5 ${right ? "flex-row-reverse" : ""}`}>
          <div data-h={`gbar${k}`} className="group relative h-[clamp(7px,1cqw,15px)] w-[56%] overflow-hidden rounded-[2px] border border-white/55 bg-black/65" style={skew}>
            <div
              data-h={`g${k}`}
              className="absolute inset-0 bg-sky-500 group-data-[g=full]:animate-pulse group-data-[g=full]:bg-gradient-to-r group-data-[g=full]:from-fuchsia-400 group-data-[g=full]:to-amber-300 group-data-[g=half]:bg-cyan-300"
              style={{ transformOrigin: right ? "right" : "left", transform: "scaleX(0)" }}
            />
            <i className="absolute inset-y-0 left-1/2 w-px bg-white/80" />
          </div>
          <span data-h={`gtext${k}`} className="shrink-0 text-[clamp(9px,1.05cqw,15px)] font-bold text-amber-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]" />
          {need > 1 && (
            <span className={`flex gap-1 ${right ? "mr-auto" : "ml-auto"}`} aria-hidden>
              {Array.from({ length: need }, (_, i) => (
                <i key={i} data-h={`pip${k}${i}`} className="block size-[clamp(9px,1.15cqw,17px)] rounded-full border-2 border-white/80 bg-black/50 data-[on=1]:border-amber-200 data-[on=1]:bg-amber-400" />
              ))}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export default memo(function HudFrame({ chars, names, need, notes, marks, tags, children }: HudFrameProps) {
  const [c0, c1] = chars;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 font-sans text-white" translate="no">
      <div className="absolute inset-x-0 top-0 h-[26%] bg-gradient-to-b from-black/55 to-transparent" />
      <div className="absolute inset-x-0 top-0 flex items-start gap-[clamp(6px,1cqw,18px)] pt-[max(6px,env(safe-area-inset-top))] pr-[max(8px,env(safe-area-inset-right))] pl-[max(8px,env(safe-area-inset-left))]">
        <Side k={0} ch={c0} name={names[0]} need={need} note={notes?.[0]} />
        <div className="flex shrink-0 flex-col items-center">
          <span
            data-h="clock"
            className="min-w-[2ch] text-center text-[clamp(24px,4.3cqw,66px)] leading-none font-black tabular-nums drop-shadow-[0_3px_0_rgba(0,0,0,0.7)] data-[hot=1]:text-rose-400"
          />
          {children}
        </div>
        <Side k={1} ch={c1} name={names[1]} need={need} note={notes?.[1]} />
      </div>

      {([0, 1] as const).map((k) => (
        <div key={k} className={`absolute top-[25%] ${k ? "right-[2.2%] text-right" : "left-[2.2%]"}`}>
          <div data-h={`combo${k}`} style={{ opacity: 0 }} className="transition-opacity duration-200">
            <div className="flex items-baseline gap-1 font-black drop-shadow-[0_3px_0_rgba(0,0,0,0.6)]">
              <span data-h={`cn${k}`} className="inline-block text-[clamp(30px,5cqw,78px)] leading-none text-amber-300 tabular-nums" />
              <span className="text-[clamp(13px,1.8cqw,28px)]">연속!</span>
            </div>
            <div className="text-[clamp(10px,1.25cqw,19px)] font-bold text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              피해 <span data-h={`cd${k}`} className="tabular-nums" />
            </div>
          </div>
          <div data-h={`call${k}`} style={{ opacity: 0 }} className="mt-1 text-[clamp(14px,2cqw,31px)] font-black whitespace-nowrap drop-shadow-[0_2px_0_rgba(0,0,0,0.75)]" />
        </div>
      ))}

      {/* 초필살 */}
      <div data-h="cut" style={{ opacity: 0 }} className="absolute inset-0 overflow-hidden" aria-hidden>
        <div className="absolute inset-x-[-6%] bottom-[7%] h-[27%] -rotate-3 bg-gradient-to-r from-fuchsia-700/80 via-slate-950/85 to-amber-600/80" />
        {([0, 1] as const).map((k) => (
          <div key={k} data-h={`cut${k}`} style={{ opacity: 0 }} className={`absolute bottom-0 h-[58%] ${k ? "right-0" : "left-0"}`}>
            <Bust ch={chars[k]} flip={k === 1} className="h-full w-auto max-w-none" />
          </div>
        ))}
        <div data-h="cutname" className="absolute inset-x-0 bottom-[14%] text-center text-[clamp(24px,5.4cqw,88px)] font-black whitespace-nowrap text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.7)]" />
      </div>

      {/* 가운데 큰 글자 */}
      <div data-h="banner" role="status" style={{ opacity: 0 }} className="absolute inset-x-0 top-[31%] flex flex-col items-center text-center">
        <div data-h="btext" className="text-[clamp(38px,9cqw,148px)] leading-none font-black tracking-tight whitespace-nowrap" />
        <div data-h="bsub" className="mt-2 rounded-full bg-black/55 px-4 py-1 text-[clamp(11px,1.6cqw,24px)] font-bold" />
      </div>

      {/* 머리 위 표시 (장면이 매 프레임 옮긴다) */}
      {([0, 1] as const).map((k) => (
        <div
          key={k}
          ref={(n) => {
            tags.current[k] = n;
          }}
          className={`absolute top-0 left-0 flex flex-col items-center text-[clamp(10px,1.15cqw,17px)] leading-tight font-bold will-change-transform ${marks[k] ? "" : "hidden"}`}
        >
          <span className="max-w-[9em] truncate rounded-full bg-black/45 px-2">{marks[k]}</span>
          <span className="text-[0.8em]" style={{ color: fighterAt(chars[k]).color }} aria-hidden>
            ▼
          </span>
        </div>
      ))}
    </div>
  );
});
