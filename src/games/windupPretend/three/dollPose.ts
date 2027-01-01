import { BOW_RATE, WALTZ_SPIN, type Act } from "../plan";

/** 인형 한 개의 몸짓 → 부위별 각도. 태엽 인형과 사람이 똑같은 함수를 쓴다 (몸짓만으로는 구별되지 않게). */
export interface Pose {
  y: number;
  /** 앞으로 숙임 · 옆으로 기울임 · 제자리 회전 */
  pitch: number;
  roll: number;
  spin: number;
  squash: number;
  /** 팔: 앞뒤 흔들기(x) · 옆으로 들기(z) */
  aLx: number;
  aRx: number;
  aLz: number;
  aRz: number;
  lL: number;
  lR: number;
  /** 등 태엽 도는 빠르기 */
  key: number;
}

const P: Pose = { y: 0, pitch: 0, roll: 0, spin: 0, squash: 1, aLx: 0, aRx: 0, aLz: 0.18, aRz: 0.18, lL: 0, lR: 0, key: 1 };
const { sin, cos, PI, abs, min, max } = Math;

/** since = 몸짓을 시작한 뒤 ms, clock = 라운드 시각, twitch = 움찔·킥킥 들썩임 */
export function poseOf(act: Act, since: number, clock: number, id: number, dir: 1 | -1, twitch = false): Pose {
  const o = P;
  o.y = o.pitch = o.roll = o.spin = o.aLx = o.aRx = o.lL = o.lR = 0;
  o.squash = 1;
  o.aLz = o.aRz = 0.18;
  o.key = 1;
  const s = since / 1000;
  const ease = min(1, s / 0.35);
  switch (act) {
    case "march":
    case "run": {
      const f = clock / 1000 * (act === "run" ? 15 : 8.6) + id * 1.7;
      const k = act === "run" ? 0.95 : 0.5;
      o.lL = sin(f) * k;
      o.lR = -o.lL;
      o.aLx = -o.lL * 0.9;
      o.aRx = o.lL * 0.9;
      o.roll = sin(f) * 0.07;
      o.y = abs(cos(f)) * (act === "run" ? 0.09 : 0.04);
      if (act === "run") o.pitch = 0.22;
      break;
    }
    case "waltz":
      o.spin = dir * s * WALTZ_SPIN;
      o.aLz = o.aRz = 0.18 + ease * 1.15;
      o.y = abs(sin(s * 2.4)) * 0.05;
      o.roll = sin(s * 2.4) * 0.05;
      break;
    case "bow":
      o.pitch = max(0, sin(s * BOW_RATE)) * 0.75;
      o.aLx = o.aRx = o.pitch * 0.4;
      break;
    case "sit":
      o.y = -0.27 * ease;
      o.lL = o.lR = 1.45 * ease;
      o.roll = sin(s * 1.6) * 0.05;
      break;
    case "cheer":
      o.aLz = o.aRz = 0.18 + ease * 2.4 + sin(s * 6) * 0.14;
      o.y = abs(sin(s * 3)) * 0.12;
      break;
    case "chicken": {
      const f = s * 17;
      o.aLz = o.aRz = 1.35 + sin(f) * 0.95;
      o.pitch = 0.38 + sin(s * 11) * 0.28;
      o.lL = sin(s * 11) * 0.95;
      o.lR = -o.lL;
      o.y = abs(sin(s * 11)) * 0.2;
      break;
    }
    case "whirl":
      o.spin = dir * s * 16;
      o.aLz = o.aRz = 1.55;
      o.roll = sin(s * 5) * 0.22;
      o.y = abs(sin(s * 5.2)) * 0.34;
      o.key = 6;
      break;
    case "hiccup": {
      const h = max(0, sin(min(1, (s % 0.6) / 0.38) * PI));
      o.y = h * 0.75;
      o.squash = 1 + h * 0.25;
      o.aLz = o.aRz = 0.18 + h * 1.9;
      o.lL = h * 0.5;
      o.lR = -h * 0.5;
      break;
    }
    case "nut": {
      // 낑낑 1.6초 → 퐁 하고 튀어 오른다
      const strain = s < 1.6 ? 1 : 0;
      const pop = s > 1.6 ? max(0, sin(min(1, (s - 1.6) / 0.45) * PI)) : 0;
      o.y = -0.2 + pop * 0.7;
      o.pitch = 0.5 - pop * 0.4;
      o.lL = o.lR = 0.75;
      o.roll = strain * sin(s * 42) * 0.11;
      o.aLx = o.aRx = 0.95;
      o.aLz = o.aRz = 0.18 + pop * 1.6;
      o.squash = 0.9 + pop * 0.3;
      break;
    }
    case "boogie":
      o.roll = sin(s * 12) * 0.46;
      o.spin = sin(s * 6) * 0.9;
      o.aLz = 1.4 + sin(s * 12) * 1.3;
      o.aRz = 1.4 - sin(s * 12) * 1.3;
      o.lL = sin(s * 12) * 0.5;
      o.lR = -o.lL;
      o.y = abs(sin(s * 12)) * 0.2;
      break;
    case "burst":
      o.spin = s * 9;
      o.y = abs(sin(s * 8)) * 0.5;
      o.roll = sin(s * 13) * 0.4;
      o.aLz = 1.6 + sin(s * 22) * 1;
      o.aRz = 1.6 - sin(s * 22) * 1;
      o.lL = sin(s * 20) * 0.9;
      o.lR = -o.lL;
      o.key = 12;
      break;
    case "wound":
      o.spin = s * 22 * max(0, 1 - s / 1.6);
      o.y = 0.05;
      o.roll = sin(s * 30) * 0.12;
      o.key = 20;
      break;
    case "idle":
      break;
  }
  if (twitch) {
    o.roll += sin(clock / 24) * 0.15;
    o.y += abs(sin(clock / 75)) * 0.1;
    o.aLz += 0.35 + sin(clock / 30) * 0.2;
    o.aRz += 0.35 - sin(clock / 30) * 0.2;
  }
  return o;
}
