"use client";

import { memo, useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { paintedTexture } from "@/games/shared/three/tableKit";
import { GAUGE_MAX, SHOTS, fighterAt, type ShotKind } from "../data";
import { IMPACTS, SHOT_KINDS, ST, type Ev } from "../sim";
import type { FightView } from "../view";
import { talismanTexture } from "./costume";

/**
 * 타격 불꽃 · 막기 · 먼지 · 장풍 · 벼락 · 봉인진 · 호랑이 신령 · 기력 오라 (룰북 §10).
 * 처음에 만들어 둔 것을 돌려 쓴다(풀) — 싸우는 도중에 새로 만들거나 React를 다시 그리지 않는다.
 */

type View = MutableRefObject<FightView>;

const m4 = new THREE.Matrix4();
const q4 = new THREE.Quaternion();
const p4 = new THREE.Vector3();
const s4 = new THREE.Vector3();
const e4 = new THREE.Euler();
const c4 = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const FRONT = 0.42;

/* ── 그림 ───────────────────────────────────────────────────────────── */

const T = {
  star: () =>
    paintedTexture("hanpan-star", 256, 256, (c, w, h) => {
      c.translate(w / 2, h / 2);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, w / 2);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.2, "rgba(255,255,255,0.75)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      for (let i = 0; i < 12; i++) {
        c.save();
        c.rotate((i / 12) * Math.PI * 2 + (i % 3) * 0.13);
        const l = i % 3 === 0 ? w * 0.5 : i % 3 === 1 ? w * 0.34 : w * 0.24;
        c.beginPath();
        c.moveTo(0, -11);
        c.lineTo(l, 0);
        c.lineTo(0, 11);
        c.fill();
        c.restore();
      }
      c.beginPath();
      c.arc(0, 0, w * 0.17, 0, Math.PI * 2);
      c.fill();
    }),
  slash: () =>
    paintedTexture("hanpan-slash", 512, 96, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, "rgba(255,255,255,1)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, h / 2);
      c.quadraticCurveTo(w / 2, h * 0.12, w, h / 2);
      c.quadraticCurveTo(w / 2, h * 0.7, 0, h / 2);
      c.fill();
    }),
  ring: () =>
    paintedTexture("hanpan-ring", 256, 256, (c, w, h) => {
      for (const [r, a, lw] of [[112, 0.25, 26], [112, 0.6, 12], [112, 1, 5]] as const) {
        c.strokeStyle = `rgba(255,255,255,${a})`;
        c.lineWidth = lw;
        c.beginPath();
        c.arc(w / 2, h / 2, r, 0, Math.PI * 2);
        c.stroke();
      }
    }),
  shield: () =>
    paintedTexture("hanpan-shield", 256, 256, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, 124);
      g.addColorStop(0, "rgba(255,255,255,0.05)");
      g.addColorStop(0.8, "rgba(255,255,255,0.4)");
      g.addColorStop(0.95, "rgba(255,255,255,1)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.beginPath();
      for (let i = 0; i < 6; i++) c.lineTo(w / 2 + Math.cos((i / 6) * Math.PI * 2) * 122, h / 2 + Math.sin((i / 6) * Math.PI * 2) * 122);
      c.closePath();
      c.fill();
    }),
  dust: () =>
    paintedTexture("hanpan-dust", 128, 128, (c, w, h) => {
      for (let i = 0; i < 9; i++) {
        const x = w / 2 + Math.cos(i * 2.1) * 24, y = h / 2 + Math.sin(i * 1.7) * 18, r = 24 + (i % 3) * 9;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "rgba(255,255,255,0.34)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
      }
    }),
  glow: () =>
    paintedTexture("hanpan-glow", 128, 128, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.25, "rgba(255,255,255,0.55)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }),
  aura: () =>
    paintedTexture("hanpan-aura", 128, 256, (c, w, h) => {
      for (let i = 0; i < 9; i++) {
        const x = w * (0.16 + 0.085 * i), top = h * (0.12 + Math.abs(i - 4) * 0.09 + (i % 2) * 0.1);
        const g = c.createLinearGradient(0, h, 0, top);
        g.addColorStop(0, "rgba(255,255,255,0.5)");
        g.addColorStop(0.5, "rgba(255,255,255,0.2)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(x - 15, h);
        c.quadraticCurveTo(x - 9, h * 0.55, x, top);
        c.quadraticCurveTo(x + 9, h * 0.55, x + 15, h);
        c.fill();
      }
      // 판의 네모난 가장자리가 보이지 않게 아래와 양옆을 지운다
      c.globalCompositeOperation = "destination-in";
      const low = c.createLinearGradient(0, h, 0, h * 0.62);
      low.addColorStop(0, "rgba(0,0,0,0)");
      low.addColorStop(1, "rgba(0,0,0,1)");
      c.fillStyle = low;
      c.fillRect(0, 0, w, h);
      const side = c.createLinearGradient(0, 0, w, 0);
      side.addColorStop(0, "rgba(0,0,0,0)");
      side.addColorStop(0.36, "rgba(0,0,0,1)");
      side.addColorStop(0.64, "rgba(0,0,0,1)");
      side.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = side;
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = "source-over";
    }),
  bolt: () =>
    paintedTexture("hanpan-bolt", 256, 1024, (c, w, h) => {
      const line = (seed: number, x0: number, spread: number, y1: number, lw: number) => {
        c.beginPath();
        c.moveTo(x0, 0);
        let x = x0;
        for (let y = 0, i = 0; y < y1; i++) {
          y += 38 + (Math.abs(Math.sin(i * 12.9 + seed) * 43758.5) % 1) * 38;
          x += ((Math.abs(Math.sin(i * 78.2 + seed) * 43758.5) % 1) - 0.5) * spread;
          x = Math.max(24, Math.min(w - 24, x));
          c.lineTo(y >= y1 ? w / 2 : x, Math.min(y, y1));
        }
        c.lineWidth = lw;
        c.stroke();
      };
      c.lineJoin = "round";
      for (const [style, blur, k] of [["rgba(255,255,255,0.35)", 34, 3.2], ["rgba(255,255,255,0.8)", 14, 1.7], ["#ffffff", 0, 0.8]] as const) {
        c.strokeStyle = style;
        c.shadowColor = "#fff";
        c.shadowBlur = blur;
        line(3.1, w / 2, 95, h, 9 * k);
        line(8.4, w / 2 - 14, 130, h * 0.62, 4 * k);
        line(5.9, w / 2 + 18, 140, h * 0.78, 4 * k);
      }
    }),
  seal: () =>
    paintedTexture("hanpan-seal", 256, 256, (c, w, h) => {
      c.translate(w / 2, h / 2);
      c.strokeStyle = "#fff";
      c.fillStyle = "#fff";
      c.shadowColor = "#fff";
      c.shadowBlur = 10;
      c.lineWidth = 6;
      for (const r of [116, 92]) {
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.stroke();
      }
      c.lineWidth = 4;
      c.beginPath();
      for (let i = 0; i < 9; i++) c.lineTo(Math.cos((i * 3 * Math.PI * 2) / 8) * 90, Math.sin((i * 3 * Math.PI * 2) / 8) * 90);
      c.stroke();
      c.font = '700 21px "Noto Sans KR", "Malgun Gothic", sans-serif';
      c.textAlign = "center";
      c.textBaseline = "middle";
      [..."멈춰라꼼짝마라"].forEach((ch, i, a) => {
        c.save();
        c.rotate((i / a.length) * Math.PI * 2);
        c.fillText(ch, 0, -104);
        c.restore();
      });
      c.beginPath();
      c.arc(0, 0, 17, 0, Math.PI * 2);
      c.fill();
    }),
  wind: () =>
    paintedTexture("hanpan-wind", 256, 256, (c, w, h) => {
      c.lineCap = "round";
      for (const [r, x, lw, a] of [[96, 118, 26, 0.3], [96, 118, 13, 0.95], [72, 96, 9, 0.6], [50, 78, 6, 0.4]] as const) {
        c.strokeStyle = `rgba(255,255,255,${a})`;
        c.lineWidth = lw;
        c.beginPath();
        c.arc(x, h / 2, r, -1.05, 1.05);
        c.stroke();
      }
    }),
  moon: () =>
    paintedTexture("hanpan-moon", 256, 256, (c, w, h) => {
      const g = c.createLinearGradient(60, 0, w, 0);
      g.addColorStop(0, "rgba(255,255,255,0.1)");
      g.addColorStop(1, "rgba(255,255,255,1)");
      c.fillStyle = g;
      c.shadowColor = "#fff";
      c.shadowBlur = 16;
      c.beginPath();
      c.arc(112, h / 2, 104, -1.36, 1.36);
      c.arc(56, h / 2, 128, 0.92, -0.92, true);
      c.closePath();
      c.fill();
    }),
  tiger: () => paintedTexture("hanpan-tiger", 1024, 512, drawTiger),
};

const textures = () => {
  const out = {} as Record<keyof typeof T, THREE.Texture>;
  for (const k of Object.keys(T) as (keyof typeof T)[]) out[k] = T[k]();
  return out;
};

/** 민화풍 호랑이 신령 (오른쪽을 보고 달린다). 직접 그림 */
function drawTiger(c: CanvasRenderingContext2D) {
  const limb = (pts: number[][], w: number) => {
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    c.quadraticCurveTo(pts[1][0], pts[1][1], pts[2][0], pts[2][1]);
    c.stroke();
  };
  const body = () => {
    c.beginPath();
    c.moveTo(236, 226);
    c.bezierCurveTo(300, 118, 470, 146, 560, 142);
    c.bezierCurveTo(660, 138, 730, 118, 790, 168);
    c.bezierCurveTo(800, 262, 760, 330, 690, 336);
    c.bezierCurveTo(560, 344, 480, 306, 390, 330);
    c.bezierCurveTo(300, 350, 214, 310, 236, 226);
    c.fill();
  };
  const all = (grow: number) => {
    c.lineCap = "round";
    c.lineJoin = "round";
    limb([[250, 236], [96, 206], [78, 84]], 26 + grow);
    limb([[78, 84], [70, 30], [122, 34]], 22 + grow);
    limb([[330, 296], [226, 350], [128, 398]], 62 + grow);
    limb([[128, 398], [96, 408], [74, 390]], 42 + grow);
    limb([[392, 300], [318, 400], [226, 446]], 52 + grow);
    limb([[226, 446], [198, 456], [176, 442]], 38 + grow);
    limb([[690, 292], [800, 330], [908, 372]], 58 + grow);
    limb([[908, 372], [938, 382], [952, 366]], 44 + grow);
    limb([[640, 306], [716, 396], [820, 432]], 50 + grow);
    limb([[820, 432], [850, 440], [866, 426]], 38 + grow);
    if (grow) {
      c.lineWidth = grow;
      c.stroke();
    }
    body();
    if (grow) {
      c.lineWidth = grow;
      c.stroke();
    }
    c.beginPath();
    c.arc(812, 172, 88 + grow / 2, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.ellipse(872, 206, 56 + grow / 2, 42 + grow / 2, 0.15, 0, Math.PI * 2);
    c.fill();
    for (const [x, y, r] of [[762, 96, 28], [834, 84, 26]]) {
      c.beginPath();
      c.arc(x, y, r + grow / 2, 0, Math.PI * 2);
      c.fill();
    }
  };
  c.clearRect(0, 0, 1024, 512);
  // 뒤로 흐르는 기운
  c.lineCap = "round";
  for (let i = 0; i < 13; i++) {
    const y = 110 + i * 26;
    const g = c.createLinearGradient(0, 0, 620, 0);
    g.addColorStop(0, "rgba(125,211,252,0)");
    g.addColorStop(1, "rgba(191,236,255,0.5)");
    c.strokeStyle = g;
    c.lineWidth = 7 + (i % 3) * 7;
    c.beginPath();
    c.moveTo(8 + (i % 4) * 26, y + 12);
    c.bezierCurveTo(180, y - 34, 330, y + 40, 600, y * 0.5 + 118);
    c.stroke();
  }
  c.shadowColor = "#7dd3fc";
  c.shadowBlur = 34;
  c.fillStyle = c.strokeStyle = "#ecfeff";
  all(17);
  c.shadowBlur = 0;
  const fur = c.createLinearGradient(0, 90, 0, 460);
  fur.addColorStop(0, "#fb923c");
  fur.addColorStop(0.55, "#fbbf24");
  fur.addColorStop(1, "#fef3c7");
  c.fillStyle = c.strokeStyle = fur;
  all(0);
  // 배 · 가슴 · 주둥이
  c.fillStyle = "#fffbeb";
  c.beginPath();
  c.ellipse(560, 316, 170, 22, 0.02, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.ellipse(876, 212, 47, 33, 0.15, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.ellipse(806, 232, 46, 24, 0.5, 0, Math.PI * 2);
  c.fill();
  // 줄무늬
  c.strokeStyle = "#1c1917";
  const stripe = (x: number, y: number, dx: number, dy: number, w: number) => {
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + dx * 0.2 - 12, y + dy * 0.6, x + dx, y + dy);
    c.stroke();
  };
  for (let i = 0; i < 9; i++) stripe(300 + i * 50, 150 + Math.abs(i - 4) * 4, -16, 62 + (i % 2) * 28, 12 - (i % 2) * 3);
  for (const [x, y, dx, dy] of [[268, 330, 26, 30], [236, 348, 24, 30], [204, 364, 20, 28], [330, 362, 24, 22], [300, 386, 22, 22], [772, 318, -14, 32], [812, 334, -14, 32], [706, 368, -12, 28], [744, 392, -12, 26]]) stripe(x, y, dx, dy, 9);
  for (const [x, y] of [[148, 196], [110, 160], [86, 118], [78, 66]]) stripe(x, y, 14, 18, 9);
  // 얼굴
  c.lineWidth = 9;
  for (const [x, y, dx, dy] of [[742, 146, 34, 10], [734, 180, 34, 4], [744, 214, 30, -6]]) stripe(x, y, dx, dy, 9);
  c.lineWidth = 7;
  c.beginPath();
  for (const y of [100, 116, 132]) {
    c.moveTo(790, y);
    c.lineTo(822, y - 2);
  }
  c.moveTo(806, 98);
  c.lineTo(806, 133);
  c.stroke();
  c.fillStyle = "#1c1917";
  for (const [x, y] of [[762, 96], [834, 84]]) {
    c.beginPath();
    c.arc(x, y, 13, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = "#fef08a";
  c.shadowColor = "#fde047";
  c.shadowBlur = 20;
  c.beginPath();
  c.ellipse(836, 162, 19, 14, 0.2, 0, Math.PI * 2);
  c.fill();
  c.shadowBlur = 0;
  c.fillStyle = "#0c0a09";
  c.beginPath();
  c.ellipse(842, 163, 6, 12, 0, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 10;
  c.beginPath();
  c.moveTo(812, 146);
  c.lineTo(864, 150);
  c.stroke();
  // 코 · 벌린 입 · 송곳니
  c.beginPath();
  c.ellipse(920, 190, 14, 10, 0.3, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#7f1d1d";
  c.beginPath();
  c.moveTo(846, 232);
  c.quadraticCurveTo(890, 226, 926, 214);
  c.quadraticCurveTo(930, 262, 884, 270);
  c.quadraticCurveTo(852, 268, 846, 232);
  c.fill();
  c.fillStyle = "#ffffff";
  for (const [x, y, d] of [[908, 219, 1], [872, 229, 1], [900, 263, -1], [872, 266, -1]]) {
    c.beginPath();
    c.moveTo(x - 8, y);
    c.lineTo(x + 8, y - 1);
    c.lineTo(x + 1, y + 21 * d);
    c.fill();
  }
  c.strokeStyle = "rgba(255,255,255,0.9)";
  c.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    c.moveTo(884, 206 + i * 6);
    c.quadraticCurveTo(930, 196 + i * 14, 984, 186 + i * 24);
    c.stroke();
  }
}

/* ── 불꽃 풀 ────────────────────────────────────────────────────────── */

interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  t: number;
  life: number;
  size: number;
  g: number;
  c: THREE.Color;
}
interface Card {
  tex: keyof typeof T;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  s0: number;
  s1: number;
  ratio: number;
  rot: number;
  spin: number;
  t: number;
  life: number;
  color: THREE.Color;
  alpha: number;
  floor: boolean;
  add: boolean;
}

const BITS = 220;
const CARDS = 34;

const IMPACT_COLOR: Record<(typeof IMPACTS)[number], [string, string]> = {
  fist: ["#fff3c4", "#fbbf24"],
  kick: ["#e0f2fe", "#38bdf8"],
  blade: ["#ffffff", "#a5b4fc"],
  magic: ["#f5d0fe", "#a855f7"],
  body: ["#ffedd5", "#f97316"],
};

/** 연출 사건을 받아 그림을 띄운다. 3D 장면이 매 프레임 `step`을 부른다 */
export class FxPool {
  bits: Bit[] = Array.from({ length: BITS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 1, life: 0, size: 0, g: 0, c: new THREE.Color() }));
  cards: Card[] = Array.from({ length: CARDS }, () => ({ tex: "star", x: 0, y: 0, z: 0, vx: 0, vy: 0, s0: 0, s1: 0, ratio: 1, rot: 0, spin: 0, t: 1, life: 0, color: new THREE.Color(), alpha: 0, floor: false, add: true }));
  private bi = 0;
  private ci = 0;
  private n = 0;
  private rnd() {
    const v = Math.sin(++this.n * 127.1) * 43758.5453;
    return v - Math.floor(v);
  }

  private card(tex: keyof typeof T, x: number, y: number, s0: number, s1: number, life: number, color: string, o: Partial<Omit<Card, "color">> = {}) {
    const c = this.cards[(this.ci = (this.ci + 1) % CARDS)];
    Object.assign(c, { tex, x, y, z: FRONT, vx: 0, vy: 0, s0, s1, ratio: 1, rot: 0, spin: 0, t: 0, life, alpha: 1, floor: false, add: true }, o);
    c.color.set(color);
  }
  private spray(x: number, y: number, n: number, color: string, speed: number, o: { life?: number; size?: number; g?: number; dir?: number; up?: number } = {}) {
    for (let i = 0; i < n; i++) {
      const b = this.bits[(this.bi = (this.bi + 1) % BITS)];
      const a = this.rnd() * Math.PI * 2, v = speed * (0.35 + this.rnd() * 0.85);
      b.x = x;
      b.y = y;
      b.z = FRONT - 0.1;
      b.vx = Math.cos(a) * v + (o.dir ?? 0) * speed * 0.7;
      b.vy = Math.sin(a) * v + (o.up ?? 0) * speed;
      b.vz = (this.rnd() - 0.3) * speed * 0.35;
      b.t = 0;
      b.life = (o.life ?? 0.36) * (0.6 + this.rnd() * 0.7);
      b.size = (o.size ?? 0.03) * (0.6 + this.rnd() * 0.8);
      b.g = o.g ?? 6;
      b.c.set(color);
    }
  }
  private dust(x: number, n: number, size: number, dir = 0, color = "#d6cfc4") {
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? 1 : -1;
      this.card("dust", x + s * this.rnd() * 0.2, 0.1 + this.rnd() * 0.1, size * 0.5, size * (1.2 + this.rnd() * 0.5), 0.42 + this.rnd() * 0.22, color, { vx: dir ? dir * (0.6 + this.rnd()) : s * (0.6 + this.rnd()), vy: 0.35, add: false, alpha: 0.42, z: 0.2, rot: this.rnd() * 6 });
    }
  }

  /** 사건 하나 */
  spawn(e: Ev, chars: readonly [number, number]) {
    const x = e.x / 1000, y = e.y / 1000;
    const side = e.s === 1 ? 1 : 0;
    switch (e.k) {
      case "hit": {
        const kind = IMPACTS[Math.floor(e.b / 10)] ?? "fist";
        const [hot, color] = IMPACT_COLOR[kind];
        const big = Math.min(1.5, 0.55 + e.a / 110);
        const counter = e.b % 10 === 1;
        const dir = 0;
        if (kind === "blade") this.card("slash", x, y, big * 1.5, big * 2.7, 0.2, hot, { ratio: 0.19, rot: -0.7 + this.rnd() * 1.4 });
        this.card("star", x, y, big * 0.7, big * 1.25, 0.15, hot, { rot: this.rnd() * 6 });
        this.card("star", x, y, big * 0.5, big * 1.6, 0.23, color, { rot: this.rnd() * 6, spin: 2, alpha: 0.75 });
        this.card("ring", x, y, big * 0.3, big * 1.7, 0.26, counter ? "#fb7185" : color, { alpha: 0.9 });
        if (counter) this.card("ring", x, y, big * 0.2, big * 2.5, 0.36, "#ef4444", { alpha: 0.9 });
        this.spray(x, y, Math.round(8 + e.a / 9), color, 3.4 + e.a / 45, { dir });
        this.spray(x, y, 5, "#ffffff", 4.6 + e.a / 50, { life: 0.24 });
        break;
      }
      case "guard":
        this.card("shield", x, y, 0.55, 0.95, 0.2, "#60a5fa", { alpha: 0.75, rot: this.rnd() });
        this.spray(x, y, 5, "#bfdbfe", 2.6, { life: 0.22, size: 0.022 });
        break;
      case "just":
        this.card("shield", x, y, 0.5, 1.5, 0.3, "#a7f3d0", { alpha: 1, spin: 2 });
        this.card("ring", x, y, 0.3, 2.3, 0.34, "#34d399");
        this.card("star", x, y, 0.9, 1.4, 0.16, "#ffffff", { rot: 0.4 });
        this.spray(x, y, 14, "#6ee7b7", 4);
        break;
      case "armor":
        this.card("shield", x, y, 0.9, 1.5, 0.28, "#fb923c", { alpha: 0.9 });
        this.spray(x, y, 9, "#fdba74", 3.4);
        break;
      case "parry":
        this.card("ring", x, y, 2.6, 0.4, 0.34, "#34d399");
        this.card("star", x, y, 1, 2, 0.3, "#d1fae5", { spin: 3 });
        break;
      case "grab":
        this.card("star", x, y, 0.5, 1, 0.16, "#fef3c7");
        break;
      case "tech":
        this.card("star", x, y, 1, 1.7, 0.2, "#ffffff");
        this.card("ring", x, y, 0.4, 2, 0.32, "#fde68a");
        this.spray(x, y, 12, "#fef9c3", 4);
        break;
      case "slam":
      case "ground": {
        const heavy = e.k === "slam";
        this.card("ring", x, 0.03, 0.4, heavy ? 3.2 : 2, 0.36, heavy ? "#fde68a" : "#e5e7eb", { floor: true, alpha: 0.8 });
        this.dust(x, heavy ? 7 : 5, heavy ? 1.1 : 0.8);
        if (heavy) {
          this.card("star", x, 0.35, 1.1, 2, 0.2, "#fff7d6");
          this.spray(x, 0.15, 18, "#fbbf24", 4.4, { up: 0.6 });
        }
        break;
      }
      case "wall":
        this.card("ring", x, y, 0.5, 2.6, 0.34, "#e5e7eb");
        this.spray(x, y, 14, "#e5e7eb", 3.6, { g: 9 });
        this.dust(x, 4, 0.9);
        break;
      case "trip":
        this.dust(x, 4, 0.7);
        break;
      case "jump":
      case "land":
        this.dust(x, 3, 0.5);
        break;
      case "roll":
      case "dash":
        this.dust(x, 3, 0.55, 0);
        break;
      case "burst":
        this.card("ring", x, y, 0.5, 4.6, 0.5, "#fde047");
        this.card("ring", x, y, 0.3, 3.2, 0.4, "#ffffff");
        this.card("glow", x, y, 2.4, 4.4, 0.4, "#facc15", { alpha: 0.9 });
        this.spray(x, y, 26, "#fef08a", 5.4, { life: 0.5 });
        break;
      case "super": {
        const col = fighterAt(chars[side]).color;
        this.card("glow", x, 1, 1.2, 5, 0.75, col, { alpha: 0.95, z: -0.4 });
        this.card("star", x, 1.1, 1.2, 3.4, 0.7, "#ffffff", { spin: 1.4, z: -0.35, alpha: 0.85 });
        this.card("ring", x, 0.03, 0.4, 5, 0.7, col, { floor: true });
        this.spray(x, 0.4, 22, col, 3.6, { life: 0.7, g: -3, up: 0.5 });
        break;
      }
      case "shot":
        if (SHOT_KINDS[e.a] !== "bolt") this.card("star", x, y, 0.6, 1.2, 0.2, "#ffffff");
        break;
      case "seal":
        this.card("ring", x, 0.03, 0.2, 1.6, 0.4, "#c084fc", { floor: true });
        break;
      case "bolt":
        this.card("bolt", x, 2.2, 1.15, 1.35, 0.26, "#e9d5ff", { ratio: 4 });
        this.card("bolt", x, 2.2, 0.8, 0.9, 0.18, "#ffffff", { ratio: 5.6 });
        this.card("glow", x, 0.4, 1.4, 3.4, 0.3, "#c4b5fd");
        this.card("ring", x, 0.03, 0.4, 2.8, 0.36, "#a78bfa", { floor: true });
        this.spray(x, 0.2, 18, "#ddd6fe", 4.6, { up: 0.7 });
        break;
      case "clash":
        this.card("star", x, y, 1, 1.9, 0.22, "#ffffff");
        this.card("ring", x, y, 0.4, 2.2, 0.32, "#93c5fd");
        this.spray(x, y, 18, "#e0f2fe", 4.2);
        break;
      case "ko":
        this.card("glow", x, y, 1.6, 6.5, 0.8, "#ffffff", { alpha: 0.8, z: -0.3 });
        this.card("ring", x, y, 0.5, 6, 0.8, "#fecaca");
        this.card("star", x, y, 1.6, 3.6, 0.5, "#fff7ed", { spin: 0.8 });
        break;
      default:
        break;
    }
  }

  step(dt: number) {
    for (const b of this.bits) {
      if (b.t >= 1) continue;
      b.t = Math.min(1, b.t + dt / b.life);
      const k = Math.exp(-dt * 3.2);
      b.vx *= k;
      b.vy = b.vy * k - b.g * dt;
      b.x += b.vx * dt;
      b.y = Math.max(0.02, b.y + b.vy * dt);
      b.z += b.vz * dt;
    }
    for (const c of this.cards) {
      if (c.t >= 1) continue;
      c.t = Math.min(1, c.t + dt / c.life);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.spin * dt;
    }
  }
}

const Particles = memo(function Particles({ pool, view }: { pool: FxPool; view: View }) {
  const bits = useRef<THREE.InstancedMesh>(null);
  const cards = useRef<THREE.Group>(null);
  const tex = useMemo(textures, []);
  const mats = useMemo(() => Array.from({ length: CARDS }, () => new THREE.MeshBasicMaterial({ map: tex.star, transparent: true, depthWrite: false, depthTest: true, toneMapped: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })), [tex]);
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  useEffect(() => {
    if (bits.current) for (let i = 0; i < BITS; i++) bits.current.setColorAt(i, c4.set("#fff"));
  }, []);
  useFrame((_, dtRaw) => {
    const v = view.current;
    // 타격 정지 중에도 불꽃은 천천히 퍼진다
    pool.step(Math.min(0.05, dtRaw) * (v.slow ? 0.45 : v.sim.frz > 0 ? 0.7 : 1));
    const B = bits.current;
    if (B) {
      pool.bits.forEach((b, i) => {
        if (b.t >= 1) return B.setMatrixAt(i, ZERO);
        const sp = Math.hypot(b.vx, b.vy);
        const k = 1 - b.t;
        m4.compose(p4.set(b.x, b.y, b.z), q4.setFromEuler(e4.set(0, 0, Math.atan2(b.vy, b.vx))), s4.set(b.size * (1.4 + sp * 1.5) * k, b.size * k, b.size * k));
        B.setMatrixAt(i, m4);
        B.setColorAt(i, b.c);
      });
      B.instanceMatrix.needsUpdate = true;
      if (B.instanceColor) B.instanceColor.needsUpdate = true;
    }
    cards.current?.children.forEach((o, i) => {
      const c = pool.cards[i];
      const mesh = o as THREE.Mesh;
      mesh.visible = c.t < 1;
      if (!mesh.visible) return;
      const m = mats[i];
      const e = 1 - (1 - c.t) * (1 - c.t);
      const s = c.s0 + (c.s1 - c.s0) * e;
      mesh.position.set(c.x, c.y, c.z);
      mesh.rotation.set(c.floor ? -Math.PI / 2 : 0, 0, c.rot);
      mesh.scale.set(s, s * c.ratio, 1);
      m.map = tex[c.tex];
      m.color.copy(c.color);
      m.opacity = c.alpha * (c.t < 0.15 ? 1 : 1 - (c.t - 0.15) / 0.85);
      m.blending = c.add ? THREE.AdditiveBlending : THREE.NormalBlending;
    });
  });
  return (
    <>
      <instancedMesh ref={bits} args={[undefined, undefined, BITS]} frustumCulled={false} renderOrder={6}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} blending={THREE.AdditiveBlending} transparent depthWrite={false} fog={false} />
      </instancedMesh>
      <group ref={cards}>
        {mats.map((m, i) => (
          <mesh key={i} material={m} renderOrder={5} visible={false} frustumCulled={false}>
            <planeGeometry args={[1, 1]} />
          </mesh>
        ))}
      </group>
    </>
  );
});

/* ── 날아가는 것 ────────────────────────────────────────────────────── */

const SHOT_LOOK: Record<ShotKind, { tex: keyof typeof T | "paper"; w: number; h: number; y: number; color: string; glow: string; glowSize: number; add: boolean }> = {
  wind: { tex: "wind", w: 0.75, h: 0.95, y: 1, color: "#bae6fd", glow: "#38bdf8", glowSize: 1.3, add: true },
  charm: { tex: "paper", w: 0.2, h: 0.43, y: 1.12, color: "#ffffff", glow: "#fbbf24", glowSize: 1.1, add: false },
  bolt: { tex: "seal", w: 0.95, h: 0.95, y: 0.03, color: "#c4b5fd", glow: "#8b5cf6", glowSize: 0, add: true },
  seal: { tex: "seal", w: 1.05, h: 1.05, y: 0.03, color: "#d8b4fe", glow: "#a855f7", glowSize: 0, add: true },
  tiger: { tex: "tiger", w: 3.5, h: 1.75, y: 0.92, color: "#ffffff", glow: "#38bdf8", glowSize: 3.8, add: false },
  moon: { tex: "moon", w: 0.72, h: 1.05, y: 1.04, color: "#e0e7ff", glow: "#a5b4fc", glowSize: 1.4, add: true },
};
const SLOTS_N = 8;
const GHOSTS = 2;

const ShotLayer = memo(function ShotLayer({ view }: { view: View }) {
  const root = useRef<THREE.Group>(null);
  const tex = useMemo(() => ({ ...textures(), paper: talismanTexture() as THREE.Texture }), []);
  const make = (add: boolean) => new THREE.MeshBasicMaterial({ map: tex.wind, transparent: true, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending });
  const mats = useMemo(() => Array.from({ length: SLOTS_N * (2 + GHOSTS) }, () => make(true)), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  useFrame(({ clock }) => {
    const v = view.current;
    const t = clock.elapsedTime;
    root.current?.children.forEach((g, i) => {
      const p = v.sim.shots[i];
      g.visible = !!p;
      if (!p) return;
      const kind = SHOT_KINDS[p.k];
      const L = SHOT_LOOK[kind];
      const info = SHOTS[kind];
      const dir = p.vx < 0 ? -1 : 1;
      const x = (p.x - p.vx * (1 - v.k)) / 1000;
      const floor = kind === "seal" || kind === "bolt";
      const [glow, main, ...ghosts] = g.children as THREE.Mesh[];
      const set = (mesh: THREE.Mesh, mi: number, px: number, a: number, k = 1) => {
        const m = mats[i * (2 + GHOSTS) + mi];
        m.map = tex[L.tex];
        m.color.set(L.color);
        m.opacity = a;
        m.blending = L.add ? THREE.AdditiveBlending : THREE.NormalBlending;
        mesh.visible = a > 0.01;
        mesh.position.set(px, L.y, floor ? 0 : FRONT * 0.5);
        const pulse = kind === "wind" || kind === "moon" ? 1 + Math.sin(t * 26) * 0.05 : 1;
        mesh.scale.set(L.w * dir * k * pulse, L.h * k * pulse, 1);
        mesh.rotation.set(floor ? -Math.PI / 2 : 0, kind === "charm" ? t * 11 : 0, floor ? t * (kind === "bolt" ? 5 : 1.1) : kind === "tiger" ? Math.sin(t * 13) * 0.05 * dir : 0);
      };
      const ending = Math.min(1, (info.life - p.t) / 10);
      const starting = Math.min(1, (p.t + 1) / 6);
      let a = ending * starting;
      if (kind === "bolt") a = p.t < info.arm ? 0.5 + 0.5 * (p.t / info.arm) : 0;
      if (kind === "seal") a = (p.t < info.arm ? p.t / info.arm : 0.75 + Math.sin(t * 5) * 0.2) * ending;
      const y = kind === "tiger" ? L.y + Math.abs(Math.sin(t * 9)) * 0.14 : L.y;
      set(main, 1, x, a, kind === "bolt" ? 1.3 - 0.35 * Math.min(1, p.t / info.arm) : 1);
      if (!floor) main.position.y = y;
      ghosts.forEach((h, j) => {
        set(h, 2 + j, x - dir * (j + 1) * (kind === "tiger" ? 0.42 : 0.16), floor ? 0 : a * (0.34 - j * 0.13), 1 - j * 0.07);
        if (!floor) h.position.y = y;
        h.position.z -= 0.02 * (j + 1);
      });
      const gm = mats[i * (2 + GHOSTS)];
      gm.map = tex.glow;
      gm.color.set(L.glow);
      gm.opacity = 0.62 * a;
      gm.blending = THREE.AdditiveBlending;
      glow.visible = L.glowSize > 0;
      glow.position.set(x, y, FRONT * 0.5 - 0.06);
      glow.scale.setScalar(Math.max(0.01, L.glowSize) * (1 + Math.sin(t * 17) * 0.05));
    });
  });
  return (
    <group ref={root}>
      {Array.from({ length: SLOTS_N }, (_, i) => (
        <group key={i} visible={false}>
          {Array.from({ length: 2 + GHOSTS }, (_, j) => (
            <mesh key={j} material={mats[i * (2 + GHOSTS) + j]} renderOrder={4} frustumCulled={false}>
              <planeGeometry args={[1, 1]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
});

/* ── 기력 오라 · 초필살의 어둠 ──────────────────────────────────────── */

const Auras = memo(function Auras({ view }: { view: View }) {
  const ref = useRef<THREE.Group>(null);
  const dark = useRef<THREE.Mesh>(null);
  const map = useMemo(() => T.aura(), []);
  useFrame(({ clock, camera }) => {
    const v = view.current;
    const t = clock.elapsedTime;
    ref.current?.children.forEach((o, i) => {
      const b = v.sim.f[i as 0 | 1], f = v.f[i as 0 | 1];
      const mesh = o as THREE.Mesh;
      const full = b.gauge >= GAUGE_MAX && b.hp > 0 && b.st !== ST.down;
      const cast = v.cineBy === i ? v.cine : 0;
      const a = Math.max(full ? 0.34 + Math.sin(t * 6) * 0.08 : 0, cast * 0.95);
      mesh.visible = a > 0.02;
      if (!mesh.visible) return;
      const m = mesh.material as THREE.MeshBasicMaterial;
      m.opacity = a;
      m.color.set(fighterAt(b.ch).color);
      const s = 1 + cast * 0.6 + Math.sin(t * 9 + i) * 0.03;
      mesh.position.set(f.x, f.y + 1.08 * s, -0.32);
      mesh.scale.set(1.7 * s * (Math.sin(t * 7) > 0 ? 1 : -1), 2.3 * s, 1);
    });
    if (dark.current) {
      dark.current.visible = v.cine > 0.02;
      dark.current.position.set(camera.position.x, camera.position.y, -1.6);
      (dark.current.material as THREE.MeshBasicMaterial).opacity = v.cine * 0.72;
    }
  });
  return (
    <>
      <mesh ref={dark} visible={false} renderOrder={1}>
        <planeGeometry args={[60, 40]} />
        <meshBasicMaterial color="#05030f" transparent opacity={0} depthWrite={false} fog={false} />
      </mesh>
      <group ref={ref}>
        {[0, 1].map((i) => (
          <mesh key={i} renderOrder={2} visible={false}>
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial map={map} transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} fog={false} />
          </mesh>
        ))}
      </group>
    </>
  );
});

export default memo(function Fx({ view, pool }: { view: View; pool: FxPool }) {
  return (
    <>
      <Auras view={view} />
      <ShotLayer view={view} />
      <Particles pool={pool} view={view} />
    </>
  );
});
