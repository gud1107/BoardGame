import { blocked } from "./arena";
import { rangeOf, sideSign, teamOf } from "./data";
import type { Ctl, LocalPlayer } from "./local";
import type { SnapBuffer } from "./net";
import { ballPos, isOut, type Ball } from "./sim";

/** 화면(3D·2D)과 보드가 함께 쓰는 것. 매 프레임 바뀌므로 React 상태가 아니라 ref에 담는다 */
export interface SceneShared {
  buf: SnapBuffer;
  local: LocalPlayer;
  mySeat: number;
  /** 손님이면 내 물감을 미리 그린다 */
  predict: boolean;
  ctl: Ctl;
  /** 마우스 (캔버스 NDC). 터치면 null */
  pointer: { x: number; y: number } | null;
  /** 마우스 아래 바닥 점 */
  aimWorld: { x: number; z: number } | null;
  labels: (HTMLDivElement | null)[];
  shake: number;
  /** 2D 화면이 마당을 옆으로 눕혔나 (조작 방향도 같이 돌린다) */
  turned: boolean;
  bursts: Burst[];
}

export interface Burst {
  x: number;
  y: number;
  z: number;
  team: number;
  n: number;
  pow: number;
  ring?: number;
}

export const newCtl = (): Ctl => ({ mx: 0, mz: 0, aim: -Math.PI / 2, dist: 6, fire: false, slide: false });

/** 마우스가 가리키는 곳으로 겨누고, 내 몸을 한 프레임 움직인다 */
export function tickLocal(sh: SceneShared, now: number) {
  const b = sh.local.body;
  if (sh.pointer && sh.aimWorld) {
    const dx = sh.aimWorld.x - b.x;
    const dz = sh.aimWorld.z - b.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.35) sh.ctl.aim = Math.atan2(dz, dx);
    sh.ctl.dist = d;
  }
  sh.local.tick(sh.buf, sh.mySeat, now, sh.ctl, sh.predict);
}

/** 화면 위쪽이 늘 상대 진영이 되게 (1팀은 반대로 본다) */
export const flipOf = (seat: number) => sideSign(teamOf(seat));

/** 화면에서 (오른쪽, 위)로 민 것을 마당 방향으로 */
export function screenToField(sh: SceneShared, right: number, up: number): { x: number; z: number } {
  const f = flipOf(sh.mySeat);
  return sh.turned ? { x: -up * f, z: -right * f } : { x: right * f, z: -up * f };
}

/** 지금 그릴 물감: 남의 것은 조금 늦게, 내 것은(손님이면) 내 기기가 쏜 그대로 */
export function* flying(sh: SceneShared, now: number): Generator<{ b: Ball; t: number }> {
  const s = sh.buf.latest();
  if (!s) return;
  const late = sh.buf.simNow(now);
  const live = sh.buf.simLive(now);
  for (const b of s.balls) {
    if (sh.predict && b.seat === sh.mySeat && b.kind !== 2) continue;
    const t = b.seat === sh.mySeat ? live : late;
    if (t < b.t0 || t >= b.t1) continue;
    yield { b, t };
  }
  for (const b of sh.local.balls) if (live >= b.t0 && live < b.t1) yield { b, t: live };
}
export { ballPos };

/** 터치 조준 도움: 겨눈 쪽 가까이에 상대가 있으면 그쪽으로 살짝 끌어 준다 */
export function assistAim(sh: SceneShared, aim: number, now: number): { aim: number; dist: number } | null {
  const s = sh.buf.latest();
  const a = sh.buf.arena();
  const me = s?.players[sh.mySeat];
  if (!s || !a || !me) return null;
  const b = sh.local.body;
  const range = rangeOf(me.weapon) + 0.8;
  let best: { aim: number; dist: number } | null = null;
  let score = 0.3;
  for (const p of s.players) {
    if (p.team === me.team || isOut(p, s.t)) continue;
    const q = sh.buf.body(p.seat, now);
    if (!q) continue;
    const d = Math.hypot(q.x - b.x, q.z - b.z);
    if (d > range || blocked(a, b.x, b.z, q.x, q.z, 1.1)) continue;
    const to = Math.atan2(q.z - b.z, q.x - b.x);
    const off = Math.abs(Math.atan2(Math.sin(to - aim), Math.cos(to - aim)));
    if (off < score) {
      score = off;
      best = { aim: to, dist: d + 0.6 };
    }
  }
  return best;
}
