import { ACCEL, BASE_R, BODY_R, ROLLER, SLIDE_COAST_MS, SPEED, SPEED_ENEMY, SPEED_OWN, SPEED_SLIDE, type Weapon } from "./data";
import { baseOf, pushOut, underfoot, type Arena } from "./arena";

/** 몸 움직이기 — 내 기기(내 몸)와 방장(봇)이 같은 함수를 쓴다 */
export interface Body {
  x: number;
  z: number;
  vx: number;
  vz: number;
  face: number;
  slide: boolean;
  /** 우리 색을 벗어난 채 미끄러진 시간 (ms) */
  coast: number;
}

export interface MoveInput {
  mx: number;
  mz: number;
  aim: number;
  fire: boolean;
  slide: boolean;
}

export const newBody = (): Body => ({ x: 0, z: 0, vx: 0, vz: 0, face: 0, slide: false, coast: 0 });

export function moveBody(b: Body, inp: MoveInput, dtMs: number, a: Arena, cells: Uint8Array, team: number, weapon: Weapon) {
  const dt = dtMs / 1000;
  const under = underfoot(a, cells, b.x, b.z, team);
  // 미끄럼: 쏘지 않을 때, 우리 색 위에서
  if (!inp.slide || inp.fire) {
    b.slide = false;
    b.coast = 0;
  } else if (under === 1) {
    b.slide = true;
    b.coast = 0;
  } else if (b.slide) {
    b.coast += dtMs;
    if (b.coast > SLIDE_COAST_MS || under === 2) b.slide = false;
  }
  const rolling = inp.fire && weapon === "roller";
  let sp = b.slide ? SPEED_SLIDE : under === 1 ? SPEED_OWN : under === 2 ? SPEED_ENEMY : SPEED;
  // 롤러는 칠하면서 나아가므로 상대 색에 덜 묶인다
  if (rolling) sp = under === 2 ? ROLLER.speed * 0.78 : ROLLER.speed;
  const l = Math.hypot(inp.mx, inp.mz);
  const k = l > 1 ? 1 / l : 1;
  const wx = inp.mx * k * sp;
  const wz = inp.mz * k * sp;
  const dx = wx - b.vx;
  const dz = wz - b.vz;
  const d = Math.hypot(dx, dz);
  const acc = (b.slide ? ACCEL * 0.8 : ACCEL) * dt;
  if (d <= acc) {
    b.vx = wx;
    b.vz = wz;
  } else {
    b.vx += (dx / d) * acc;
    b.vz += (dz / d) * acc;
  }
  const x0 = b.x;
  const z0 = b.z;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  pushOut(a, b);
  // 상대 출발 자리에는 못 들어간다
  const e = baseOf(a, 1 - team);
  const ed = Math.hypot(b.x - e.x, b.z - e.z);
  const er = BASE_R + BODY_R;
  if (ed < er) {
    const n = Math.max(1e-6, ed);
    b.x = e.x + ((b.x - e.x) / n) * er;
    b.z = e.z + ((b.z - e.z) / n) * er;
    pushOut(a, b);
  }
  if (dt > 0) {
    // 벽에 막힌 만큼 속도도 줄인다
    const mx = (b.x - x0) / dt;
    const mz = (b.z - z0) / dt;
    if (Math.abs(mx) < Math.abs(b.vx)) b.vx = mx;
    if (Math.abs(mz) < Math.abs(b.vz)) b.vz = mz;
  }
  const sp2 = Math.hypot(b.vx, b.vz);
  if ((b.slide || rolling) && sp2 > 0.6) b.face = Math.atan2(b.vz, b.vx);
  else b.face = inp.aim;
}
