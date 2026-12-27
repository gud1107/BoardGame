"use client";

import { memo, useEffect, useRef } from "react";
import { PoseMixer, wantOf } from "./anim";
import { SHOTS, fighterAt, type StageId } from "./data";
import { getFightMotion, jointsOf, loadFightMotion, type Joints } from "./motion";
import { IMPACTS, SHOT_KINDS, type Ev } from "./sim";
import type { FightView, SceneProps } from "./view";

/**
 * 2D 화면 (WebGL이 없거나 2D를 고른 기기, 룰북 §10). 3D와 똑같은 모션캡처 동작을 표준 골격으로 계산해
 * 캔버스에 굵은 선으로 그린다. 판정·속도·소리는 3D와 같다.
 */

interface Dye {
  coat: string;
  alt: string;
  pants: string;
  skin: string;
  hair: string;
  shoe: string;
}
const DYE: readonly Dye[] = [
  { coat: "#f8fafc", alt: "#1e3a8a", pants: "#e2e8f0", skin: "#f6d9c4", hair: "#14100e", shoe: "#f0c9a8" },
  { coat: "#991b1b", alt: "#1d4ed8", pants: "#e7e0cf", skin: "#d9a57c", hair: "#1a120d", shoe: "#c98f66" },
  { coat: "#fbbf24", alt: "#0ea5e9", pants: "#27272a", skin: "#f2cfb5", hair: "#c2560c", shoe: "#f8fafc" },
  { coat: "#a78bfa", alt: "#fb7185", pants: "#6d4fc0", skin: "#fbe4d5", hair: "#2f2349", shoe: "#3b2a63" },
  { coat: "#10b981", alt: "#f97316", pants: "#f6f1e4", skin: "#f4d6c0", hair: "#15110f", shoe: "#1f2937" },
  { coat: "#3f3f52", alt: "#e2e8f0", pants: "#1f1f2b", skin: "#fbe4d5", hair: "#d9d6de", shoe: "#0b0b12" },
];

const SKY: Record<StageId, { sky: [string, string]; far: string; floor: [string, string]; line: string }> = {
  market: { sky: ["#1a1536", "#6b3a55"], far: "#2c2140", floor: ["#7a4b33", "#3f2a20"], line: "#ffb703" },
  roof: { sky: ["#0a0f26", "#4a2a6e"], far: "#171c3a", floor: ["#30365a", "#171a30"], line: "#22d3ee" },
  palace: { sky: ["#0b1634", "#2c4a86"], far: "#16264f", floor: ["#6b7a9b", "#39435c"], line: "#cbd5e1" },
  snow: { sky: ["#8ea3c4", "#dfe8f5"], far: "#a9bad3", floor: ["#f1f5fb", "#c5d2e4"], line: "#94a3b8" },
};

interface Spark {
  x: number;
  y: number;
  t: number;
  life: number;
  size: number;
  color: string;
  kind: "star" | "ring" | "bolt";
}
const SPARK = { fist: "#fbbf24", kick: "#38bdf8", blade: "#c7d2fe", magic: "#c084fc", body: "#fb923c" } as const;

/** 사건 → 불꽃 */
function sparksOf(e: Ev, colors: readonly [string, string]): Spark[] {
  const x = e.x / 1000, y = e.y / 1000;
  const mk = (kind: Spark["kind"], size: number, color: string, life = 0.24): Spark => ({ x, y, t: 0, life, size, color, kind });
  switch (e.k) {
    case "hit": {
      const s = 0.3 + e.a / 260;
      return [mk("star", s, SPARK[IMPACTS[Math.floor(e.b / 10)] ?? "fist"]), mk("ring", s * 1.4, e.b % 10 === 1 ? "#ef4444" : "#ffffff")];
    }
    case "guard":
      return [mk("ring", 0.3, "#60a5fa", 0.18)];
    case "just":
      return [mk("ring", 0.8, "#34d399", 0.32), mk("star", 0.45, "#d1fae5")];
    case "armor":
      return [mk("ring", 0.5, "#fb923c")];
    case "parry":
      return [mk("ring", 0.9, "#34d399", 0.34)];
    case "tech":
      return [mk("star", 0.6, "#fde68a"), mk("ring", 0.8, "#fde68a")];
    case "slam":
    case "ground":
    case "wall":
      return [mk("ring", e.k === "slam" ? 1.1 : 0.6, "#e5e7eb", 0.32)];
    case "burst":
      return [mk("ring", 2, "#fde047", 0.45)];
    case "super":
      return [mk("ring", 1.8, colors[e.s === 1 ? 1 : 0], 0.6), mk("star", 0.9, "#ffffff", 0.5)];
    case "bolt":
      return [mk("bolt", 1, "#ddd6fe", 0.26), mk("ring", 0.9, "#a78bfa", 0.3)];
    case "clash":
      return [mk("star", 0.7, "#ffffff"), mk("ring", 0.9, "#93c5fd")];
    case "ko":
      return [mk("ring", 2.4, "#fecaca", 0.7), mk("star", 1.2, "#fff7ed", 0.5)];
    default:
      return [];
  }
}

const LEG = 0.84;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 선수 한 명. `at` = 관절 이름 → 화면 좌표 */
function drawFighter(g: CanvasRenderingContext2D, ch: number, alt: boolean, near: "left" | "right", u: number, at: (n: string) => readonly [number, number]) {
  const d = DYE[ch % DYE.length];
  const coat = alt ? d.alt : d.coat;
  const far = near === "left" ? "right" : "left";
  const limb = (names: string[], w: number, color: string) => {
    g.beginPath();
    names.forEach((n, i) => {
      const [x, y] = at(n);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.lineWidth = w * u;
    g.strokeStyle = color;
    g.stroke();
  };
  const dot = (n: string, r: number, color: string) => {
    const [x, y] = at(n);
    g.beginPath();
    g.arc(x, y, r * u, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
  };
  const arm = (s: string) => {
    limb([`${s}UpperArm`, `${s}LowerArm`], 0.13, coat);
    limb([`${s}LowerArm`, `${s}Hand`], 0.1, ch === 2 || ch === 1 ? d.skin : coat);
    if (ch === 4) limb([`${s}Hand`, `${s}Fist`], 0.16, "#f8fafc");
    dot(`${s}Fist`, ch === 2 ? 0.115 : 0.065, ch === 2 ? "#dc2626" : ch === 4 ? "#f8fafc" : d.skin);
  };
  const leg = (s: string) => {
    limb([`${s}UpperLeg`, `${s}LowerLeg`], 0.17, d.pants);
    limb([`${s}LowerLeg`, `${s}Foot`], 0.12, ch === 2 ? d.skin : d.pants);
    limb([`${s}Foot`, `${s}Toe`], 0.1, d.shoe);
  };
  g.lineCap = "round";
  g.lineJoin = "round";
  g.globalAlpha = 0.82;
  leg(far);
  arm(far);
  g.globalAlpha = 1;
  leg(near);
  limb(["hips", "chest", "upperChest"], 0.32, coat);
  // 허리띠 (샅바)
  const [hx, hy] = at("spine");
  g.lineWidth = (ch === 1 ? 0.1 : 0.065) * u;
  g.strokeStyle = ["#14141a", "#2563eb", "#dc2626", "#5b3fa8", "#b91c1c", "#dc2626"][ch % 6];
  g.beginPath();
  g.moveTo(hx - 0.15 * u, hy);
  g.lineTo(hx + 0.15 * u, hy);
  g.stroke();
  // 머리
  const [nx, ny] = at("head"), [cx, cy] = at("crown");
  const mx = nx * 0.45 + cx * 0.55, my = ny * 0.45 + cy * 0.55;
  g.fillStyle = d.skin;
  g.beginPath();
  g.arc(mx, my, 0.145 * u, 0, Math.PI * 2);
  g.fill();
  const ang = Math.atan2(cy - ny, cx - nx);
  g.fillStyle = d.hair;
  g.beginPath();
  g.arc(mx, my, 0.155 * u, ang - 1.55, ang + 1.55);
  g.fill();
  if (ch === 0) limb(["crown", "crown"], 0.03, "#2563eb");
  if (ch === 4) {
    g.fillStyle = "#b45309";
    g.beginPath();
    g.arc(mx, my, 0.115 * u, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#fff7ed";
    for (const s of [-1, 1]) {
      g.beginPath();
      g.arc(mx + s * 0.045 * u, my - 0.01 * u, 0.022 * u, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (ch === 5) {
    g.strokeStyle = "#0b0b12";
    g.lineWidth = 0.04 * u;
    g.beginPath();
    g.moveTo(cx - 0.26 * u, cy + 0.05 * u);
    g.lineTo(cx + 0.26 * u, cy + 0.05 * u);
    g.stroke();
  }
  arm(near);
  if (ch === 5) {
    // 목검은 팔이 뻗는 쪽으로
    const [ax, ay] = at(`${near}LowerArm`), [bx, by] = at(`${near}Fist`);
    const l = Math.hypot(bx - ax, by - ay) || 1;
    g.strokeStyle = "#b07a42";
    g.lineWidth = 0.05 * u;
    g.beginPath();
    g.moveTo(bx, by);
    g.lineTo(bx + ((bx - ax) / l) * 0.78 * u, by + ((by - ay) / l) * 0.78 * u - 0.12 * u);
    g.stroke();
  }
}

function backdrop(g: CanvasRenderingContext2D, stage: StageId, w: number, h: number, floor: number, cam: number, u: number) {
  const s = SKY[stage];
  const sky = g.createLinearGradient(0, 0, 0, floor);
  sky.addColorStop(0, s.sky[0]);
  sky.addColorStop(1, s.sky[1]);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, floor);
  g.fillStyle = s.far;
  const off = -cam * u * 0.35;
  for (let i = -8; i < 9; i++) {
    const x = w / 2 + off + i * u * 1.15;
    const t = Math.abs(Math.sin(i * 12.9)) * 0.9 + 0.9;
    if (stage === "snow" || stage === "palace") {
      g.beginPath();
      g.moveTo(x - u * 0.9, floor);
      g.lineTo(x, floor - u * t * 0.95);
      g.lineTo(x + u * 0.9, floor);
      g.fill();
    } else g.fillRect(x - u * 0.5, floor - u * t * 1.5, u, u * t * 1.5);
  }
  const fl = g.createLinearGradient(0, floor, 0, h);
  fl.addColorStop(0, s.floor[0]);
  fl.addColorStop(1, s.floor[1]);
  g.fillStyle = fl;
  g.fillRect(0, floor, w, h - floor);
  g.strokeStyle = s.line;
  g.globalAlpha = 0.5;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, floor);
  g.lineTo(w, floor);
  g.stroke();
  g.globalAlpha = 1;
}

function drawShots(g: CanvasRenderingContext2D, v: FightView, X: (x: number) => number, Y: (y: number) => number, u: number) {
  for (const p of v.sim.shots) {
    const kind = SHOT_KINDS[p.k];
    const x = X((p.x - p.vx * (1 - v.k)) / 1000);
    const dir = Math.sign(p.vx) || 1;
    g.save();
    g.lineCap = "round";
    if (kind === "seal" || kind === "bolt") {
      const armed = p.t >= SHOTS[kind].arm;
      g.strokeStyle = kind === "seal" ? "#d8b4fe" : "#a78bfa";
      g.globalAlpha = kind === "bolt" ? 0.5 + 0.5 * Math.abs(Math.sin(p.t * 0.4)) : armed ? 1 : 0.45;
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(x, Y(0.02), 0.34 * u, 0.1 * u, 0, 0, Math.PI * 2);
      g.stroke();
    } else if (kind === "tiger") {
      g.font = `${Math.round(1.5 * u)}px serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.translate(x, Y(0.85));
      // 그림글자 호랑이는 왼쪽을 본다
      g.scale(-dir, 1);
      g.fillText("🐅", 0, 0);
    } else {
      const y = Y((SHOTS[kind].y0 + SHOTS[kind].y1) / 2000);
      g.strokeStyle = kind === "wind" ? "#7dd3fc" : kind === "charm" ? "#fbbf24" : "#c7d2fe";
      g.fillStyle = "#fde68a";
      g.lineWidth = 0.09 * u;
      if (kind === "charm") {
        g.fillRect(x - 0.09 * u, y - 0.2 * u, 0.18 * u, 0.4 * u);
        g.lineWidth = 2;
        g.strokeRect(x - 0.09 * u, y - 0.2 * u, 0.18 * u, 0.4 * u);
      } else {
        g.beginPath();
        g.arc(x - dir * 0.2 * u, y, 0.42 * u, dir > 0 ? -1 : Math.PI - 1, dir > 0 ? 1 : Math.PI + 1);
        g.stroke();
      }
    }
    g.restore();
  }
}

export default memo(function Stage2D({ view, tick, fx: fxRef, stage, chars, calm = false, tags, onReady }: SceneProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [c0, c1] = chars;
  useEffect(() => {
    let raf = 0, last = performance.now(), dead = false;
    let sparks: Spark[] = [];
    const colors = [fighterAt(c0).color, fighterAt(c1).color] as const;
    fxRef.current = (e) => {
      sparks = [...sparks.slice(-24), ...sparksOf(e, colors)];
    };
    let mixers: [PoseMixer, PoseMixer] | null = null;
    const joints: [Joints, Joints] = [{}, {}];
    let cx = 0, half = 2.6, rise = 0;
    void loadFightMotion().then((m) => {
      if (dead || !m) return;
      mixers = [new PoseMixer(m), new PoseMixer(m)];
      onReady?.(0, c0, true);
      onReady?.(1, c1, true);
    });
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const ms = Math.min(250, now - last);
      last = now;
      tick.current(ms);
      const c = ref.current, v = view.current, m = getFightMotion();
      if (!c || !v) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const g = c.getContext("2d")!;
      const e = 1 - Math.exp((-ms / 1000) * 7);
      const [A, B] = v.f;
      half += (Math.max(clamp(Math.abs(A.x - B.x) + 2.35, 4.4, 8) / 2, (2.9 * w) / Math.max(1, h) / 2) - half) * e;
      const edge = Math.max(0, 6.2 - half);
      // 결과 카드가 떠 있으면 이긴 선수를 비켜 보여 준다 (넓은 화면은 왼쪽, 세로 화면은 위쪽)
      const star = v.aside && v.sim.last >= 0 ? v.f[v.sim.last] : null;
      const wide = w > h * 1.25;
      cx += ((star ? star.x + (wide ? half * 0.46 : 0) : clamp((A.x + B.x) / 2, -edge, edge)) - cx) * e;
      rise += ((star && !wide ? 0.26 : 0) - rise) * e;
      const u = w / (half * 2);
      const amp = v.shake * v.shake * (calm ? 0.02 : 0.07) * u;
      const jx = Math.sin(now * 0.09) * amp, jy = Math.sin(now * 0.13 + 1) * amp;
      const floor = h * (0.84 - rise);
      const X = (x: number) => w / 2 + (x - cx) * u + jx;
      const Y = (y: number) => floor - y * u + jy;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      backdrop(g, stage, w, h, floor, cx, u);
      if (v.cine > 0.02) {
        g.fillStyle = `rgba(5,3,15,${0.6 * v.cine})`;
        g.fillRect(0, 0, w, h);
      }
      for (const i of [0, 1] as const) {
        g.fillStyle = "rgba(0,0,0,0.3)";
        g.beginPath();
        g.ellipse(X(v.f[i].x), Y(0) + 0.03 * u, 0.42 * u, 0.09 * u, 0, 0, Math.PI * 2);
        g.fill();
      }
      if (m && mixers)
        for (const i of [0, 1] as const) {
          const b = v.sim.f[i], f = v.f[i], mx = mixers[i];
          const pose = mx.update(wantOf(m, v.sim, i, f.t, v.now + i * 0.37), b.face < 0, v.dt, v.raw);
          const J = jointsOf(m, pose, joints[i]);
          const size = LEG * fighterAt(b.ch).size;
          const cos = Math.cos(mx.pitch), sin = Math.sin(mx.pitch);
          // 발이 바닥에 닿게: 가장 낮은 발을 바닥에 맞춘다 (공중 동작은 그대로)
          const lift = pose.ank > 5 ? 0 : -Math.min(J.leftToe.y, J.rightToe.y, J.leftFoot.y - 0.09, J.rightFoot.y - 0.09, 0.04);
          const at = (n: string): readonly [number, number] => {
            const j = J[n];
            const y0 = j.y + lift - 1.09, z0 = j.z;
            const y1 = y0 * cos - z0 * sin + 1.09, z1 = y0 * sin + z0 * cos;
            return [X(f.x + b.face * z1 * size + j.x * 0.12), Y(f.y + Math.max(0.03, y1) * size)];
          };
          drawFighter(g, b.ch, i === 1 && c0 === c1, b.face > 0 ? "right" : "left", u * size * 1.1, at);
          const el = tags?.current[i];
          if (el) el.style.transform = `translate(${X(f.x).toFixed(1)}px, ${Y(f.y + f.head + 0.1).toFixed(1)}px) translate(-50%, -100%)`;
        }
      drawShots(g, v, X, Y, u);
      sparks = sparks.filter((s) => (s.t += ms / 1000) < s.life);
      for (const s of sparks) {
        const k = s.t / s.life;
        g.globalAlpha = 1 - k;
        g.strokeStyle = g.fillStyle = s.color;
        g.lineWidth = Math.max(2, 0.06 * u * (1 - k));
        g.beginPath();
        if (s.kind === "ring") g.arc(X(s.x), Y(s.y), s.size * u * (0.3 + 0.7 * k), 0, Math.PI * 2);
        else if (s.kind === "star")
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + s.x;
            const r0 = s.size * u * 0.25 * (1 + k), r1 = s.size * u * (0.6 + 0.6 * k);
            g.moveTo(X(s.x) + Math.cos(a) * r0, Y(s.y) + Math.sin(a) * r0);
            g.lineTo(X(s.x) + Math.cos(a) * r1, Y(s.y) + Math.sin(a) * r1);
          }
        else {
          g.moveTo(X(s.x), 0);
          for (let i = 1; i <= 7; i++) g.lineTo(X(s.x) + Math.sin(i * 7.3 + s.x) * 0.18 * u, (Y(0) * i) / 7);
        }
        g.stroke();
        g.globalAlpha = 1;
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      fxRef.current = null;
      onReady?.(0, c0, false);
      onReady?.(1, c1, false);
    };
  }, [view, tick, fxRef, stage, c0, c1, calm, tags, onReady]);
  return <canvas ref={ref} className="h-full w-full" aria-hidden />;
});
