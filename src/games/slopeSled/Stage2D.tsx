"use client";

import { useEffect, useRef } from "react";
import { ballS } from "./body";
import { BALL_R, BANK, SEAT_SYMBOLS } from "./data";
import { frameView, seatColor, type SceneShared, type Shared } from "./stage";

/** 2D 무대: 위에서 내려다본 비탈길(위가 산 아래). 3D가 안 되는 기기와 한눈에 보고 싶은 사람을 위해 */

function draw(g: CanvasRenderingContext2D, W: number, H: number, sh: SceneShared, now: number) {
  const s = sh.buf.latest();
  const v = frameView(sh, now);
  g.fillStyle = "#cfe3f7";
  g.fillRect(0, 0, W, H);
  if (!s || !v) return;
  const f = v.focus;
  const k = Math.min(W / 24, H / 40);
  const base = H * 0.74;
  const X = (x: number) => W / 2 + x * k;
  const Y = (q: number) => base - (q - f.s) * k;
  const s0 = f.s - (H - base) / k - 2;
  const s1 = f.s + base / k + 2;
  const edge = (d: number, side: number) => {
    for (let q = s0; q <= s1; q += 2) g.lineTo(X(side * (v.course.half(Math.max(0, q)) + d)), Y(q));
  };
  const band = (d: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    edge(d, -1);
    for (let q = s1; q >= s0; q -= 2) g.lineTo(X(v.course.half(Math.max(0, q)) + d), Y(q));
    g.closePath();
    g.fill();
  };
  band(BANK, "#e8f3fd");
  band(0, "#f8fcff");
  g.strokeStyle = "rgba(120,160,205,0.25)";
  g.lineWidth = 2;
  for (let q = Math.ceil(s0 / 5) * 5; q < s1; q += 5) {
    const h = v.course.half(Math.max(0, q));
    g.beginPath();
    g.moveTo(X(-h), Y(q));
    g.lineTo(X(h), Y(q));
    g.stroke();
  }
  const emoji = (e: string, x: number, q: number, size: number) => {
    g.font = `${Math.round(size * k)}px sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(e, X(x), Y(q));
  };
  for (const c of v.course.between(Math.max(0, s0), s1)) {
    for (const i of c.ices) {
      g.fillStyle = "rgba(56,189,248,0.35)";
      const h = v.course.half(i.s + 10);
      g.fillRect(X(-h), Y(i.s + i.len), h * 2 * k, i.len * k);
    }
    for (const q of c.gaps) {
      g.fillStyle = "#12407c";
      g.fillRect(X(-12), Y(q.s + q.len), 24 * k, q.len * k);
    }
    for (const r of c.ramps) {
      g.fillStyle = "#fb923c";
      g.fillRect(X(r.x - r.half), Y(r.s + r.len), r.half * 2 * k, r.len * k);
      g.fillStyle = "#7c2d12";
      if (r.half < 4) emoji("⬆", r.x, r.s + r.len / 2, 2.2);
    }
    for (const q of c.snacks) if (!sh.gone.has(q.id)) emoji("🐟", q.x, q.s, 1.2);
    for (const o of c.things) if (!(o.k === "snowman" && sh.gone.has(o.id))) emoji(o.k === "tree" ? "🌲" : o.k === "rock" ? "🪨" : "⛄", o.x, o.s, o.k === "tree" ? 2.1 : 1.8);
  }
  if (v.finish !== null) {
    g.fillStyle = "#dc2626";
    g.fillRect(X(-10), Y(v.finish + 1), 20 * k, k);
    emoji("🏠", 0, v.finish + 6, 6);
  }
  if (sh.aim !== null) {
    g.fillStyle = "rgba(168,85,247,0.35)";
    g.fillRect(X(sh.aim - 1.1), 0, 2.2 * k, H);
  }
  for (const b of s.balls) {
    const q = ballS(b, v.t);
    g.fillStyle = "rgba(239,68,68,0.28)";
    g.fillRect(X(b.x - 1.3), Y(q + 75), 2.6 * k, 75 * k);
    g.fillStyle = "#fff";
    g.strokeStyle = "#64748b";
    g.beginPath();
    g.arc(X(b.x), Y(q), BALL_R * k, 0, 7);
    g.fill();
    g.stroke();
  }
  for (const q of [...v.sleds].sort((a, b) => Number(a.seat === sh.mySeat) - Number(b.seat === sh.mySeat))) {
    if (!q.alive) continue;
    const up = Math.max(0, q.y);
    const r = (0.8 + up * 0.12) * k;
    if (up > 0.2) {
      g.fillStyle = "rgba(15,40,80,0.25)";
      g.beginPath();
      g.ellipse(X(q.x), Y(q.s), r * 0.8, r * 0.6, 0, 0, 7);
      g.fill();
    }
    g.save();
    g.translate(X(q.x), Y(q.s) - up * k * 0.5);
    g.globalAlpha = q.fallen ? 0.35 : 1;
    g.rotate(Math.atan2(q.vx, Math.max(8, q.v)) + (q.tumble >= 0 ? q.tumble * 6.28 : 0) + (q.spin >= 0 ? q.spin * 6.28 : 0));
    g.fillStyle = seatColor(q.seat);
    g.strokeStyle = q.seat === sh.mySeat ? "#0f172a" : "#ffffff";
    g.lineWidth = q.seat === sh.mySeat ? 3 : 2;
    g.beginPath();
    g.roundRect(-r * 0.7, -r * 1.1, r * 1.4, r * 2.2, r * 0.5);
    g.fill();
    g.stroke();
    g.fillStyle = "#fff";
    g.font = `bold ${Math.round(r * 1.1)}px sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(SEAT_SYMBOLS[q.seat % SEAT_SYMBOLS.length], 0, 0);
    g.restore();
  }
  // 눈사태
  const y = Y(v.ava);
  if (y < H + 40) {
    g.fillStyle = "#ffffff";
    g.strokeStyle = "#94a3b8";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, H + 60);
    g.lineTo(0, y);
    for (let i = 0; i <= 14; i++) g.arc((i / 14) * W, y + Math.sin(now * 0.005 + i * 1.7) * 7, W / 22, Math.PI, 0);
    g.lineTo(W, H + 60);
    g.closePath();
    g.fill();
    g.stroke();
  }
}

export default function Stage2D({ shared }: { shared: Shared }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(g, w, h, shared.current, performance.now());
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [shared]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-label="위에서 본 비탈길" />;
}
