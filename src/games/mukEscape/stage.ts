import type { MutableRefObject } from "react";
import { between, type BodyEvent } from "./body";
import { ACORN_SHOW_MS, FAKE_REVEAL_MS, SEAT_COLORS, VEIL_CLEAR_MS, type Acorn, type Cut } from "./data";
import type { LocalMuk } from "./local";
import type { SnapBuffer } from "./net";
import { roundScript } from "./sim";

/** 3D·2D 무대가 같이 쓰는 것 (three를 끌어오지 않는다 — 2D만 쓰는 기기는 3D 코드를 받지 않게) */

export interface FxItem {
  ev: BodyEvent;
  at: number;
}

export interface SceneShared {
  buf: SnapBuffer;
  local: LocalMuk;
  mySeat: number;
  shake: number;
  labels: (HTMLDivElement | null)[];
  fx: FxItem[];
  /** 주방장 조준: 도마 위의 선 (끌고 있을 때 · 키보드 조준) */
  aim: { x: number; z: number; a: number; grid: boolean } | null;
  /** 화면 좌표(무대 안쪽 px) → 도마 좌표. 무대가 채운다 */
  pick: ((px: number, py: number) => { x: number; z: number } | null) | null;
}
export type Shared = MutableRefObject<SceneShared>;

export const seatColor = (s: number) => SEAT_COLORS[s % SEAT_COLORS.length];

/** 칼이 내려온 뒤 도마에 박혀 있는 시간 */
export const STICK_MS = 190;

export interface CutView {
  c: Cut;
  /** 예고 0→1 (1 = 내려침) */
  k: number;
  /** 내려친 뒤 지난 ms (예고 중이면 음수) */
  since: number;
  /** 헛칼이 들통났나 (0→1로 흐려진다) */
  fade: number;
  /** 김이 덜 걷혔나 */
  misty: boolean;
}

export interface FrameView {
  runT: number;
  /** 0 = 출발, 1 = 할머니 앞 */
  progress: number;
  cuts: CutView[];
  acorns: { a: Acorn; k: number }[];
}

/** 지금 화면에 보여야 할 칼과 도토리 */
export function frameView(sh: SceneShared, now: number): FrameView {
  const s = sh.buf.latest();
  if (!s) return { runT: 0, progress: 0, cuts: [], acorns: [] };
  const runT = sh.buf.hostNow(now) - s.runAt;
  const live = s.phase === "run" || s.phase === "settle" || s.phase === "countdown";
  const view: FrameView = { runT, progress: Math.max(0, Math.min(1, runT / s.runMs)), cuts: [], acorns: [] };
  if (!live) return { ...view, progress: s.phase === "roundEnd" || s.phase === "gameOver" ? Math.min(1, Math.max(0, ...s.players.map((p) => (p.alive ? s.runMs : p.deadAt))) / s.runMs) : 0 };
  const sc = roundScript(s);
  const list = [...(sc ? between(sc.cuts, runT - STICK_MS, runT + 1600) : []), ...s.hand];
  for (const c of list) {
    const left = c.t - runT;
    if (left > c.warn || left < -STICK_MS) continue;
    const fade = c.fake ? Math.max(0, Math.min(1, (FAKE_REVEAL_MS - left) / 200)) : 0;
    if (fade >= 1) continue;
    view.cuts.push({ c, k: Math.max(0, Math.min(1, 1 - left / c.warn)), since: -left, fade, misty: !!c.veil && left > VEIL_CLEAR_MS });
  }
  if (sc) for (const a of between(sc.acorns, runT - 60, runT + ACORN_SHOW_MS)) if (!(sh.local.at >= a.t)) view.acorns.push({ a, k: (a.t - runT) / ACORN_SHOW_MS });
  return view;
}

/** 이 자리 묵의 지금: 나는 내 기기가 굴린 것, 남은 스냅샷 사이를 이은 것 */
export function mukView(sh: SceneShared, seat: number, now: number) {
  const s = sh.buf.latest();
  const p = s?.players[seat];
  if (!s || !p || seat === s.chef) return null;
  if (seat === sh.mySeat && !p.bot) {
    const b = sh.local.body;
    return { x: b.x, v: b.v, poly: b.poly, pct: b.pct, alive: b.alive };
  }
  return { x: sh.buf.x(seat, now), v: p.v, poly: p.poly, pct: p.pct, alive: p.alive };
}
