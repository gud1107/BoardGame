"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { HIDE_INFO, HIDE_R, SEAT_COLORS, SEAT_SYMBOLS, SLICK, hideCap } from "./data";
import { DOOR, HL, HW, arenaOf, type BoxKind } from "./map";
import { canHide, placeOf } from "./sim";
import { poseOf, seenBy, type SceneShared } from "./stage";

const COLOR: Record<BoxKind, string> = { target: "#e9d3b0", house: "#b08a78", wall: "#8f6a58", fence: "#f3ead8", car: "#4f8fd9", tree: "#5d8a4a", pond: "#5fb4d9" };

/** 2D 화면 (WebGL이 없거나 골랐을 때): 위에서 본 동네 전체 */
export default function Stage2D({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    let raf = 0;
    const draw = () => {
      raf = window.requestAnimationFrame(draw);
      const sh = shared.current;
      const now = performance.now();
      sh.local.tick(sh.buf, sh.mySeat, now, sh.ctl);
      sh.bursts.length = 0;
      const W = el.clientWidth;
      const H = el.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) {
        el.width = Math.round(W * dpr);
        el.height = Math.round(H * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = "#4a3f55";
      g.fillRect(0, 0, W, H);
      const s = sh.buf.latest();
      if (!s) return;
      const a = arenaOf(s.place);
      // 세로 화면이면 내 둘레만 크게, 가로 화면이면 동네 전체
      const fit = Math.min(W / (HW * 2 + 1), H / (HL * 2 + 1));
      const k = Math.max(fit, 15);
      const me = poseOf(sh, s, sh.mySeat, now) ?? { x: 0, z: 0 };
      const half = { x: Math.max(0, HW + 0.5 - W / 2 / k), z: Math.max(0, HL + 0.5 - H / 2 / k) };
      const cx = Math.max(-half.x, Math.min(half.x, me.x));
      const cz = Math.max(-half.z, Math.min(half.z, me.z));
      const X = (x: number) => W / 2 + (x - cx) * k;
      const Z = (z: number) => H / 2 + (z - cz) * k;
      const disc = (x: number, z: number, r: number, fill: string) => {
        g.fillStyle = fill;
        g.beginPath();
        g.arc(X(x), Z(z), r * k, 0, Math.PI * 2);
        g.fill();
      };
      const text = (t: string, x: number, z: number, size: number, fill = "#fff") => {
        g.font = `bold ${size}px sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineWidth = 3;
        g.strokeStyle = "rgba(20,10,30,0.8)";
        g.strokeText(t, X(x), Z(z));
        g.fillStyle = fill;
        g.fillText(t, X(x), Z(z));
      };
      g.fillStyle = "#9a8d80";
      g.fillRect(X(-HW), Z(-HL), HW * 2 * k, HL * 2 * k);
      for (const b of a.boxes) {
        g.fillStyle = COLOR[b.kind];
        g.fillRect(X(b.x - b.w), Z(b.z - b.d), b.w * 2 * k, b.d * 2 * k);
      }
      text(`${placeOf(s).emoji} ${placeOf(s).name}`, 0, -7, Math.max(11, k * 0.9));
      g.fillStyle = s.tellUntil > 0 || s.phase === "chase" ? "#ffd27a" : "#5a3f30";
      g.fillRect(X(-0.7), Z(DOOR.z) - 3, 1.4 * k, 6);
      if (s.phase === "ring") text("🔔", 1, DOOR.z + 0.2, k * 0.9);
      const mine = s.players[sh.mySeat];
      a.hides.forEach((h, i) => {
        const open = s.phase === "chase" && (canHide(s, mine, i, s.t) || (s.t >= s.hides[i].openAt && s.hides[i].count < hideCap(s.seatCount - 1)));
        g.globalAlpha = open ? 0.85 : 0.35;
        disc(h.x, h.z, HIDE_R, HIDE_INFO[i].color);
        g.globalAlpha = 1;
        text(open ? HIDE_INFO[i].emoji : "🔒", h.x, h.z, k);
      });
      a.bins.forEach((b, i) => !(s.bins[i] > 0) && text("🗑️", b.x, b.z, k * 0.9));
      for (const t of s.phase === "chase" ? s.traps : []) {
        if (t.kind === "slick") {
          g.globalAlpha = 0.6;
          disc(t.x, t.z, SLICK.r, "#7bc96f");
          g.globalAlpha = 1;
        } else text("🍌", t.x, t.z, k * 0.8);
      }
      for (const o of s.phase === "chase" ? s.shots : []) text("🩴", o.x, o.z, k * 0.9);
      s.dogs.forEach((_, i) => {
        const d = sh.buf.dog(i, now);
        if (d && (s.phase === "chase" || s.phase === "result")) text("🐕", d.x, d.z, k * 1.1);
      });
      for (const p of s.players) {
        const seen = seenBy(s, sh.mySeat, p.seat);
        const q = poseOf(sh, s, p.seat, now);
        if (!q || seen === 0) continue;
        g.globalAlpha = seen;
        const chaser = p.seat === s.chaser;
        disc(q.x, q.z, 0.62, p.seat === sh.mySeat ? "#fff" : "rgba(20,10,30,0.7)");
        disc(q.x, q.z, 0.5, chaser ? "#ef4444" : SEAT_COLORS[p.seat]);
        text(p.status === "caught" ? "🙌" : chaser ? placeOf(s).ownerEmoji : SEAT_SYMBOLS[p.seat], q.x, q.z, k * (chaser ? 0.9 : 0.65));
        g.globalAlpha = 1;
      }
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [shared]);
  return <canvas ref={canvas} className="absolute inset-0 h-full w-full" />;
}
