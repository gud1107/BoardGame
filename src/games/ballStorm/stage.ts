import { BALL_INFO, SEAT_COLORS, type Arena } from "./data";
import type { SnapBuffer } from "./net";
import { moveBall, type Ball } from "./physics";
import { harmless, type GameEvent } from "./sim";

/** 3D·2D 무대가 같이 쓰는 것 (three를 끌어오지 않는다 — 2D만 쓰는 기기는 3D 코드를 받지 않게) */

export type CamMode = "follow" | "top";

export interface SceneShared {
  buf: SnapBuffer;
  mySeat: number;
  /** 화면 흔들림 세기 0~1 */
  shake: number;
  /** 이름표 DOM (자리 순서) */
  labels: (HTMLDivElement | null)[];
  cam: CamMode;
}

export interface FxItem {
  ev: GameEvent;
  at: number;
}

export const seatColor = (s: number) => SEAT_COLORS[s % SEAT_COLORS.length];

/** 되받아친 공은 친 사람 색, 얼린 공은 얼음색, 나머지는 공 종류 색 */
export function ballColor(b: Ball, t: number, owner: number): string {
  if (t < b.frostUntil) return "#dff7ff";
  return owner >= 0 ? seatColor(owner) : BALL_INFO[b.kind].color;
}

/** "나에게 오는 길": 이 시간(초) 안에 내 곁을 지나갈 공만 길을 그린다 */
export const PATH_S = 0.95;
const PATH_STEP = 1 / 30;
const NEAR_ME = 1.15;

/**
 * 공이 앞으로 지나갈 점들. 내 곁(1.15m)을 지나지 않으면 null — 공이 많아도 바닥이 어지럽지 않게.
 * 점은 [x0,z0,x1,z1,…], 마지막은 내게 가장 가까워지는 곳이다.
 */
export function pathToMe(b: Ball, t: number, A: Arena, me: { x: number; z: number }, seat: number): number[] | null {
  if (harmless(b, seat)) return null;
  const g = { ...b };
  const pts: number[] = [];
  let best = Infinity;
  let cut = 0;
  for (let s = 0; s < PATH_S; s += PATH_STEP) {
    moveBall(g, PATH_STEP, t + s * 1000, A);
    pts.push(g.x, g.z);
    const d = Math.hypot(g.x - me.x, g.z - me.z) - b.r;
    if (d < best) {
      best = d;
      cut = pts.length;
    }
  }
  return best < NEAR_ME ? pts.slice(0, cut) : null;
}
