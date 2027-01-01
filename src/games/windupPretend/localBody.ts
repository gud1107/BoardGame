import { KEY_RANGE, SCATTER_MS, SPEED_KEEPER, SPEED_RUN, SPEED_WALK } from "./data";
import { collide } from "./map";
import type { Snap, SnapBuffer } from "./net";
import { WALTZ_SPIN, dollAt, planFor } from "./plan";
import { POSE_FIRST, POSE_LAST, isGagging, type BodyMode, type PosReport } from "./sim";

/** 내 몸 — 이 기기가 직접 움직인다. 3D 화면이 매 프레임 `stepLocal`을 부르고 보드가 0.1초마다 `reportOf`를 보낸다. */
export interface LocalBody {
  rs: number;
  x: number;
  z: number;
  /** 몸이 보는 쪽 */
  yaw: number;
  /** 카메라 */
  camYaw: number;
  camPitch: number;
  /** 입력 (화면 기준 오른쪽 · 앞) */
  mx: number;
  mz: number;
  wantRun: boolean;
  /** 인형 동작(3~6) — 한 번 누르면 움직일 때까지 유지, 0이면 안 함 */
  pose: BodyMode;
  lastPose: BodyMode;
  mode: BodyMode;
  modeAt: number;
  /** 시계공: 지금 열쇠가 닿는 인형 ("n12" · "p3") */
  target: string | null;
  spectate: number;
}

export const createLocal = (): LocalBody => ({ rs: -1, x: 0, z: 0, yaw: 0, camYaw: 0, camPitch: 0.42, mx: 0, mz: 0, wantRun: false, pose: 0, lastPose: POSE_LAST, mode: 0, modeAt: 0, target: null, spectate: -1 });

/** 다음 인형 동작으로 (누를 때마다 바뀐다) */
export function nextPose(b: LocalBody) {
  b.pose = b.lastPose = (b.lastPose >= POSE_LAST ? POSE_FIRST : b.lastPose + 1) as BodyMode;
}

/** 플레이어 인형이 왈츠를 도는 쪽 */
export const spinOf = (seat: number): 1 | -1 => (seat % 2 ? 1 : -1);

/** 새 라운드면 시작 자리로 */
export function syncLocal(b: LocalBody, s: Snap, seat: number) {
  const p = s.players[seat];
  if (!p || b.rs === s.rs) return;
  Object.assign(b, { rs: s.rs, x: p.x, z: p.z, yaw: p.yaw, camYaw: p.yaw, camPitch: 0.42, pose: 0, mode: 0, modeAt: 0, target: null, spectate: -1 } satisfies Partial<LocalBody>);
}

export function stepLocal(b: LocalBody, s: Snap, buf: SnapBuffer, seat: number, dt: number, now: number) {
  const p = s.players[seat];
  if (!p || s.phase !== "play" || p.st !== "play") {
    b.mode = 0;
    b.target = null;
    return;
  }
  const t = buf.time(now);
  const keeper = seat === s.keeper.seat;
  const held = keeper ? s.t < SCATTER_MS || s.t < s.keeper.dizzyUntil : isGagging(s, p) && (p.burst || p.gag !== "chicken");
  const l = Math.min(1, Math.hypot(b.mx, b.mz));
  let mode: BodyMode = 0;
  if (held) b.pose = 0;
  else if (l > 0.12) {
    b.pose = 0;
    const run = !keeper && b.wantRun;
    mode = run ? 2 : 1;
    // 인형은 늘 같은 빠르기로 걷는다 (조이스틱을 살짝 밀어도 티 나게 느려지지 않는다)
    const speed = keeper ? SPEED_KEEPER : run ? SPEED_RUN : SPEED_WALK;
    const n = Math.hypot(b.mx, b.mz);
    const f = b.mz / n;
    const r = b.mx / n;
    const dx = -Math.sin(b.camYaw) * f + Math.cos(b.camYaw) * r;
    const dz = -Math.cos(b.camYaw) * f - Math.sin(b.camYaw) * r;
    const to = { x: b.x + dx * speed * dt, z: b.z + dz * speed * dt };
    collide(to);
    b.x = to.x;
    b.z = to.z;
    let turn = Math.atan2(-dx, -dz) - b.yaw;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    b.yaw += turn * Math.min(1, dt * 9);
  } else mode = b.pose;
  if (mode !== b.mode) {
    // 돌던 쪽을 그대로 보고 멈춘다 (몸이 휙 돌아가면 태엽 인형과 달라 보인다)
    if (b.mode === POSE_FIRST) b.yaw += (spinOf(seat) * WALTZ_SPIN * Math.max(0, t - b.modeAt)) / 1000;
    b.mode = mode;
    b.modeAt = t;
  }
  b.target = keeper && !held ? pickTarget(b, s, buf, now) : null;
  // 방장이 크게 다른 자리를 말하면 맞춘다
  if (Math.hypot(p.x - b.x, p.z - b.z) > 3.5) {
    b.x = p.x;
    b.z = p.z;
  }
}

/** 카메라가 보는 쪽에서 가장 가까운 인형 — 태엽 인형과 사람을 구별하지 않는다 */
function pickTarget(b: LocalBody, s: Snap, buf: SnapBuffer, now: number): string | null {
  const plan = planFor(s.rs, s.options.crowd);
  const t = buf.time(now);
  let best: string | null = null;
  let bs = Infinity;
  const see = (id: string, x: number, z: number) => {
    const d = Math.hypot(x - b.x, z - b.z);
    if (d > KEY_RANGE) return;
    let a = Math.atan2(-(x - b.x), -(z - b.z)) - b.camYaw;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    if (Math.abs(a) > 0.95) return;
    const v = Math.abs(a) * 1.6 + d * 0.5;
    if (v < bs) {
      bs = v;
      best = id;
    }
  };
  for (let i = 0; i < plan.dolls.length; i++) {
    const at = dollAt(plan, i, t, s.extras);
    see(`n${i}`, at.x, at.z);
  }
  for (const q of s.players) {
    if (q.seat === s.keeper.seat || q.st !== "play") continue;
    const at = buf.body(q.seat, now) ?? q;
    see(`p${q.seat}`, at.x, at.z);
  }
  return best;
}

export function reportOf(b: LocalBody): PosReport {
  const r = (v: number) => Math.round(v * 100) / 100;
  return { x: r(b.x), z: r(b.z), yaw: r(b.yaw), m: b.mode };
}
