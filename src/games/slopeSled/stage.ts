import type { MutableRefObject } from "react";
import { busy, type Body, type BodyEvent } from "./body";
import { SEAT_COLORS } from "./data";
import type { LocalSled } from "./local";
import type { SnapBuffer } from "./net";
import { courseOf, finishOf, running, type GameEvent } from "./sim";
import type { Course } from "./course";

/** 3D·2D 무대가 같이 쓰는 것 (three를 끌어오지 않는다 — 2D만 쓰는 기기는 3D 코드를 받지 않게) */

export interface FxItem {
  ev: BodyEvent | GameEvent;
  /** 누구 썰매에서 났나 */
  seat: number;
  at: number;
}

export interface SceneShared {
  buf: SnapBuffer;
  local: LocalSled;
  mySeat: number;
  shake: number;
  labels: (HTMLDivElement | null)[];
  fx: FxItem[];
  /** 내가 부순 눈사람 · 먹은 붕어빵 (판마다 비운다) */
  gone: Set<number>;
  /** 묻힌 뒤 눈덩이 조준 x (없으면 null) */
  aim: number | null;
}
export type Shared = MutableRefObject<SceneShared>;

export const seatColor = (s: number) => SEAT_COLORS[s % SEAT_COLORS.length];

export interface SledView {
  seat: number;
  s: number;
  x: number;
  y: number;
  v: number;
  vx: number;
  b: Body;
  alive: boolean;
  done: boolean;
  /** 구르는 중 0→1 · 빠져 있는 중 */
  tumble: number;
  fallen: boolean;
  wobble: boolean;
  boost: boolean;
  /** 공중 회전 0→1 (-1 = 안 돎) */
  spin: number;
  /** 밀치는 동작 0→1 (-1 = 안 함) */
  shove: number;
}

export interface FrameView {
  t: number;
  course: Course;
  finish: number | null;
  ava: number;
  sleds: SledView[];
  /** 카메라가 따라가는 썰매 */
  focus: SledView;
}

/** 지금 화면에 보여야 할 것들. 나는 내 기기가 굴린 자리, 남은 앞으로 밀어 추측한 자리 */
export function frameView(sh: SceneShared, now: number): FrameView | null {
  const s = sh.buf.latest();
  if (!s) return null;
  const t = sh.buf.hostNow(now) - s.runAt;
  const sleds = s.players.map((p): SledView => {
    const mine = p.seat === sh.mySeat && !p.bot;
    const b: Body = mine ? sh.local.body : p;
    const q = mine ? b : (sh.buf.pose(p.seat, now) ?? p);
    // 출발 전에는 시계가 음수라 "언제까지"가 전부 참이 된다
    const go = t >= 0;
    const down = go && t < b.downUntil;
    return {
      seat: p.seat, s: q.s, x: q.x, y: q.y, v: q.v, vx: q.vx, b, alive: b.alive, done: b.doneAt > 0,
      tumble: down ? Math.max(0, Math.min(1, 1 - (b.downUntil - t) / 950)) : -1,
      fallen: b.fallUntil > 0 && t < b.fallUntil,
      wobble: go && t < b.wobbleUntil,
      boost: go && t < b.boostUntil && !busy(b, t) && b.alive && !b.doneAt,
      spin: b.spinAt >= 0 ? Math.min(1, Math.max(0, (t - b.spinAt) / 640)) : -1,
      shove: t - b.shoveAt < 320 && t >= b.shoveAt ? (t - b.shoveAt) / 320 : -1,
    };
  });
  const me = sleds[sh.mySeat] ?? sleds[0];
  // 묻히면 1.8초 뒤부터 가장 뒤에서 쫓기는 썰매를 본다 — 눈덩이가 닿는 곳이 화면에 들어오게
  const runners = sleds.filter((q) => running(q.b));
  const focus = me.alive || t < me.b.deadAt + 1800 || !runners.length ? me : runners.reduce((a, q) => (q.s < a.s ? q : a));
  return { t, course: courseOf(s), finish: finishOf(s.options), ava: sh.buf.avalanche(now), sleds, focus };
}

/** 🤳 뒤 화면의 크기 — 3D가 잘라 그리는 칸과 DOM 테두리가 같은 식을 쓴다. 가로로 든 폰에서는 높이의 1/4을 넘지 않는다 */
export const mirrorBox = (w: number, h: number) => {
  const width = Math.round(Math.max(110, Math.min(250, Math.max(130, w * 0.27), h * 0.52)));
  return { width, height: Math.round(width * 0.46), top: 8 };
};
