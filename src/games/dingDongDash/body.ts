import { ACCEL, AUG, LUNGE, STAMINA, STAM_BACK, STAM_DRAIN, STAM_REGEN, SPRINT_K, YARD_R } from "./data";
import { DOOR, pushOut, type Arena } from "./map";

/** 몸 움직이기 — 내 기기(내 몸)와 방장(봇)이 같은 함수를 쓴다 */
export interface Body {
  x: number;
  z: number;
  vx: number;
  vz: number;
  face: number;
  /** 전력질주 힘 0~100 · 지금 전력질주 중 · 다 써서 헐떡임 */
  stam: number;
  sprint: boolean;
  tired: boolean;
  /** 덮치기: 날아가는 시간 · 일어나는 시간 · 다시 쓸 때까지 (남은 ms) */
  lunge: number;
  rec: number;
  cd: number;
  /** 곧게 달린 시간 (킥보드) */
  straight: number;
}

export interface MoveInput {
  mx: number;
  mz: number;
  sprint: boolean;
  /** 이번에 덮치기를 눌렀나 (쫓는 사람) */
  lunge: boolean;
}

/** 지금 이 사람이 얼마나 빨리, 어떻게 움직일 수 있나 (sim.ts `moveCtx`가 만든다) */
export interface MoveCtx {
  a: Arena;
  chaser: boolean;
  /** 느려짐·증강까지 넣은 빠르기. 0이면 못 움직인다 */
  speed: number;
  lungs: boolean;
  scooter: boolean;
  tackle: boolean;
  hop: boolean;
  /** 벨을 누르는 동안: 집 앞을 못 벗어나고 전력질주도 없다 */
  yard: boolean;
}

export const newBody = (): Body => ({ x: 0, z: 0, vx: 0, vz: 0, face: 0, stam: STAMINA, sprint: false, tired: false, lunge: 0, rec: 0, cd: 0, straight: 0 });

export function moveBody(b: Body, inp: MoveInput, dtMs: number, c: MoveCtx) {
  const dt = dtMs / 1000;
  b.cd = Math.max(0, b.cd - dtMs);
  const l = Math.hypot(inp.mx, inp.mz);
  const k = l > 1 ? 1 / l : 1;
  const moving = l > 0.15 && c.speed > 0;
  let sp = c.speed;
  b.sprint = false;
  if (c.chaser) {
    if (inp.lunge && b.cd <= 0 && b.lunge <= 0 && b.rec <= 0 && c.speed > 0) {
      b.lunge = LUNGE.ms;
      b.cd = LUNGE.cd * (c.tackle ? AUG.tackleCd : 1);
      if (l > 0.15) b.face = Math.atan2(inp.mz, inp.mx);
    }
    if (c.scooter) {
      const turn = moving && Math.hypot(b.vx, b.vz) > 1 ? Math.cos(Math.atan2(inp.mz, inp.mx) - Math.atan2(b.vz, b.vx)) : 0;
      b.straight = turn > 0.9 ? b.straight + dtMs : Math.max(0, b.straight - dtMs * 4);
      b.straight = Math.min(AUG.scooterAfter + 400, b.straight);
      if (b.straight > AUG.scooterAfter) sp *= AUG.scooterK;
    }
  } else if (!c.yard) {
    if (b.stam <= 0) b.tired = true;
    else if (b.stam >= STAM_BACK) b.tired = false;
    if (inp.sprint && moving && !b.tired) {
      b.sprint = true;
      sp *= SPRINT_K;
      b.stam = Math.max(0, b.stam - STAM_DRAIN * dt * (c.lungs ? AUG.lungsDrain : 1));
    } else b.stam = Math.min(STAMINA, b.stam + STAM_REGEN * dt * (c.lungs ? AUG.lungsRegen : 1));
  }
  if (b.lunge > 0) {
    // 덮치기: 앞으로 쭉 날아간다
    b.lunge -= dtMs;
    b.vx = Math.cos(b.face) * LUNGE.speed;
    b.vz = Math.sin(b.face) * LUNGE.speed;
    if (b.lunge <= 0) {
      b.lunge = 0;
      b.rec = LUNGE.rec;
    }
  } else {
    if (b.rec > 0) {
      b.rec = Math.max(0, b.rec - dtMs);
      sp *= LUNGE.recK;
    }
    const wx = inp.mx * k * sp;
    const wz = inp.mz * k * sp;
    const dx = wx - b.vx;
    const dz = wz - b.vz;
    const d = Math.hypot(dx, dz);
    const acc = ACCEL * dt;
    if (d <= acc) {
      b.vx = wx;
      b.vz = wz;
    } else {
      b.vx += (dx / d) * acc;
      b.vz += (dz / d) * acc;
    }
  }
  const x0 = b.x;
  const z0 = b.z;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  if (c.yard) clampYard(b);
  pushOut(c.a, b, c.hop);
  if (dt > 0) {
    // 벽에 막힌 만큼 속도도 줄인다
    const mx = (b.x - x0) / dt;
    const mz = (b.z - z0) / dt;
    if (Math.abs(mx) < Math.abs(b.vx)) b.vx = mx;
    if (Math.abs(mz) < Math.abs(b.vz)) b.vz = mz;
  }
  if (b.lunge <= 0 && moving) b.face = Math.atan2(inp.mz, inp.mx);
}

/** 벨을 누르는 동안에는 집 앞마당 안에서만 */
export function clampYard(p: { x: number; z: number }) {
  p.z = Math.max(DOOR.z + 0.45, p.z);
  const dx = p.x - DOOR.x;
  const dz = p.z - DOOR.z;
  const d = Math.hypot(dx, dz);
  if (d > YARD_R) {
    p.x = DOOR.x + (dx / d) * YARD_R;
    p.z = DOOR.z + (dz / d) * YARD_R;
  }
}
