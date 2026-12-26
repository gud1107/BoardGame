"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { AIM_MS, BALL_INFO, BODY_R, BOMB_MS, BOMB_R, SEAT_SYMBOLS } from "./data";
import { wallPoint } from "./physics";
import { ownerOf } from "./sim";
import { ballColor, pathToMe, seatColor, type SceneShared } from "./stage";

/**
 * 2D 위에서 보기 (WebGL이 없거나 2D를 고른 기기). 3D와 같은 버퍼를 읽어 캔버스에 그린다.
 * 색만으로 구분하지 않게 공에는 종류 그림(👁️💣💠⚡)을, 사람에는 자리 모양을 얹는다.
 */
export default function Stage2D({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      const sh = shared.current;
      const snap = sh.buf.latest();
      if (!c || !snap) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const g = c.getContext("2d")!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = "#141c31";
      g.fillRect(0, 0, w, h);
      const A = snap.arena;
      const sc = Math.min(w, h) / ((A.half + 1.3) * 2);
      const X = (x: number) => w / 2 + x * sc;
      const Y = (z: number) => h / 2 + z * sc;
      const circle = (x: number, z: number, r: number) => {
        g.beginPath();
        g.arc(X(x), Y(z), r * sc, 0, Math.PI * 2);
      };
      // 경기장
      g.fillStyle = "#27416b";
      g.strokeStyle = "#7dd3fc";
      g.lineWidth = 3;
      if (A.kind === "ring") circle(0, 0, A.half);
      else {
        g.beginPath();
        g.rect(X(-A.half), Y(-A.half), A.half * 2 * sc, A.half * 2 * sc);
      }
      g.fill();
      g.stroke();
      for (const p of A.pillars) {
        g.fillStyle = "#d6c3a1";
        circle(p.x, p.z, p.r);
        g.fill();
      }
      const now = performance.now();
      const t = sh.buf.hostNow(now);
      // 대포 조준선
      for (const a of snap.aims) {
        const sp = Math.hypot(a.vx, a.vz) || 1;
        const k = Math.max(0, Math.min(1, 1 - (a.fireAt - t) / AIM_MS));
        g.strokeStyle = BALL_INFO[a.kind].color;
        g.globalAlpha = 0.25 + k * 0.55;
        g.lineWidth = (0.3 + k * 0.7) * BALL_INFO[a.kind].r * 2 * sc;
        g.beginPath();
        g.moveTo(X(a.x), Y(a.z));
        g.lineTo(X(a.x + (a.vx / sp) * 9), Y(a.z + (a.vz / sp) * 9));
        g.stroke();
        g.globalAlpha = 1;
      }
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `${Math.max(13, sc * 0.6)}px sans-serif`;
      for (const o of snap.coins) g.fillText("🪙", X(o.x), Y(o.z));
      // 공
      const meP = snap.players[sh.mySeat];
      const me = meP?.alive && snap.phase === "fight" ? sh.buf.ahead(sh.mySeat, now) : null;
      for (const b of sh.buf.balls(now)) {
        const path = me ? pathToMe(b, t, A, me, sh.mySeat) : null;
        if (path) {
          g.fillStyle = "rgba(255,93,93,0.75)";
          for (let k = 0; k < path.length; k += 6) {
            circle(path[k], path[k + 1], b.r * 0.4);
            g.fill();
          }
        }
        if (b.kind === "bomb") {
          g.strokeStyle = "#ff4d4d";
          g.lineWidth = 2;
          circle(b.x, b.z, BOMB_R);
          g.stroke();
          g.fillStyle = "rgba(239,68,68,0.3)";
          circle(b.x, b.z, BOMB_R * Math.min(1, (t - b.born) / BOMB_MS));
          g.fill();
        }
        g.fillStyle = ballColor(b, t, ownerOf(b));
        circle(b.x, b.z, b.r);
        g.fill();
        g.strokeStyle = "#0b1020";
        g.lineWidth = 1.5;
        g.stroke();
        if (b.kind !== "basic" && b.kind !== "big") {
          g.font = `${Math.max(10, b.r * sc * 1.2)}px sans-serif`;
          g.fillText(BALL_INFO[b.kind].emoji, X(b.x), Y(b.z) + 1);
        }
      }
      // 사람
      for (const p of snap.players) {
        if (!p.alive) {
          if (snap.options.cannon && snap.phase === "fight" && !p.falling) {
            const q = wallPoint(p.aim, A, -0.6);
            g.fillStyle = seatColor(p.seat);
            g.globalAlpha = snap.t >= p.shotCdAt ? 1 : 0.5;
            circle(q.x, q.z, 0.4);
            g.fill();
            g.globalAlpha = 1;
          }
          continue;
        }
        const o = sh.buf.pose(p.seat, sh.mySeat, now);
        if (!o) continue;
        const r = (BODY_R + 0.08) * (1 + o.y * 0.45);
        g.globalAlpha = t < p.ghostUntil ? 0.5 : 1;
        g.fillStyle = "#ffffff";
        circle(o.x, o.z, r);
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = seatColor(p.seat);
        g.stroke();
        g.fillStyle = seatColor(p.seat);
        g.font = `bold ${Math.max(11, r * sc * 1.1)}px sans-serif`;
        g.fillText(SEAT_SYMBOLS[p.seat % SEAT_SYMBOLS.length], X(o.x), Y(o.z) + 1);
        g.globalAlpha = 1;
        if (p.seat === sh.mySeat) {
          g.strokeStyle = "#ffffff";
          g.lineWidth = 2;
          circle(o.x, o.z, r + 0.14);
          g.stroke();
        }
        if (t < p.shieldUntil) {
          g.strokeStyle = "#38bdf8";
          g.lineWidth = 3;
          circle(o.x, o.z, 0.8);
          g.stroke();
        }
      }
      sh.shake = Math.max(0, sh.shake - 0.04);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [shared]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />;
}
