"use client";

import { SHOTS, fighterAt, type Level, type Move, type Slot } from "./data";

/**
 * 기술표 (룰북 §4~§7). 단추 이름으로 적어 키보드·게임패드·터치 어디서나 같다. 숫자는 data.ts에서 읽는다.
 */

/** 입력 글자 (화살표는 오른쪽을 보고 있을 때) */
export const INPUT_OF: Record<Slot, string> = {
  L1: "약",
  L2: "약 → 약",
  L3: "약 → 약 → 약",
  H: "강",
  FH: "앞 + 강",
  CL: "아래 + 약",
  CH: "아래 + 강",
  JL: "공중 약",
  JH: "공중 강",
  S: "필살",
  FS: "앞 + 필살",
  DS: "아래 + 필살",
  SUP: "초필살",
  THR: "잡기",
};

const GROUPS: { title: string; note?: string; slots: Slot[] }[] = [
  { title: "필살기", note: "기력이 들지 않아요. 약·강이 닿은 직후에 누르면 이어져요.", slots: ["S", "FS", "DS"] },
  { title: "초필살기", note: "기력이 가득 찼을 때 한 번.", slots: ["SUP"] },
  { title: "기본기", slots: ["L1", "L2", "L3", "H", "FH", "CL", "CH", "JL", "JH", "THR"] },
];

/** 한 기술의 피해 합 (이어 치기로 줄어들기 전) */
export function damageOf(m: Move): number {
  const strikes = m.hits.reduce((n, h) => n + h.dmg, 0);
  const shot = m.shot ? SHOTS[m.shot.kind].hit.dmg * SHOTS[m.shot.kind].hits : 0;
  return strikes + shot + (m.grab?.dmg ?? 0) + (m.parry?.dmg ?? 0);
}

const GUARD: Record<Level, [label: string, tone: string] | null> = {
  mid: null,
  low: ["앉아 막기", "border-sky-300/50 text-sky-200 light:border-sky-400 light:text-sky-700"],
  over: ["서서 막기", "border-amber-300/50 text-amber-200 light:border-amber-500 light:text-amber-700"],
  grab: ["못 막음", "border-rose-300/50 text-rose-200 light:border-rose-400 light:text-rose-700"],
  sky: ["공중만", "border-rose-300/50 text-rose-200 light:border-rose-400 light:text-rose-700"],
};

function guardOf(m: Move) {
  if (m.grab) return GUARD[m.grab.sky ? "sky" : "grab"];
  return GUARD[m.hits[0]?.level ?? "mid"];
}

export default function MoveList({ ch, only }: { ch: number; /** 이 기술만 (고르기 화면) */ only?: readonly Slot[] }) {
  const who = fighterAt(ch);
  return (
    <div className="flex flex-col gap-4">
      {GROUPS.map((g) => {
        const slots = only ? g.slots.filter((s) => only.includes(s)) : g.slots;
        if (!slots.length) return null;
        return (
          <section key={g.title}>
            <h4 className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-xs font-bold text-white/80 light:text-slate-700">
              {g.title}
              {g.note && !only && <span className="font-normal break-keep text-white/55 light:text-slate-500">{g.note}</span>}
            </h4>
            <ul className="flex flex-col gap-1">
              {slots.map((s) => {
                const m = who.moves[s];
                const guard = guardOf(m);
                return (
                  <li key={s} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 light:border-slate-200 light:bg-slate-50">
                    <kbd className="w-[5.6rem] shrink-0 rounded-md border border-white/20 bg-black/30 px-1.5 py-1 text-center font-sans text-[11px] font-bold text-amber-100 light:border-slate-300 light:bg-white light:text-amber-800">{INPUT_OF[s]}</kbd>
                    <span className="min-w-0 flex-1 text-xs leading-snug break-keep text-white/65 light:text-slate-600">
                      <b className="text-sm text-white light:text-slate-900">{m.ko}</b>
                      <span className="block">{m.tip}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5 text-[11px]">
                      <b className="text-white/85 tabular-nums light:text-slate-700">{damageOf(m) || "—"}</b>
                      {guard && <span className={`rounded-full border px-1.5 leading-4 ${guard[1]}`}>{guard[0]}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
