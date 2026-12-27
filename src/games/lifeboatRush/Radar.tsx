"use client";

import { useEffect, useRef } from "react";
import { BOAT_LABELS, SEAT_COLORS } from "./data";
import { POD_R, deckFor } from "./deck";
import { inGame } from "./sim";
import type { SceneShared } from "./stage";

/**
 * 🧭 1인칭 방향 지도 — 갑판 전체를 **내가 보는 쪽이 위**가 되게 돌려서 그린다.
 * 흰 화살표 = 나, 부채꼴 = 지금 보이는 범위. 열린 보트는 노란 원 + 번호, 잠긴 보트는 초록, 구멍은 파랑, 닫힌 보트는 어두운 원.
 * 스냅샷 버퍼와 시선을 rAF에서 바로 읽는다 (React 다시 그리기 없음).
 */
export default function Radar({ shared, size }: { shared: { current: SceneShared }; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 30) return;
      last = now;
      const cv = ref.current;
      const sh = shared.current;
      const snap = sh.buf.latest();
      const g = cv?.getContext("2d");
      if (!cv || !g || !snap) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(size * dpr)) cv.width = cv.height = Math.round(size * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      const geo = deckFor(snap.seatCount);
      const c = size / 2;
      const k = (c - 2) / (geo.radius + POD_R * 2 + 0.2);
      const cos = Math.cos(sh.yaw);
      const sin = Math.sin(sh.yaw);
      const X = (x: number, z: number) => c + (z * cos - x * sin) * k;
      const Y = (x: number, z: number) => c - (x * cos + z * sin) * k;
      g.fillStyle = "rgba(2,6,23,0.72)";
      g.beginPath();
      g.arc(c, c, c - 1, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#7c5530";
      g.beginPath();
      g.arc(c, c, geo.radius * k, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#dc2626";
      g.beginPath();
      g.arc(c, c, geo.funnelR * k, 0, Math.PI * 2);
      g.fill();
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const b of geo.boats) {
        const st = snap.boats[b.i]?.state ?? "closed";
        const called = !!snap.call?.open.includes(b.i);
        const x = X(b.cx, b.cz);
        const y = Y(b.cx, b.cz);
        g.beginPath();
        g.arc(x, y, POD_R * k, 0, Math.PI * 2);
        g.fillStyle = st === "locked" || st === "saved" ? "#22c55e" : st === "leaky" ? "#38bdf8" : st === "sunk" ? "#475569" : called ? "#facc15" : "#1e293b";
        g.fill();
        if (!called) continue;
        g.fillStyle = "#0f172a";
        g.font = "bold 12px sans-serif";
        g.fillText(BOAT_LABELS[b.i], x, y + 0.5);
      }
      const at = performance.now();
      for (const p of snap.players) {
        if (p.seat === sh.mySeat || !inGame(snap, p)) continue;
        const b = sh.buf.body(p.seat, at);
        if (!b) continue;
        g.beginPath();
        g.arc(X(b.x, b.z), Y(b.x, b.z), 2.8, 0, Math.PI * 2);
        g.fillStyle = SEAT_COLORS[p.seat % SEAT_COLORS.length];
        g.fill();
        g.lineWidth = 1;
        g.strokeStyle = "#0f172a";
        g.stroke();
      }
      const me = sh.buf.ahead(sh.mySeat, at);
      if (!me) return;
      const mx = X(me.x, me.z);
      const my = Y(me.x, me.z);
      g.beginPath();
      g.moveTo(mx, my);
      g.arc(mx, my, 30, -Math.PI / 2 - 0.8, -Math.PI / 2 + 0.8);
      g.closePath();
      g.fillStyle = "rgba(255,255,255,0.2)";
      g.fill();
      g.beginPath();
      g.moveTo(mx, my - 7);
      g.lineTo(mx + 5, my + 5);
      g.lineTo(mx, my + 2);
      g.lineTo(mx - 5, my + 5);
      g.closePath();
      g.fillStyle = "#ffffff";
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = "#0f172a";
      g.stroke();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [shared, size]);
  return <canvas ref={ref} role="img" aria-label="방향 지도 — 위쪽이 내가 보는 쪽" style={{ width: size, height: size }} />;
}
