"use client";

import { useEffect, useRef } from "react";
import { BOARD_HALF, BOARD_SPANS, SEAT_SYMBOLS } from "./data";
import { centroid } from "./geom";
import { frameView, mukView, seatColor, type SceneShared, type Shared } from "./stage";

/** 2D 무대: 위에서 내려다본 도마. 3D가 안 되는 기기와 "선이 똑바로 보이는 게 좋은" 사람을 위해 */

const Z_FAR = -5.4;
const Z_NEAR = 1.7;

function draw(g: CanvasRenderingContext2D, W: number, H: number, sh: SceneShared, now: number) {
  const s = sh.buf.latest();
  g.fillStyle = "#2a1c14";
  g.fillRect(0, 0, W, H);
  if (!s) return;
  const k = Math.min(W / (BOARD_HALF * 2 + 0.7), H / (Z_NEAR - Z_FAR));
  const ox = W / 2;
  const oz = H - (Z_NEAR + 0.1) * k;
  const X = (x: number) => ox + x * k;
  const Z = (z: number) => oz + z * k;
  sh.pick = (px, py) => ({ x: (px - ox) / k, z: (py - oz) / k });
  const v = frameView(sh, now);
  // 도마 (흐르는 나뭇결)
  g.fillStyle = "#d9a566";
  g.fillRect(X(-BOARD_HALF - 0.12), 0, (BOARD_HALF * 2 + 0.24) * k, H);
  g.strokeStyle = "rgba(120,70,30,0.35)";
  g.lineWidth = 2;
  const flow = ((Math.max(0, v.runT) / 1000) * 1.6) % 1.5;
  for (let z = Z_FAR - 1.5 + flow; z < Z_NEAR; z += 1.5) {
    g.beginPath();
    g.moveTo(X(-BOARD_HALF), Z(z));
    g.lineTo(X(BOARD_HALF), Z(z));
    g.stroke();
  }
  g.fillStyle = "rgba(60,30,10,0.55)";
  g.font = `${Math.round(k * 0.34)}px sans-serif`;
  g.textAlign = "center";
  if (s.options.mode !== "chef" && s.options.mode !== "endless") g.fillText(`👵 ${Math.max(0, Math.ceil((1 - v.progress) * BOARD_SPANS))}뼘`, X(0), Math.max(20, Z(Z_FAR) + k * 0.5));

  const strip = (x: number, z: number, a: number, half: number, w: number) => {
    const dx = Math.sin(a);
    const dz = -Math.cos(a);
    g.lineWidth = w * k;
    g.beginPath();
    g.moveTo(X(x - dx * half), Z(z - dz * half));
    g.lineTo(X(x + dx * half), Z(z + dz * half));
    g.stroke();
  };
  g.lineCap = "butt";
  for (const c of v.cuts) {
    const mine = c.c.by !== undefined && c.c.by >= 0;
    g.globalAlpha = 1 - c.fade;
    if (c.since >= 0) {
      g.strokeStyle = "#f8fafc";
      strip(c.c.x, c.c.z, c.c.a, c.c.half, 0.2);
      g.strokeStyle = "#475569";
      strip(c.c.x, c.c.z, c.c.a, c.c.half, 0.05);
    } else if (c.misty) {
      g.strokeStyle = "rgba(255,255,255,0.42)";
      strip(c.c.x, c.c.z, c.c.a, c.c.half, 1);
    } else {
      g.strokeStyle = mine ? `rgba(147,51,234,${0.25 + c.k * 0.45})` : `rgba(220,38,38,${0.22 + c.k * 0.5})`;
      strip(c.c.x, c.c.z, c.c.a, c.c.half, 0.06 + c.k * 0.3);
      g.strokeStyle = "#7f1d1d";
      if (c.fade > 0) g.setLineDash([8, 8]);
      strip(c.c.x, c.c.z, c.c.a, c.c.half, 0.045);
      g.setLineDash([]);
    }
    g.globalAlpha = 1;
  }
  for (const { a, k: far } of v.acorns) {
    g.font = `${Math.round(k * 0.5)}px sans-serif`;
    g.fillText("🌰", X(a.x), Z(-far * 5.2) + k * 0.17);
  }
  for (let i = 0; i < s.players.length; i++) {
    const seat = (sh.mySeat + 1 + i) % s.players.length;
    const m = mukView(sh, seat, now);
    if (!m || !m.alive || m.poly.length < 6) continue;
    const me = seat === sh.mySeat;
    g.globalAlpha = me ? 1 : 0.38;
    g.beginPath();
    for (let j = 0; j < m.poly.length; j += 2) g.lineTo(X(m.x + m.poly[j]), Z(m.poly[j + 1]));
    g.closePath();
    g.fillStyle = "#7c4a2d";
    g.fill();
    g.lineWidth = me ? 4 : 2.5;
    g.strokeStyle = seatColor(seat);
    g.stroke();
    if (me) {
      const o = centroid(m.poly);
      const r = Math.max(2, Math.sqrt(m.pct / 100) * k * 0.075);
      g.fillStyle = "#fff7ed";
      for (const d of [-1, 1]) {
        g.beginPath();
        g.arc(X(m.x + o.x) + d * r * 2.4, Z(o.z), r * 1.5, 0, 7);
        g.fill();
      }
      g.fillStyle = "#1c1917";
      for (const d of [-1, 1]) {
        g.beginPath();
        g.arc(X(m.x + o.x) + d * r * 2.4 + Math.sign(m.v) * r * 0.5, Z(o.z) - r * 0.3, r * 0.75, 0, 7);
        g.fill();
      }
    } else {
      g.fillStyle = "#fff";
      g.font = `bold ${Math.round(k * 0.28)}px sans-serif`;
      g.fillText(SEAT_SYMBOLS[seat], X(m.x), Z(0) + k * 0.1);
    }
    g.globalAlpha = 1;
  }
  // 떨어져 나가는 조각
  for (const f of sh.fx) {
    const u = (now - f.at) / 700;
    if (f.ev.k !== "hit" || u > 1 || f.ev.piece.length < 6) continue;
    const p = f.ev.piece;
    g.globalAlpha = 1 - u;
    g.fillStyle = "#8d5836";
    g.beginPath();
    for (let j = 0; j < p.length; j += 2) g.lineTo(X(f.ev.x + p[j] + f.ev.side * u * 1.3), Z(p[j + 1] + u * u * 1.6));
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
  }
  if (sh.aim) {
    g.strokeStyle = "rgba(126,34,206,0.85)";
    g.setLineDash([10, 7]);
    for (const d of sh.aim.grid ? [-1.7, 0, 1.7] : [0]) strip(sh.aim.x + d, sh.aim.z, sh.aim.a, 4.6, 0.07);
    g.setLineDash([]);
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
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-label="위에서 본 도마" />;
}
