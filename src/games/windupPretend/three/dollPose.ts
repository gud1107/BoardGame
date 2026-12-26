import type { Act } from "../plan";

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

/** since = 몸짓을 시작한 뒤 ms, clock = 계획 시각(종이 울리면 멈춘다) */
export function poseOf(act: Act, since: number, clock: number, id: number, dir: 1 | -1): Pose {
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
      const f = clock / 1000 * (act === "run" ? 15 : 7.6) + id * 1.7;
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
      o.spin = dir * s * 1.5;
      o.aLz = o.aRz = 0.18 + ease * 1.15;
      o.y = abs(sin(s * 2.4)) * 0.05;
      o.roll = sin(s * 2.4) * 0.05;
      break;
    case "bow":
      o.pitch = max(0, sin(s * 2.6)) * 0.75;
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
      o.aLz = o.aRz = 0.9 + sin(f) * 0.6;
      o.pitch = 0.3 + sin(s * 11) * 0.16;
      o.lL = sin(s * 11) * 0.6;
      o.lR = -o.lL;
      o.y = abs(sin(s * 11)) * 0.06;
      break;
    }
    case "whirl":
      o.spin = dir * s * 15;
      o.aLz = o.aRz = 1.45;
      o.key = 6;
      break;
    case "hiccup": {
      const h = max(0, sin(min(1, (s % 0.55) / 0.34) * PI));
      o.y = h * 0.34;
      o.squash = 1 + h * 0.12;
      o.aLz = o.aRz = 0.18 + h * 0.9;
      break;
    }
    case "nut": {
      const strain = s < 1.15 ? sin(s * 40) * 0.035 : 0;
      o.y = -0.2;
      o.pitch = 0.42;
      o.lL = 0.75;
      o.lR = 0.75;
      o.roll = strain;
      o.aLx = o.aRx = 0.95;
      o.squash = s > 1.15 && s < 1.35 ? 1.16 : 0.94;
      break;
    }
    case "boogie":
      o.roll = sin(s * 12) * 0.3;
      o.spin = sin(s * 6) * 0.5;
      o.aLz = 1.1 + sin(s * 12) * 0.9;
      o.aRz = 1.1 - sin(s * 12) * 0.9;
      o.y = abs(sin(s * 12)) * 0.08;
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
  return o;
}
