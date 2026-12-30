"use client";

import { useEffect, useRef } from "react";
import { CHUTE_X, CHUTE_Z, GUARD_H, HALF_D, HALF_W, KIND, PRONG, RAIL_Y } from "./data";
import type { ClawView } from "./replay";
import { newMemo, stageFrame, type StageProps } from "./stage";

/** Flat stand-in for devices without WebGL: the box from the front (top half) and from above (bottom half). */
export default function Stage2D(props: StageProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useEffect(() => {
    const memo = newMemo();
    let id = 0;
    const loop = () => {
      const p = latest.current;
      // both flat views are drawn with left/right as left/right
      const v = stageFrame({ ...p, view: "front" }, memo, performance.now());
      const c = ref.current;
      if (c) draw(c, p, v);
      id = window.requestAnimationFrame(loop);
    };
    id = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(id);
  }, []);
  return <canvas ref={ref} className="h-full w-full" />;
}

function draw(c: HTMLCanvasElement, p: StageProps, v: ClawView) {
  const w = c.clientWidth;
  const h = c.clientHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const g = c.getContext("2d");
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = "#170b2c";
  g.fillRect(0, 0, w, h);
  const upper = h * 0.58;
  const k = Math.min((w - 20) / (HALF_W * 2), (upper - 16) / (RAIL_Y + 1));
  const k2 = Math.min((w - 20) / (HALF_W * 2), (h - upper - 30) / (HALF_D * 2));
  const fx = (x: number) => w / 2 + x * k;
  const fy = (y: number) => upper - y * k;
  const ax = (x: number) => w / 2 + x * k2;
  const ay = (z: number) => upper + 24 + (z + HALF_D) * k2;
  g.fillStyle = "#c58af0";
  g.fillRect(fx(-HALF_W), fy(RAIL_Y), HALF_W * 2 * k, RAIL_Y * k);
  g.fillStyle = "#ffe0ec";
  g.fillRect(ax(-HALF_W), ay(-HALF_D), HALF_W * 2 * k2, HALF_D * 2 * k2);
  g.fillStyle = "#3a1a5e";
  g.fillRect(ax(-HALF_W), ay(CHUTE_Z), (CHUTE_X + HALF_W) * k2, (HALF_D - CHUTE_Z) * k2);
  g.fillStyle = "rgba(255,79,123,0.55)";
  g.fillRect(fx(-HALF_W), fy(GUARD_H), (CHUTE_X + HALF_W) * k, GUARD_H * k);
  g.textAlign = "center";
  g.textBaseline = "middle";
  const wish = p.viewer >= 0 ? p.state.wishes[p.viewer] : null;
  const items: { e: string; x: number; y: number; z: number; r: number; wish: boolean }[] = [];
  p.player.eachPlush((_, kind, q) => items.push({ e: KIND[kind].emoji, x: (q[0] + q[3]) / 2, y: (q[1] + q[4]) / 2, z: (q[2] + q[5]) / 2, r: KIND[kind].scale, wish: kind === wish }));
  items.sort((a, b) => a.z - b.z);
  for (const i of items) {
    g.font = `${i.r * 1.7 * k}px sans-serif`;
    g.fillText(i.e, fx(i.x), fy(Math.max(i.y, -1)));
  }
  items.sort((a, b) => a.y - b.y);
  for (const i of items) {
    if (i.y < 0) continue;
    g.font = `${i.r * 1.7 * k2}px sans-serif`;
    g.fillText(i.e, ax(i.x), ay(i.z));
    if (i.wish) {
      g.font = `${0.8 * k2}px sans-serif`;
      g.fillText("💗", ax(i.x + 0.7), ay(i.z - 0.7));
    }
  }
  g.strokeStyle = "#f2f4fa";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(fx(v.tx), fy(RAIL_Y));
  g.lineTo(fx(v.hx), fy(v.cy));
  for (const s of [-1, 0, 1]) {
    g.moveTo(fx(v.hx), fy(v.cy));
    g.lineTo(fx(v.hx + s * (v.prong + 0.25)), fy(v.cy - PRONG * 0.5));
    g.lineTo(fx(v.hx + s * v.prong), fy(v.cy - PRONG));
  }
  g.stroke();
  g.strokeStyle = "#ff2f6d";
  g.beginPath();
  g.arc(ax(v.hx), ay(v.hz), v.prong * k2, 0, 7);
  g.moveTo(ax(v.hx) - 5, ay(v.hz));
  g.lineTo(ax(v.hx) + 5, ay(v.hz));
  g.moveTo(ax(v.hx), ay(v.hz) - 5);
  g.lineTo(ax(v.hx), ay(v.hz) + 5);
  g.stroke();
  g.fillStyle = "rgba(255,255,255,0.75)";
  g.font = "11px sans-serif";
  g.fillText("⬆ 앞에서 본 모습 · ⬇ 위에서 본 모습", w / 2, upper + 12);
}
