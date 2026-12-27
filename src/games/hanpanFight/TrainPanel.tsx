"use client";

import { useEffect, useState } from "react";
import { BOT_LEVELS, type BotLevel } from "@/games/shared/bot/botDifficulty";
import type { TrainSetup } from "./LocalModes";
import { getHanpanSound } from "./hanpanSound";
import { DUMMIES, LESSONS, howTo, type Dummy } from "./lessons";

/**
 * 한판 붙자! 연습장의 작은 판 (룰북 §3-4): 배우는 중이면 지금 할 일, 아니면 연습 상대 설정.
 * 시계 아래 가운데에 놓여 양옆의 선수와 터치 단추를 가리지 않는다.
 */

interface Props {
  set: TrainSetup;
  /** 내 선수 */
  ch: number;
  /** 가장 길게 이은 것 */
  top: { hits: number; dmg: number };
  onChange: (p: Partial<TrainSetup>) => void;
  onReset: () => void;
  onSkip: () => void;
  onClimb: () => void;
}

const BOX = "pointer-events-auto rounded-2xl border border-white/25 bg-[#120e1e]/88 text-white shadow-xl";
const BTN = "min-h-9 rounded-lg border border-white/25 px-2.5 text-xs font-semibold whitespace-nowrap text-white/90 hover:border-white/50";

/** 연습 화면의 단추는 초점을 갖지 않는다: 스페이스·Enter가 싸움 단추다 */
const quiet = (f: () => void) => ({
  onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
  onClick: (e: React.MouseEvent<HTMLElement>) => {
    e.currentTarget.blur();
    getHanpanSound().play("ui");
    f();
  },
});

export default function TrainPanel({ set, ch, top, onChange, onReset, onSkip, onClimb }: Props) {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    // 기기 종류는 마운트 뒤에 읽는다
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
  }, []);
  const lesson = set.step >= 0 ? LESSONS[set.step] : null;
  const done = set.step >= LESSONS.length;

  return (
    <div className="absolute inset-x-0 top-[max(17%,64px)] flex justify-center px-2">
      {done ? (
        <div className={`${BOX} flex flex-wrap items-center justify-center gap-2 px-4 py-2.5`} role="status">
          <b className="text-sm">🎉 다 배웠어요! 이제 진짜로 붙어 봐요</b>
          <button type="button" {...quiet(onClimb)} className="min-h-9 rounded-lg bg-amber-400 px-3 text-xs font-bold text-slate-900">
            🏆 연승 도전
          </button>
          <button type="button" {...quiet(() => onChange({ step: -1 }))} className={BTN}>
            더 연습하기
          </button>
        </div>
      ) : lesson ? (
        <div className={`${BOX} flex w-full max-w-[460px] items-center gap-3 px-3 py-2`} role="status" key={set.step}>
          <span className="shrink-0 rounded-lg bg-amber-400 px-2 py-1 text-center text-[11px] leading-tight font-black text-slate-900">
            배우기
            <span className="block text-sm tabular-nums">
              {set.step + 1}/{LESSONS.length}
            </span>
          </span>
          <p className="min-w-0 flex-1 text-xs leading-snug break-keep text-white/80">
            <b className="block text-sm text-white">
              {lesson.title}
              {lesson.goal > 1 && (
                <span className="ml-1.5 text-amber-300 tabular-nums">
                  {set.count}/{lesson.goal}
                </span>
              )}
            </b>
            <kbd className="my-0.5 inline-block rounded-md border border-amber-200/60 bg-black/50 px-2 py-0.5 font-sans text-sm font-bold text-amber-200">{howTo(set.step, ch, touch)}</kbd>
            <span className="hidden sm:block">{lesson.why}</span>
          </p>
          <button type="button" {...quiet(onSkip)} className={`${BTN} shrink-0`}>
            건너뛰기
          </button>
        </div>
      ) : (
        <div className={`${BOX} flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs`}>
          <label className="flex items-center gap-1.5 font-semibold">
            상대
            <select
              value={set.dummy}
              onChange={(e) => {
                onChange({ dummy: e.target.value as Dummy | "bot" });
                e.currentTarget.blur();
              }}
              className="min-h-9 rounded-lg border border-white/25 bg-[#1d1830] px-1.5 text-xs text-white"
            >
              {DUMMIES.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
              <option value="bot">봇과 싸우기</option>
            </select>
          </label>
          {set.dummy === "bot" && (
            <select
              aria-label="봇 단계"
              value={set.level}
              onChange={(e) => {
                onChange({ level: Number(e.target.value) as BotLevel });
                e.currentTarget.blur();
              }}
              className="min-h-9 rounded-lg border border-white/25 bg-[#1d1830] px-1.5 text-xs text-white"
            >
              {BOT_LEVELS.map((lv) => (
                <option key={lv} value={lv}>
                  Lv.{lv}
                </option>
              ))}
            </select>
          )}
          <button type="button" aria-pressed={set.full} {...quiet(() => onChange({ full: !set.full }))} className={`${BTN} ${set.full ? "border-amber-300 bg-amber-400/25 text-amber-100" : ""}`}>
            기력 가득 {set.full ? "켜짐" : "꺼짐"}
          </button>
          <button type="button" {...quiet(onReset)} className={BTN}>
            처음 자리로
          </button>
          {top.hits > 1 && (
            <span className="px-1 font-bold text-amber-200 tabular-nums">
              최고 {top.hits}대 · {top.dmg} 피해
            </span>
          )}
        </div>
      )}
    </div>
  );
}
