"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { BODY_R, CELL, DEEP, SEAT_COLORS, SEAT_SYMBOLS } from "./data";
import { gridOf, goneAt, tileAt, tileX, tileZ } from "./floor";
import { ballAt, isOut } from "./sim";
import { ICON_TEXT, floorLook, tickLocal, type SceneShared, type TileLook } from "./stage";

/** 2D 화면 (WebGL이 없거나 골랐을 때): 위에서 본 바닥 전체. 사라진 칸은 까맣게 뚫려 보인다 */
export default function Stage2D({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    let raf = 0;
    let look: TileLook[] = [];
    const draw = () => {
      raf = window.requestAnimationFrame(draw);
      const sh = shared.current;
      const now = performance.now();
      const W = el.clientWidth;
      const H = el.clientHeight;
      const turned = W / Math.max(1, H) < 0.9;
      shared.current.turned = turned;
      tickLocal(sh, now);
      const s = sh.buf.latest();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) {
        el.width = Math.round(W * dpr);
        el.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#0d0b1e";
      ctx.fillRect(0, 0, W, H);
      if (!s) return;
      const g = gridOf(s.seatCount);
      const freeH = H - sh.top - sh.bottom;
      const k = Math.min((W - 12) / ((turned ? g.hd : g.hw) * 2), (freeH - 8) / ((turned ? g.hw : g.hd) * 2));
      const cx = W / 2;
      const cy = sh.top + freeH / 2;
      const to = (x: number, z: number): [number, number] => (turned ? [cx + z * k, cy - x * k] : [cx + x * k, cy + z * k]);
      const c = CELL * k;
      look = floorLook(sh, now, look);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0; i < look.length; i++) {
        const o = look[i];
        const [px, py] = to(tileX(g, i), tileZ(g, i));
        if (o.gone) {
          ctx.fillStyle = "#05040d";
          ctx.fillRect(px - c / 2, py - c / 2, c, c);
          ctx.strokeStyle = "#4c1d6b";
          ctx.lineWidth = 1;
          ctx.strokeRect(px - c / 2 + 1.5, py - c / 2 + 1.5, c - 3, c - 3);
          continue;
        }
        const j = o.warn > 0 ? Math.sin(now * 0.05 + i) * o.warn * 1.6 : 0;
        ctx.fillStyle = o.color;
        ctx.globalAlpha = o.glow < 0.14 ? 0.55 : 1;
        ctx.fillRect(px - c / 2 + 1 + j, py - c / 2 + 1, c - 2, c - 2);
        ctx.globalAlpha = 1;
        if (o.icon >= 0) {
          ctx.fillStyle = "#0b1020";
          ctx.font = `900 ${c * 0.58}px system-ui, sans-serif`;
          ctx.fillText(ICON_TEXT[o.icon], px + j, py + c * 0.04);
        }
      }
      const t = sh.buf.simLive(now);
      for (const m of sh.buf.markList()) {
        if (m.k !== 0 || sh.local.isTaken(m.id) || look[m.i]?.gone) continue;
        const [px, py] = to(tileX(g, m.i), tileZ(g, m.i));
        ctx.fillStyle = "#8ff3ff";
        ctx.beginPath();
        ctx.moveTo(px, py - c * 0.3);
        ctx.lineTo(px + c * 0.22, py);
        ctx.lineTo(px, py + c * 0.3);
        ctx.lineTo(px - c * 0.22, py);
        ctx.fill();
      }
      for (const b of s.balls) {
        const q = ballAt(s, b, t);
        const [px, py] = to(q.x, q.z);
        ctx.beginPath();
        ctx.arc(px, py, c * 0.34, 0, Math.PI * 2);
        ctx.fillStyle = b.s >= 0 ? SEAT_COLORS[b.s] : "#ffffff";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = b.s === sh.mySeat ? "#ffffff" : "#0b1020";
        ctx.stroke();
      }
      const w = sh.local.world(s);
      for (const p of s.players) {
        const mine = p.seat === sh.mySeat && !p.away;
        const q = mine ? sh.local.body : sh.buf.body(p.seat, now);
        if (!q || q.y < -DEEP * 0.5 || (isOut(p, s.t) && !mine && q.y > 0)) continue;
        const [px, py] = to(q.x, q.z);
        const r = Math.max(5, BODY_R * 1.25 * k * (1 + Math.max(-0.8, Math.min(0.6, q.y * 0.14))));
        if (q.y > 0.05 && !goneAt(w, tileAt(g, q.x, q.z), t)) {
          ctx.fillStyle = "rgba(0,0,0,.4)";
          ctx.beginPath();
          ctx.arc(px, py, r * 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
        const y = py - Math.max(0, q.y) * k * 0.35;
        ctx.beginPath();
        ctx.arc(px, y, r, 0, Math.PI * 2);
        ctx.fillStyle = SEAT_COLORS[p.seat];
        ctx.fill();
        ctx.lineWidth = mine ? 3.5 : 2;
        ctx.strokeStyle = mine ? "#ffffff" : "#0b1020";
        ctx.stroke();
        ctx.fillStyle = "#0b1020";
        ctx.font = `900 ${r * 1.15}px system-ui, sans-serif`;
        ctx.fillText(SEAT_SYMBOLS[p.seat], px, y + r * 0.06);
      }
      for (const f of sh.bursts.splice(0)) {
        const [px, py] = to(f.x, f.z);
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(px, py, c * 0.9, 0, Math.PI * 2);
        ctx.stroke();
      }
    };
    draw();
    return () => window.cancelAnimationFrame(raf);
  }, [shared]);
  return <canvas ref={canvas} className="absolute inset-0 h-full w-full" />;
}
