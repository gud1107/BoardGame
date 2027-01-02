import type { Ctl, LocalEvent, LocalPlayer } from "./local";
import { SEAT_COLORS, SEAT_SYMBOLS, type ModeId } from "./data";
import { goneAt, gridOf, isPad, legAt, lightAt, planOf, segAt, stripCol, trailAt, warnAt } from "./floor";
import type { Snap, SnapBuffer } from "./net";

/** 화면(3D·2D)과 보드가 함께 쓰는 것. 매 프레임 바뀌므로 React 상태가 아니라 ref에 담는다 */
export interface SceneShared {
  buf: SnapBuffer;
  local: LocalPlayer;
  mySeat: number;
  /** 화면 기준으로 민 방향 (오른쪽, 위) */
  right: number;
  up: number;
  ctl: Ctl;
  labels: (HTMLDivElement | null)[];
  shake: number;
  /** 세로 화면이라 무대를 세워서 보고 있나 (조작 방향도 같이 돌린다) */
  turned: boolean;
  /** 화면 위아래로 점수판 · 단추가 가리는 높이 (px) */
  top: number;
  bottom: number;
  bursts: Burst[];
  onLocal: ((ev: LocalEvent[]) => void) | null;
}

export interface Burst {
  x: number;
  y: number;
  z: number;
  color: string;
  n: number;
  pow: number;
}

/** 화면에서 민 방향을 무대 방향으로 바꾸고 내 몸을 한 프레임 움직인다 */
export function tickLocal(sh: SceneShared, now: number) {
  sh.ctl.mx = sh.turned ? sh.up : sh.right;
  sh.ctl.mz = sh.turned ? sh.right : -sh.up;
  const ev = sh.local.tick(sh.buf, sh.mySeat, now, sh.ctl);
  if (ev.length > 0) sh.onLocal?.(ev);
}

/* ── 칸 그림 (3D · 2D 공용) ─────────────────────────────────────────── */

/** 칸 위 그림: 0~7 사람 무늬, 그 다음은 아래 상수 */
export const ICON = { bomb: 8, star: 9, mole: 10, foot: 11, pad: 12, goal: 13, warn: 14 } as const;
export const ICON_TEXT = [...SEAT_SYMBOLS, "💣", "⭐", "🐹", "👣", "✔", "⚑", "!"] as const;

export interface TileLook {
  gone: boolean;
  /** 곧 사라짐 0..1 */
  warn: number;
  color: string;
  /** 빛나는 정도 0..1 */
  glow: number;
  icon: number;
  /** 초록 기둥 */
  pad: boolean;
}

const BASE = ["#274a94", "#2f56a8"] as const;
const LIGHT = { green: ["#1f6b55", "#237a61"], yellow: ["#a87b12", "#b98a1c"], red: ["#7c2436", "#8a2b3e"] } as const;

/** 지금 내 화면의 바닥. 배열은 다시 쓰므로 들고 있지 말 것 */
export function floorLook(sh: SceneShared, now: number, out: TileLook[]): TileLook[] {
  const s = sh.buf.latest();
  if (!s) return out;
  const g = gridOf(s.seatCount);
  const t = sh.buf.simLive(now);
  const w = sh.local.world(s);
  const seg = segAt(w, t);
  const plan = seg ? planOf(seg, s.seatCount) : null;
  const light = seg?.m === "freeze" && plan ? lightAt(plan, (t - seg.from) / 1000).color : null;
  const beat = 0.5 + 0.5 * Math.sin(now * 0.009);
  out.length = g.n;
  for (let i = 0; i < g.n; i++) {
    const o = (out[i] ??= { gone: false, warn: 0, color: BASE[0], glow: 0, icon: -1, pad: false });
    const alt = ((i % g.w) + Math.floor(i / g.w)) % 2;
    o.gone = goneAt(w, i, t);
    o.warn = o.gone ? 0 : warnAt(w, i, t);
    o.pad = false;
    o.icon = -1;
    o.color = light ? LIGHT[light][alt] : BASE[alt];
    o.glow = 0.3;
    if (o.gone) continue;
    const tr = seg?.m === "path" ? trailAt(w, i, t) : 0;
    if (isPad(w, i, t)) {
      o.pad = true;
      o.color = "#25d366";
      o.glow = 0.75;
      o.icon = ICON.pad;
    } else if (o.warn > 0) {
      o.color = "#ff4b2e";
      o.glow = 0.25 + o.warn * 0.55;
      if (o.warn > 0.5) o.icon = ICON.warn;
    } else if (tr === 2) {
      o.color = "#34e0ff";
      o.glow = 0.75 + beat * 0.2;
      o.icon = ICON.foot;
    } else if (tr === 1 && plan && seg) {
      const l = legAt(plan, (t - seg.from) / 1000);
      const goal = !!l && stripCol(g, i, l.leg.dir > 0 ? 1 : -1);
      o.color = goal ? "#25d366" : "#3d7be0";
      o.glow = goal ? 0.55 : 0.35;
      if (goal && Math.floor(i / g.w) % 2 === 0) o.icon = ICON.goal;
    }
  }
  for (const m of sh.buf.markList()) {
    const o = out[m.i];
    if (!o || o.gone || m.k === 0 || sh.local.isTaken(m.id)) continue;
    if (m.k === 1) {
      const mine = m.s === sh.mySeat;
      o.color = SEAT_COLORS[m.s];
      o.glow = mine ? 0.7 + beat * 0.3 : 0.12;
      o.icon = m.s;
    } else if (m.k === 2) {
      o.color = "#ffc933";
      o.glow = 0.75;
      o.icon = ICON.mole;
    } else if (m.k === 3) {
      o.color = "#fff3b0";
      o.glow = 0.7 + beat * 0.3;
      o.icon = ICON.star;
    } else {
      o.color = "#b3243b";
      o.glow = 0.45;
      o.icon = ICON.bomb;
    }
  }
  return out;
}

/** 지금 도는 모드 (총출동 사이 쉬는 동안은 다음 모드) */
export function modeNow(s: Snap, t: number): { m: ModeId; until: number; from: number; next: boolean } | null {
  for (const g of s.segs) if (t < g.until) return { m: g.m, until: g.until, from: g.from, next: t < g.from };
  return null;
}
