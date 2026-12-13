"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { BALL_INFO, ITEM_INFO, PIN_H, SEAT_COLORS, SEAT_SYMBOLS, ZONE_MAX_Z, ZONE_MIN_Z } from "./data";
import { ballPos, type BallPos } from "./sim";
import type { SceneShared } from "./three/LaneScene";

/**
 * 2D 위에서 보기 (WebGL이 없거나 2D를 고른 기기): 레인을 위에서 내려다본 캔버스.
 * 공은 위(파울 라인 쪽)에서 아래(핀 데크)로 내려온다. 핀 데크와 그 앞 8m만 크게 보여 준다.
 */

const VIEW_FROM = ZONE_MIN_Z - 9;
const VIEW_TO = ZONE_MAX_Z + 0.8;

export default function Lane2D({ shared, width }: { shared: MutableRefObject<SceneShared>; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const bp: BallPos = { x: 0, y: 0, z: 0 };
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      const snap = shared.current.buf.latest();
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
      g.fillStyle = "#140d1f";
      g.fillRect(0, 0, w, h);
      const sc = Math.min((w - 24) / width, (h - 16) / (VIEW_TO - VIEW_FROM));
      const ox = w / 2;
      const oy = (h - sc * (VIEW_TO - VIEW_FROM)) / 2;
      const X = (x: number) => ox + x * sc;
      const Y = (z: number) => oy + (z - VIEW_FROM) * sc;
      // 레인
      g.fillStyle = "#c79a5b";
      g.fillRect(X(-width / 2), Y(VIEW_FROM), width * sc, (VIEW_TO - VIEW_FROM) * sc);
      g.fillStyle = "rgba(255,244,214,0.25)";
      g.fillRect(X(-width / 2), Y(ZONE_MIN_Z), width * sc, (ZONE_MAX_Z - ZONE_MIN_Z) * sc);
      g.strokeStyle = "rgba(90,50,10,0.25)";
      for (let i = 1; i < 16; i++) {
        const x = X(-width / 2 + (width * i) / 16);
        g.beginPath();
        g.moveTo(x, Y(VIEW_FROM));
        g.lineTo(x, Y(VIEW_TO));
        g.stroke();
      }
      const now = performance.now();
      const bt = shared.current.buf.ballNow(now, 0);
      // 지나갈 길 + 공
      for (const b of snap.balls) {
        ballPos(b, bt, width, bp);
        const arrive = (ZONE_MIN_Z - bp.z) / b.vz;
        if (arrive < 2.4 && bp.z - b.r < ZONE_MAX_Z) {
          g.fillStyle = BALL_INFO[b.kind].color + "55";
          for (let j = 0; j < 14; j++) {
            const z = Math.max(bp.z, ZONE_MIN_Z - 2.5) + ((ZONE_MAX_Z + 0.4 - Math.max(bp.z, ZONE_MIN_Z - 2.5)) * (j + 0.5)) / 14;
            const q = ballPos(b, b.born + ((z - b.z0) / b.vz) * 1000, width, { x: 0, y: 0, z: 0 });
            if (q.y - b.r > PIN_H) continue;
            g.beginPath();
            g.arc(X(q.x), Y(q.z), b.r * sc * 0.55, 0, Math.PI * 2);
            g.fill();
          }
        }
        ballPos(b, bt, width, bp);
        if (bp.z < VIEW_FROM - b.r) continue;
        const high = bp.y - b.r > PIN_H;
        g.globalAlpha = high ? 0.45 : 1;
        g.fillStyle = BALL_INFO[b.kind].color;
        g.beginPath();
        g.arc(X(bp.x), Y(bp.z), b.r * sc, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "#0b0b12";
        g.lineWidth = 1.5;
        g.stroke();
        g.globalAlpha = 1;
      }
      // 화면 위로 아직 안 보이는 공: 위쪽 가장자리 화살표
      for (const b of snap.balls) {
        ballPos(b, bt, width, bp);
        if (bp.z >= VIEW_FROM) continue;
        const t = (VIEW_FROM - bp.z) / b.vz;
        if (t > 1.6) continue;
        g.fillStyle = BALL_INFO[b.kind].color;
        g.globalAlpha = 1 - t / 1.6;
        g.beginPath();
        g.moveTo(X(bp.x), Y(VIEW_FROM) + 12);
        g.lineTo(X(bp.x) - 7, Y(VIEW_FROM) + 2);
        g.lineTo(X(bp.x) + 7, Y(VIEW_FROM) + 2);
        g.fill();
        g.globalAlpha = 1;
      }
      // 아이템
      g.font = `${Math.max(14, sc * 0.6)}px sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const it of snap.items) g.fillText(ITEM_INFO[it.kind].emoji, X(it.x), Y(it.z));
      // 핀
      for (const p of snap.players) {
        const pose = p.seat === shared.current.mySeat ? shared.current.buf.ahead(p.seat, now) : shared.current.buf.body(p.seat, now);
        if (!pose) continue;
        if (!p.alive && !p.falling) continue;
        const r = 0.32 * sc * (1 + pose.y * 0.4);
        g.globalAlpha = p.alive ? 1 : 0.4;
        g.fillStyle = "#fbfaf6";
        g.beginPath();
        g.arc(X(pose.x), Y(pose.z), r, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = SEAT_COLORS[p.seat % 6];
        g.stroke();
        g.fillStyle = SEAT_COLORS[p.seat % 6];
        g.font = `bold ${Math.max(11, r)}px sans-serif`;
        g.fillText(SEAT_SYMBOLS[p.seat % 6], X(pose.x), Y(pose.z) + 1);
        if (p.alive && snap.t < p.shieldUntil) {
          g.strokeStyle = "#38bdf8";
          g.lineWidth = 2;
          g.beginPath();
          g.arc(X(pose.x), Y(pose.z), r + 5, 0, Math.PI * 2);
          g.stroke();
        }
        g.globalAlpha = 1;
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [shared, width]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />;
}
