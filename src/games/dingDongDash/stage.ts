import type { Ctl, LocalPlayer } from "./local";
import type { SnapBuffer } from "./net";
import { has, isCloaked } from "./sim";
import type { Snap } from "./net";

/** 화면(3D·2D)과 보드가 함께 쓰는 것. 매 프레임 바뀌므로 React 상태가 아니라 ref에 담는다 */
export interface SceneShared {
  buf: SnapBuffer;
  local: LocalPlayer;
  mySeat: number;
  ctl: Ctl;
  /** 사람 이름표 · 아지트 이름표 */
  labels: (HTMLDivElement | null)[];
  signs: (HTMLDivElement | null)[];
  shake: number;
  bursts: Burst[];
}
export interface Burst {
  x: number;
  y: number;
  z: number;
  color: string;
  n: number;
  pow: number;
}

export const newCtl = (): Ctl => ({ mx: 0, mz: 0, sprint: false });

export const inBody = (s: Snap, seat: number) => s.phase === "ring" || s.phase === "chase" || s.phase === "shout" || s.phase === "reveal" ? !s.players[seat]?.away && s.players[seat]?.status === "run" : false;

/** 화면에 그릴 자리: 내 몸은 내 기기 그대로, 남은 조금 늦게 */
export function poseOf(sh: SceneShared, s: Snap, seat: number, now: number) {
  return seat === sh.mySeat && inBody(s, seat) ? sh.local.body : sh.buf.body(seat, now);
}

/** 이 사람이 내 눈에 어떻게 보이나: 1 보임 · 0.35 반투명(투명 망토를 쓴 우리 편) · 0 안 보임 */
export function seenBy(s: Snap, me: number, seat: number): number {
  const p = s.players[seat];
  if (!p) return 0;
  // 벨이 울리는 동안 집주인은 집 안에 있다
  if (seat === s.chaser && (s.phase === "picked" || s.phase === "ring" || s.phase === "pick")) return 0;
  if (s.phase === "chase" && isCloaked(p, s.t)) return me === s.chaser ? (has(s.players[me], "ears") ? 0.5 : 0) : 0.35;
  return 1;
}

/** 내가 지켜볼 사람: 잡혔거나 숨었으면 아직 도망 중인 사람, 아무도 없으면 집주인 */
export function focusSeat(s: Snap, me: number, keep: number): number {
  const p = s.players[me];
  if (!p || s.phase !== "chase" || p.status === "run") return me;
  if (s.players[keep]?.status === "run" && keep !== s.chaser && keep !== me) return keep;
  return s.players.find((q) => q.seat !== s.chaser && q.status === "run")?.seat ?? s.chaser;
}

/** 쫓는 사람과의 거리 (심장 소리·화면 가장자리에 쓴다). 집주인에게는 가장 가까운 상대까지의 거리 */
export function danger(sh: SceneShared, s: Snap, now: number): number {
  if (s.phase !== "chase") return 99;
  const me = poseOf(sh, s, sh.mySeat, now);
  if (!me || s.players[sh.mySeat]?.status !== "run") return 99;
  let d = 99;
  for (const p of s.players) {
    if (p.seat === sh.mySeat || p.status !== "run") continue;
    if (sh.mySeat !== s.chaser && p.seat !== s.chaser) continue;
    if (sh.mySeat === s.chaser && seenBy(s, sh.mySeat, p.seat) === 0) continue;
    const q = sh.buf.body(p.seat, now);
    if (q) d = Math.min(d, Math.hypot(q.x - me.x, q.z - me.z));
  }
  return d;
}
