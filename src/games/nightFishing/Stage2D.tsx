"use client";

import { useEffect, useRef } from "react";
import { rodView } from "./angler";
import { DEEP_R, LAKE_R, LILY_R, LORD_R, SCHOOL_R, seatPos, SEAT_COLORS, SEAT_SYMBOLS, type Pt } from "./data";
import { lordOut, schoolsAt } from "./engine";
import type { StageProps } from "./stage";

/** Flat stand-in for devices without WebGL: the lake from above (me at the bottom) and my float up close. */
export default function Stage2D(props: StageProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useEffect(() => {
    let id = 0;
    const loop = () => {
      if (ref.current) draw(ref.current, latest.current);
      id = window.requestAnimationFrame(loop);
    };
    id = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(id);
  }, []);
  return <canvas ref={ref} className="h-full w-full" />;
}

function draw(c: HTMLCanvasElement, p: StageProps) {
  const w = c.clientWidth;
  const h = c.clientHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const g = c.getContext("2d");
  if (!g) return;
  const { state: s, angler } = p;
  const t = p.clock();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = "#0a1424";
  g.fillRect(0, 0, w, h);
  const k = Math.min(w, h - 110) / 2 / (LAKE_R + 2.6);
  const cx = w / 2;
  const cy = 52 + (h - 110) / 2;
  const me = Math.max(0, p.viewer);
  const spin = -(me / s.playerCount) * Math.PI * 2;
  const at = (o: Pt): [number, number] => [cx + (o.x * Math.cos(spin) + o.z * Math.sin(spin)) * k, cy + (-o.x * Math.sin(spin) + o.z * Math.cos(spin)) * k];
  const disc = (o: Pt, r: number, fill: string) => {
    const [x, y] = at(o);
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, r * k, 0, Math.PI * 2);
    g.fill();
  };
  const text = (o: Pt, str: string, size: number, fill = "#fff") => {
    const [x, y] = at(o);
    g.font = `bold ${size}px sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = fill;
    g.fillText(str, x, y);
  };
  disc({ x: 0, z: 0 }, LAKE_R, "#12324a");
  disc({ x: 0, z: 0 }, DEEP_R, "#0b2438");
  for (const l of s.lilies) {
    disc(l, LILY_R, "rgba(74,140,84,0.55)");
    text(l, "🪷", 16);
  }
  for (const o of schoolsAt(s, t)) {
    disc(o, SCHOOL_R, "rgba(94,234,212,0.28)");
    text(o, "🫧", 18);
  }
  if (lordOut(s, t)) {
    disc(s.lord, LORD_R, "rgba(251,191,36,0.3)");
    text(s.lord, "🐉", 24);
  }
  for (let seat = 0; seat < s.playerCount; seat++) {
    const home = seatPos(seat, s.playerCount);
    const v = rodView(s, seat, t, p.live.current[seat] ?? null, seat === p.viewer ? angler : null);
    if (v.phase !== "idle") {
      const q = v.phase === "fly" ? { x: home.x + (v.p.x - home.x) * v.fly, z: home.z + (v.p.z - home.z) * v.fly } : v.p;
      const [ax, ay] = at(home);
      const [bx, by] = at(q);
      g.strokeStyle = v.tension > 0.9 ? "#fb7185" : "rgba(255,255,255,0.45)";
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.stroke();
      disc(q, 0.35, SEAT_COLORS[seat]);
      if (v.phase === "fight") text(q, v.jump ? "💦" : "🐟", 18);
    }
    text(home, SEAT_SYMBOLS[seat], 18, SEAT_COLORS[seat]);
  }
  if (angler.target && (angler.mode === "idle" || angler.mode === "charge")) {
    const [x, y] = at(angler.target);
    g.strokeStyle = "#fde68a";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, 0.9 * k, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 1;
  }
  // my float from the side
  if (angler.mode === "wait" || angler.mode === "bare" || angler.mode === "struck") {
    const bx = w / 2;
    const by = h * 0.42;
    g.fillStyle = "rgba(4,10,20,0.88)";
    g.fillRect(bx - 70, by - 80, 140, 150);
    g.save();
    g.beginPath();
    g.rect(bx - 70, by - 80, 140, 100);
    g.clip();
    g.translate(bx + angler.pose.dx * 26, by + 20 - angler.pose.y * 60);
    g.rotate(angler.pose.tilt);
    g.fillStyle = "#fb4d6d";
    g.fillRect(-4, -58, 8, 40);
    g.fillStyle = "#fef08a";
    g.beginPath();
    g.arc(0, -60, 7, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.fillStyle = "rgba(56,130,180,0.55)";
    g.fillRect(bx - 70, by + 20, 140, 50);
  }
}
