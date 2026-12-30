"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { BASE_R, CELL, RAIN, TEAM_COLORS, TEAM_SYMBOLS, WEAPON_INFO, teamOf } from "./data";
import { baseOf } from "./arena";
import { ballPos, isOut, rainPos } from "./sim";
import { flipOf, flying, tickLocal, type SceneShared } from "./stage";

/**
 * 2D 화면 (WebGL이 없거나 골랐을 때, 룰북 §8): 위에서 본 마당 전체. 우리 진영이 늘 아래(가로로 긴 화면이면 왼쪽)로 온다.
 * 귤팀 땅은 점, 블루베리팀 땅은 빗금이 찍혀 색을 못 갈라도 구분된다.
 */
export default function Stage2D({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    let raf = 0;
    const view = () => {
      const a = shared.current.buf.arena();
      const W = el.clientWidth;
      const H = el.clientHeight;
      // 가로로 긴 화면이면 마당을 눕힌다
      const wide = W > H;
      shared.current.turned = wide;
      const flip = flipOf(shared.current.mySeat);
      const scale = a ? Math.min(W / ((wide ? a.hl : a.hw) * 2 + 1.2), H / ((wide ? a.hw : a.hl) * 2 + 1.2)) : 10;
      const to = (x: number, z: number): [number, number] => (wide ? [W / 2 - z * scale * flip, H / 2 + x * scale * flip] : [W / 2 + x * scale * flip, H / 2 + z * scale * flip]);
      const from = (px: number, py: number) => (wide ? { x: ((py - H / 2) / scale) * flip, z: (-(px - W / 2) / scale) * flip } : { x: ((px - W / 2) / scale) * flip, z: ((py - H / 2) / scale) * flip });
      return { a, W, H, scale, to, from };
    };
    const disc = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
    };
    const draw = () => {
      raf = window.requestAnimationFrame(draw);
      const sh = shared.current;
      const now = performance.now();
      tickLocal(sh, now);
      sh.bursts.length = 0;
      const { a, W, H, scale, to } = view();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) {
        el.width = Math.round(W * dpr);
        el.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#bfe3f7";
      ctx.fillRect(0, 0, W, H);
      const s = sh.buf.latest();
      if (!s || !a) return;
      const rect = (x: number, z: number, w: number, d: number) => {
        const [x0, y0] = to(x - w, z - d);
        const [x1, y1] = to(x + w, z + d);
        ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      };
      ctx.fillStyle = "#f6f4ee";
      rect(0, 0, a.hw, a.hl);
      const cells = sh.buf.cells(now);
      const c = CELL / 2 + 0.02;
      for (let k = 0; k < cells.length; k++) {
        const t = cells[k];
        if (t === 0 || a.mask[k] === 1) continue;
        const i = k % a.cols;
        const j = Math.floor(k / a.cols);
        const x = (i + 0.5) * CELL - a.hw;
        const z = (j + 0.5) * CELL - a.hl;
        ctx.fillStyle = TEAM_COLORS[t - 1];
        rect(x, z, c, c);
        if (t === 1 ? i % 3 === 0 && j % 3 === 0 : (i + j) % 4 === 0) {
          ctx.fillStyle = "rgba(255,255,255,0.4)";
          const [px, py] = to(x, z);
          if (t === 1) {
            disc(px, py, scale * 0.2);
            ctx.fill();
          } else rect(x, z, c * 0.55, c * 0.55);
        }
      }
      for (const team of [0, 1]) {
        const b = baseOf(a, team);
        const [x, y] = to(b.x, b.z);
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 3;
        disc(x, y, BASE_R * scale);
        ctx.stroke();
      }
      for (const b of a.boxes) {
        ctx.fillStyle = b.h > 1.2 ? "#7c6a9e" : "#6bb39c";
        rect(b.x, b.z, b.w, b.d);
      }
      for (const r of s.rains) {
        const p = rainPos(r, sh.buf.simNow(now));
        const [x, y] = to(p.x, p.z);
        ctx.fillStyle = `${TEAM_COLORS[r.team]}66`;
        disc(x, y, RAIN.r * scale);
        ctx.fill();
        ctx.font = `${scale * 1.6}px system-ui`;
        ctx.textAlign = "center";
        ctx.fillText("🌧️", x, y + scale * 0.5);
      }
      for (const { b, t } of flying(sh, now)) {
        const p = ballPos(b, t);
        const [x, y] = to(p.x, p.z);
        ctx.fillStyle = TEAM_COLORS[teamOf(b.seat)];
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1;
        disc(x, y - p.y * scale * 0.3, Math.max(2.5, scale * (b.kind === 2 ? 0.34 : 0.16)));
        ctx.fill();
        ctx.stroke();
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const p of s.players) {
        const mine = p.seat === sh.mySeat;
        if (s.phase === "fight" && isOut(p, s.t)) continue;
        const q = mine && !p.away ? sh.local.body : sh.buf.body(p.seat, now);
        if (!q) continue;
        const [x, y] = to(q.x, q.z);
        const slide = mine ? sh.local.body.slide : p.slide;
        const r = Math.max(7, scale * (slide ? 0.36 : 0.5));
        const [fx, fy] = to(q.x + Math.cos(q.face), q.z + Math.sin(q.face));
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = Math.max(3, scale * 0.16);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(fx, fy);
        ctx.stroke();
        ctx.fillStyle = TEAM_COLORS[p.team];
        disc(x, y, r);
        ctx.fill();
        ctx.lineWidth = mine ? 4 : 2;
        ctx.strokeStyle = mine ? "#fff" : "#0f172a";
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = `bold ${r * 1.1}px system-ui`;
        ctx.fillText(TEAM_SYMBOLS[p.team], x, y + 1);
        if (p.hp < 100) {
          ctx.strokeStyle = "#ef4444";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(x, y, r + 4, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * p.hp) / 100);
          ctx.stroke();
        }
        if (!slide || p.team === teamOf(sh.mySeat)) {
          ctx.font = `${Math.max(10, scale * 0.6)}px system-ui`;
          ctx.fillText(WEAPON_INFO[p.weapon].emoji, x, y - r - 9);
        }
      }
    };
    raf = window.requestAnimationFrame(draw);
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      shared.current.pointer = { x: 0, y: 0 };
      shared.current.aimWorld = view().from(e.clientX - r.left, e.clientY - r.top);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", move);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", move);
    };
  }, [shared]);
  return <canvas ref={canvas} className="h-full w-full touch-none" />;
}
