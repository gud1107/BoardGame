"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { BODY_R, DANCE_IN, DANCE_OUT, HAT_INFO, SEAT_COLORS, SEAT_SYMBOLS } from "./data";
import { POD_R, deckFor } from "./deck";
import { inGame, lockFrac } from "./sim";
import { splashPath, type SceneShared } from "./stage";

/**
 * 2D 위에서 본 화면 — WebGL이 없거나 "2D 보기"를 고른 기기용 (룰북 §11).
 * 3D와 같은 스냅샷 버퍼를 읽어 캔버스에 그린다. 이름표·보트 번호는 보드의 DOM을 그대로 쓴다.
 * 색만으로 알리지 않는다: 자리 = 색 + 기호, 보트 상태 = 테두리 무늬(닫힘 X · 열림 점선 · 잠김 굵은 실선 + 자물쇠),
 * 🕳️ 구멍 난 보트 = 물방울 점, 🎩 모자 = ○/△ 글자.
 */
export default function Deck2D({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = ref.current;
      const sh = shared.current;
      const snap = sh.buf.latest();
      if (!cv || !snap) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      const g = cv.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = "#0b2a4a";
      g.fillRect(0, 0, w, h);
      const geo = deckFor(snap.seatCount);
      const ext = geo.radius + POD_R * 2 + 0.6;
      const scale = Math.min(w, h) / (ext * 2);
      const ox = w / 2;
      const oy = h / 2;
      const X = (x: number) => ox + x * scale;
      const Y = (z: number) => oy + z * scale;
      const now = performance.now();
      const simNow = sh.buf.simNow(now);
      const t = now / 1000;

      // 보트 (갑판 아래에 먼저)
      for (const b of geo.boats) {
        const st = snap.boats[b.i]?.state ?? "closed";
        g.beginPath();
        g.arc(X(b.cx), Y(b.cz), POD_R * scale, 0, Math.PI * 2);
        g.fillStyle = st === "sunk" ? "#7c2d12" : st === "closed" ? "#9a3412" : "#f97316";
        g.fill();
        g.lineWidth = st === "locked" || st === "saved" ? 4 : 2;
        g.setLineDash(st === "open" ? [6, 4] : []);
        g.strokeStyle = st === "locked" || st === "saved" ? "#22c55e" : st === "open" ? "#fde047" : st === "leaky" ? "#38bdf8" : "#1f2937";
        g.stroke();
        g.setLineDash([]);
        // 잠금 게이지 (호)
        const frac = st === "open" ? lockFrac(snap, b.i) : 0;
        if (frac > 0) {
          g.beginPath();
          g.arc(X(b.cx), Y(b.cz), POD_R * scale * 0.7, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
          g.lineWidth = 5;
          g.strokeStyle = "#4ade80";
          g.stroke();
        }
        if (st === "closed") {
          // 닫힌 보트 = X
          const r = POD_R * scale * 0.45;
          g.beginPath();
          g.moveTo(X(b.cx) - r, Y(b.cz) - r);
          g.lineTo(X(b.cx) + r, Y(b.cz) + r);
          g.moveTo(X(b.cx) + r, Y(b.cz) - r);
          g.lineTo(X(b.cx) - r, Y(b.cz) + r);
          g.lineWidth = 2;
          g.strokeStyle = "rgba(15,23,42,0.6)";
          g.stroke();
        }
        if (snap.call?.leaky === b.i && (snap.phase === "call" || snap.phase === "run" || snap.phase === "judge")) {
          for (let k = 0; k < 6; k++) {
            const a = k * 1.05 + t * 2;
            g.beginPath();
            g.arc(X(b.cx + Math.cos(a) * POD_R * 0.55), Y(b.cz + Math.sin(a) * POD_R * 0.55), scale * (0.08 + 0.05 * Math.sin(t * 6 + k)), 0, Math.PI * 2);
            g.fillStyle = "#bae6fd";
            g.fill();
          }
        }
      }
      // 갑판
      g.beginPath();
      g.arc(ox, oy, geo.radius * scale, 0, Math.PI * 2);
      g.fillStyle = "#9a6b3f";
      g.fill();
      // 난간 (문 자리는 비움)
      g.lineWidth = Math.max(2, scale * 0.12);
      g.strokeStyle = "#f8fafc";
      for (const s of geo.walls) {
        if (Math.abs(Math.hypot((s.ax + s.bx) / 2, (s.az + s.bz) / 2) - geo.radius) > 0.06) continue;
        g.beginPath();
        g.moveTo(X(s.ax), Y(s.az));
        g.lineTo(X(s.bx), Y(s.bz));
        g.stroke();
      }
      // 문 (닫힘 = 흰 막대)
      for (const b of geo.boats) {
        const st = snap.boats[b.i]?.state ?? "closed";
        if (st === "open" || st === "leaky") continue;
        g.beginPath();
        g.moveTo(X(b.door.ax), Y(b.door.az));
        g.lineTo(X(b.door.bx), Y(b.door.bz));
        g.lineWidth = Math.max(3, scale * 0.16);
        g.strokeStyle = st === "locked" || st === "saved" ? "#22c55e" : "#e2e8f0";
        g.stroke();
      }
      // 댄스 원
      const dancing = snap.phase === "wander" || snap.phase === "countdown";
      g.beginPath();
      g.arc(ox, oy, DANCE_OUT * scale, 0, Math.PI * 2);
      g.arc(ox, oy, DANCE_IN * scale, 0, Math.PI * 2, true);
      g.fillStyle = dancing ? "rgba(192,132,252,0.3)" : "rgba(192,132,252,0.08)";
      g.fill();
      // 굴뚝
      g.beginPath();
      g.arc(ox, oy, geo.funnelR * scale, 0, Math.PI * 2);
      g.fillStyle = "#dc2626";
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = "#111827";
      g.stroke();
      // 🌊 파도 화살표
      const c = snap.call;
      if (c && c.waveAt > 0 && snap.phase === "run" && simNow >= c.waveAt - 1200 && simNow < c.waveAt + 1600) {
        g.save();
        g.translate(ox, oy);
        g.rotate(c.waveDir);
        g.globalAlpha = 0.35 + 0.25 * Math.abs(Math.sin(t * 8));
        g.fillStyle = "#38bdf8";
        const L = geo.radius * scale * 0.7;
        g.beginPath();
        g.moveTo(L, 0);
        g.lineTo(L * 0.2, L * 0.45);
        g.lineTo(L * 0.2, L * 0.18);
        g.lineTo(-L * 0.7, L * 0.18);
        g.lineTo(-L * 0.7, -L * 0.18);
        g.lineTo(L * 0.2, -L * 0.18);
        g.lineTo(L * 0.2, -L * 0.45);
        g.closePath();
        g.fill();
        g.restore();
        g.globalAlpha = 1;
      }
      // 사람
      for (const p of snap.players) {
        const splash = splashPath(snap, p, simNow, geo);
        if (!inGame(snap, p) && !splash) continue;
        const b = splash ? { x: splash.x, z: splash.z } : p.seat === sh.mySeat ? sh.buf.ahead(p.seat, now) : sh.buf.body(p.seat, now);
        if (!b) continue;
        if (splash && splash.u > 1) continue;
        const r = BODY_R * scale * 1.15 * (splash ? 1 + Math.max(0, splash.y) * 0.15 : 1);
        g.beginPath();
        g.arc(X(b.x), Y(b.z), r, 0, Math.PI * 2);
        g.fillStyle = SEAT_COLORS[p.seat % SEAT_COLORS.length];
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = p.seat === sh.mySeat ? "#ffffff" : "#0f172a";
        g.stroke();
        // 🎩 모자 라운드: 몸 바깥 윤곽을 ○ 원 / △ 세모로 (색을 못 봐도 모양으로)
        if (p.hat >= 0) {
          const R = r * 1.75;
          g.beginPath();
          if (p.hat === 0) g.arc(X(b.x), Y(b.z), R, 0, Math.PI * 2);
          else {
            for (let k = 0; k < 3; k++) {
              const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
              const px = X(b.x) + Math.cos(a) * R * 1.15;
              const py = Y(b.z) + Math.sin(a) * R * 1.15;
              if (k === 0) g.moveTo(px, py);
              else g.lineTo(px, py);
            }
            g.closePath();
          }
          g.lineWidth = 4;
          g.strokeStyle = "#0f172a";
          g.stroke();
          g.lineWidth = 2;
          g.strokeStyle = HAT_INFO[p.hat].color;
          g.stroke();
        }
        g.fillStyle = "#ffffff";
        g.font = `bold ${Math.max(9, Math.round(r * 1.1))}px sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(p.hat >= 0 ? HAT_INFO[p.hat].symbol : SEAT_SYMBOLS[p.seat % SEAT_SYMBOLS.length], X(b.x), Y(b.z) + 1);
      }
      // 이름표 위치
      for (let seat = 0; seat < sh.labels.length; seat++) {
        const el = sh.labels[seat];
        const p = snap.players[seat];
        if (!el || !p) continue;
        if (!inGame(snap, p)) {
          el.style.display = "none";
          continue;
        }
        const pos = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
        if (!pos) {
          el.style.display = "none";
          continue;
        }
        el.style.display = "";
        el.style.transform = `translate(${X(pos.x).toFixed(1)}px, ${(Y(pos.z) - BODY_R * scale * 1.3 - 4).toFixed(1)}px) translate(-50%, -100%)`;
      }
      for (let bi = 0; bi < sh.boatLabels.length; bi++) {
        const el = sh.boatLabels[bi];
        const b = geo.boats[bi];
        if (!el || !b) continue;
        el.style.display = "";
        el.style.transform = `translate(${X(b.cx + b.dx * (POD_R + 0.5)).toFixed(1)}px, ${Y(b.cz + b.dz * (POD_R + 0.5)).toFixed(1)}px) translate(-50%, -50%)`;
      }
      sh.shake = Math.max(0, sh.shake - 0.04);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [shared]);
  return <canvas ref={ref} className="h-full w-full" style={{ touchAction: "none" }} />;
}
