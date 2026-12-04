"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Move } from "./engine";
import { aimMuzzle, drawAimGun, drawSideGun, drawStage, preloadBackdrop } from "./render";
import { H, makeStage, PIPE_GUN_X, PIPE_GY, SIM_DT, W, type Breakdown, type Burst, type FxEvent, type Stage } from "./sim";
import type { StageSpec } from "./stages";
import { getTrickShotSound } from "./trickShotSound";

/**
 * One stage on a canvas (rulebook §9 "연출"): runs the sim at 120 Hz with a
 * slow-motion time scale, turns the sim's FxEvents into sound, hit markers,
 * tracers, particles, pop-up text, a "N Hits" counter, screen shake,
 * flashes, a cinematic letterbox + push-in on the decisive shot, bullet
 * holes and a cracked screen when a bandit shoots back.
 *
 * `running=false` shows the frozen opening frame (intro card / waiting).
 */

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  kind: Burst | "shell";
  rot: number;
  vr: number;
  g: number;
}
interface FloatText {
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
  age: number;
}

const SIZE = { s: 15, m: 22, l: 32, xl: 46 } as const;
const BURST_COLORS: Record<Burst, string[]> = {
  spark: ["#fde68a", "#fbbf24", "#fff"],
  juice: ["#ef4444", "#f87171"],
  wood: ["#a16207", "#d6a35c", "#78350f"],
  smoke: ["#94a3b8", "#64748b"],
  splash: ["#bfdbfe", "#60a5fa", "#fff"],
  debris: ["#a8a29e", "#78716c", "#d6d3d1"],
  confetti: ["#f472b6", "#facc15", "#34d399", "#60a5fa", "#a78bfa", "#fb923c"],
  star: ["#fde047", "#fff"],
  glass: ["#e0f2fe", "#bae6fd"],
  fire: ["#fde047", "#f97316", "#ef4444", "#fff7ed"],
};

interface Props {
  spec: StageSpec;
  running: boolean;
  /** Called once, ~1 s after the stage ends (after its finale plays). */
  onDone?: (m: Move, b: Breakdown) => void;
  /** Current result, a few times a second while running. */
  onDraft?: (m: Move) => void;
  overlay?: ReactNode;
}

export default function StageCanvas({ spec, running, onDone, onDraft, overlay }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runningRef = useRef(running);
  const cbRef = useRef({ onDone, onDraft });
  const { kind, seed, lv } = spec;
  const [final, setFinal] = useState<{ b: Breakdown; clear: boolean } | null>(null);
  const [hud, setHud] = useState<{ ammo: number; max: number; left: number; aim: "aim" | "line" }>({ ammo: 0, max: 0, left: 0, aim: "aim" });

  useEffect(() => {
    runningRef.current = running;
  }, [running]);
  useEffect(() => {
    cbRef.current = { onDone, onDraft };
  }, [onDone, onDraft]);

  useEffect(() => {
    preloadBackdrop(kind);
    const st: Stage = makeStage({ kind, seed, lv });
    const canvas = canvasRef.current!;
    const g = canvas.getContext("2d")!;
    const sound = getTrickShotSound();

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let slowUntil = 0;
    let slowFrom = 0;
    let zoom: { x: number; y: number } | null = null;
    let shake = 0;
    let flash: { color: string; a: number } | null = null;
    let recoil = 0;
    let muzzleFlash = 0;
    let crack: { x: number; y: number; a: number; seed: number } | null = null;
    let combo: { n: number; age: number } | null = null;
    let cross: { x: number; y: number; age: number } | null = null;
    let doneAt = 0;
    let reported = false;
    let lastDraft = 0;
    let lastHud = "";
    const parts: Particle[] = [];
    const texts: FloatText[] = [];
    const markers: { x: number; y: number; age: number }[] = [];
    const tracers: { x0: number; y0: number; x1: number; y1: number; age: number }[] = [];
    const holes: { x: number; y: number }[] = [];

    function burst(x: number, y: number, kind: Burst, n: number, color?: string) {
      const cols = color ? [color, ...BURST_COLORS[kind]] : BURST_COLORS[kind];
      for (let i = 0; i < n && parts.length < 500; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = kind === "confetti" ? 120 + Math.random() * 380 : kind === "fire" ? 60 + Math.random() * 300 : kind === "splash" ? 80 + Math.random() * 240 : 60 + Math.random() * 260;
        const up = kind === "splash" ? -Math.abs(Math.sin(a)) : Math.sin(a);
        parts.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: up * sp - (kind === "confetti" ? 200 : kind === "splash" ? 120 : 0),
          life: 0,
          max: kind === "confetti" ? 1.6 + Math.random() : kind === "smoke" ? 1.2 : 0.5 + Math.random() * 0.5,
          size: kind === "confetti" ? 4 + Math.random() * 4 : kind === "fire" ? 4 + Math.random() * 8 : kind === "debris" ? 2 + Math.random() * 4 : 2 + Math.random() * 3.5,
          color: cols[Math.floor(Math.random() * cols.length)],
          kind,
          rot: Math.random() * 6,
          vr: (Math.random() - 0.5) * 14,
          g: kind === "smoke" || kind === "fire" ? -60 : kind === "star" ? 200 : kind === "confetti" ? 420 : 700,
        });
      }
    }

    function handle(e: FxEvent, now: number) {
      if (e.sfx) sound.play(e.sfx);
      if (e.tracer) {
        const m = aimMuzzle(st.aimX, st.aimY);
        tracers.push({ x0: m.x, y0: m.y, x1: e.x, y1: e.y, age: 0 });
        // spent shell flies out to the right
        parts.push({ x: m.x + 10, y: m.y + 60, vx: 140 + Math.random() * 80, vy: -260 - Math.random() * 80, life: 0, max: 0.9, size: 4, color: "#eab308", kind: "shell", rot: 0, vr: 18, g: 1200 });
      }
      if (e.burst) burst(e.x, e.y, e.burst, e.burstN ?? 10, e.burstColor);
      if (e.text) texts.push({ x: e.x, y: e.y - 10, text: e.text, size: SIZE[e.size ?? "m"], color: e.color ?? "#fff", age: 0 });
      if (e.marker) markers.push({ x: e.x, y: e.y, age: 0 });
      if (e.hole) holes.push({ x: e.x, y: e.y });
      if (e.shake) shake = Math.max(shake, e.shake);
      if (e.flash) flash = { color: e.flash, a: 1 };
      if (e.combo) combo = { n: e.combo, age: 0 };
      if (e.crack) crack = { x: 60 + Math.random() * 240, y: 140 + Math.random() * 260, a: 1, seed: Math.random() * 1000 };
      if (e.slow) {
        slowFrom = now;
        slowUntil = Math.max(slowUntil, now + e.slow * 1000);
        if (e.zoom) zoom = { x: e.x, y: e.y };
      }
    }

    function fire(x: number, y: number) {
      if (!runningRef.current || st.done) return;
      if (st.fire(x, y)) {
        recoil = 1;
        muzzleFlash = 1;
      }
    }

    const toLogical = (ev: { clientX: number; clientY: number }) => {
      const r = canvas.getBoundingClientRect();
      return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
    };
    const onDown = (ev: PointerEvent) => {
      ev.preventDefault();
      sound.unlock();
      const p = toLogical(ev);
      cross = { ...p, age: 0 };
      fire(p.x, p.y);
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerType !== "mouse") return;
      const p = toLogical(ev);
      cross = { ...p, age: 0 };
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.code !== "Space" && ev.key !== "Enter") return;
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return;
      if (!runningRef.current) return;
      ev.preventDefault();
      fire(cross?.x ?? W / 2, cross?.y ?? H / 2);
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    window.addEventListener("keydown", onKey);

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const slowK = now < slowUntil ? Math.min(1, (now - slowFrom) / 120, (slowUntil - now) / 160) : 0;
      const scale = 1 - 0.78 * slowK;
      if (runningRef.current || st.done) {
        acc += dt * scale;
        while (acc >= SIM_DT) {
          st.step(SIM_DT);
          acc -= SIM_DT;
        }
      }
      for (const e of st.takeEvents()) handle(e, now);
      if (st.done && !doneAt) doneAt = now;
      if (doneAt && !reported && now - doneAt > 1100) {
        reported = true;
        const b = st.breakdown();
        setFinal({ b, clear: st.clear });
        cbRef.current.onDone?.(st.result(), b);
      }
      if (runningRef.current && !st.done && now - lastDraft > 300) {
        lastDraft = now;
        cbRef.current.onDraft?.(st.result());
      }
      const hudKey = `${st.ammo}|${Math.ceil(st.limit - st.t)}`;
      if (hudKey !== lastHud) {
        lastHud = hudKey;
        setHud({ ammo: st.ammo, max: st.maxAmmo, left: Math.max(0, Math.ceil(st.limit - st.t)), aim: st.aim });
      }

      // fx aging (real time, so they stay readable in slow motion)
      recoil = Math.max(0, recoil - dt * 7);
      muzzleFlash = Math.max(0, muzzleFlash - dt * 14);
      shake = Math.max(0, shake - dt * 30);
      if (flash) flash.a -= dt * 3.2;
      if (flash && flash.a <= 0) flash = null;
      if (crack) crack.a -= dt * 0.55;
      if (crack && crack.a <= 0) crack = null;
      if (combo) combo.age += dt;
      if (combo && combo.age > 1.4) combo = null;
      if (cross) cross.age += dt;
      for (const p of parts) {
        const pdt = dt * (p.kind === "confetti" ? 1 : 0.4 + 0.6 * scale);
        p.life += pdt;
        p.vy += p.g * pdt;
        p.x += p.vx * pdt;
        p.y += p.vy * pdt;
        p.rot += p.vr * pdt;
        if (p.kind === "smoke" || p.kind === "fire") {
          p.vx *= 0.96;
          p.vy *= 0.96;
        }
      }
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life > parts[i].max) parts.splice(i, 1);
      for (const t of texts) t.age += dt;
      for (let i = texts.length - 1; i >= 0; i--) if (texts[i].age > 1.1) texts.splice(i, 1);
      for (const m of markers) m.age += dt;
      for (let i = markers.length - 1; i >= 0; i--) if (markers[i].age > 0.6) markers.splice(i, 1);
      for (const t of tracers) t.age += dt;
      for (let i = tracers.length - 1; i >= 0; i--) if (tracers[i].age > 0.12) tracers.splice(i, 1);

      // ── draw ──
      const s = canvas.width / W;
      g.setTransform(s, 0, 0, s, 0, 0);
      g.clearRect(0, 0, W, H);
      g.save();
      if (shake > 0) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      if (zoom && slowK > 0) {
        const z = 1 + 0.32 * slowK;
        g.translate(zoom.x, zoom.y);
        g.scale(z, z);
        g.translate(-zoom.x, -zoom.y);
      } else if (slowK <= 0) zoom = null;
      drawStage(g, st);
      for (const h of holes) {
        g.fillStyle = "rgba(0,0,0,.75)";
        g.beginPath();
        g.arc(h.x, h.y, 3, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(255,255,255,.25)";
        g.lineWidth = 1;
        g.beginPath();
        g.arc(h.x, h.y, 5, 0, Math.PI * 2);
        g.stroke();
      }
      for (const p of parts) {
        const a = Math.max(0, 1 - p.life / p.max);
        g.globalAlpha = p.kind === "confetti" ? Math.min(1, a * 2) : a;
        g.fillStyle = p.color;
        if (p.kind === "confetti" || p.kind === "shell" || p.kind === "wood" || p.kind === "debris" || p.kind === "glass") {
          g.save();
          g.translate(p.x, p.y);
          g.rotate(p.rot);
          g.fillRect(-p.size / 2, -p.size / (p.kind === "shell" ? 1 : 3), p.size, p.kind === "shell" ? p.size * 2 : p.size / 1.5);
          g.restore();
        } else if (p.kind === "star") {
          star(g, p.x, p.y, p.size * 1.6, p.rot);
        } else {
          g.beginPath();
          g.arc(p.x, p.y, p.size * (p.kind === "smoke" || p.kind === "fire" ? 1 + p.life * 2 : 1), 0, Math.PI * 2);
          g.fill();
        }
      }
      g.globalAlpha = 1;
      for (const t of tracers) {
        g.strokeStyle = `rgba(254,240,138,${1 - t.age / 0.12})`;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(t.x0, t.y0);
        g.lineTo(t.x1, t.y1);
        g.stroke();
      }
      for (const m of markers) {
        const k = Math.min(1, m.age / 0.18);
        const d = 34 - 18 * k;
        g.globalAlpha = m.age < 0.35 ? 1 : 1 - (m.age - 0.35) / 0.25;
        g.fillStyle = "#ef4444";
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + Math.PI / 4 + 0.35;
          g.save();
          g.translate(m.x + Math.cos(a) * d, m.y + Math.sin(a) * d);
          g.rotate(a + Math.PI);
          g.beginPath();
          g.moveTo(10, 0);
          g.lineTo(-8, -8);
          g.lineTo(-8, 8);
          g.fill();
          g.restore();
        }
        g.globalAlpha = 1;
      }
      // the gun
      if (st.aim === "aim") {
        drawAimGun(g, st.aimX, st.aimY, recoil);
        if (muzzleFlash > 0) {
          const m = aimMuzzle(st.aimX, st.aimY);
          g.globalAlpha = muzzleFlash;
          g.fillStyle = "#fef08a";
          star(g, m.x, m.y - 6, 22 * muzzleFlash + 8, m.ang);
          g.fillStyle = "#fff";
          star(g, m.x, m.y - 6, 10 * muzzleFlash + 4, m.ang + 0.4);
          g.globalAlpha = 1;
        }
      } else {
        drawSideGun(g, recoil);
        if (muzzleFlash > 0) {
          g.globalAlpha = muzzleFlash;
          g.fillStyle = "#fef08a";
          star(g, PIPE_GUN_X - 40, PIPE_GY - 3, 20 * muzzleFlash + 6, 0);
          g.globalAlpha = 1;
        }
      }
      g.restore();

      // crosshair (screen space)
      if (cross && st.aim === "aim" && !st.done && cross.age < 2.5) {
        g.globalAlpha = cross.age < 2 ? 0.85 : (2.5 - cross.age) * 1.7;
        g.strokeStyle = "#fff";
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(cross.x, cross.y, 11, 0, Math.PI * 2);
        g.moveTo(cross.x - 17, cross.y);
        g.lineTo(cross.x - 6, cross.y);
        g.moveTo(cross.x + 6, cross.y);
        g.lineTo(cross.x + 17, cross.y);
        g.moveTo(cross.x, cross.y - 17);
        g.lineTo(cross.x, cross.y - 6);
        g.moveTo(cross.x, cross.y + 6);
        g.lineTo(cross.x, cross.y + 17);
        g.stroke();
        g.globalAlpha = 1;
      }
      // floating text
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const t of texts) {
        const pop = t.age < 0.12 ? 0.4 + (t.age / 0.12) * 0.8 : t.age < 0.22 ? 1.2 - ((t.age - 0.12) / 0.1) * 0.2 : 1;
        g.save();
        g.globalAlpha = t.age > 0.8 ? Math.max(0, 1 - (t.age - 0.8) / 0.3) : 1;
        g.translate(Math.max(60, Math.min(W - 60, t.x)), Math.max(40, t.y - t.age * 26));
        g.scale(pop, pop);
        g.font = `900 ${t.size}px system-ui, sans-serif`;
        g.lineWidth = Math.max(4, t.size / 6);
        g.strokeStyle = "rgba(0,0,0,.85)";
        g.lineJoin = "round";
        g.strokeText(t.text, 0, 0);
        g.fillStyle = t.color;
        g.fillText(t.text, 0, 0);
        g.restore();
      }
      // "N Hits"
      if (combo) {
        const pop = combo.age < 0.1 ? 1.35 - combo.age * 3.5 : 1;
        g.save();
        g.globalAlpha = combo.age > 1 ? Math.max(0, 1 - (combo.age - 1) / 0.4) : 1;
        g.translate(W - 74, H * 0.58);
        g.rotate(-0.08);
        g.scale(pop, pop);
        g.font = "italic 900 34px system-ui, sans-serif";
        g.lineWidth = 7;
        g.strokeStyle = "#000";
        g.strokeText(`${combo.n} Hits`, 0, 0);
        g.fillStyle = "#fff";
        g.fillText(`${combo.n} Hits`, 0, 0);
        g.restore();
      }
      if (flash) {
        g.globalAlpha = Math.max(0, flash.a);
        g.fillStyle = flash.color;
        g.fillRect(0, 0, W, H);
        g.globalAlpha = 1;
      }
      if (crack) drawCrack(g, crack.x, crack.y, crack.a, crack.seed);
      // cinematic letterbox in slow motion
      if (slowK > 0) {
        g.fillStyle = "#000";
        g.fillRect(0, 0, W, 38 * slowK);
        g.fillRect(0, H - 38 * slowK, W, 38 * slowK);
        const vg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.7);
        vg.addColorStop(0, "rgba(0,0,0,0)");
        vg.addColorStop(1, `rgba(0,0,0,${0.45 * slowK})`);
        g.fillStyle = vg;
        g.fillRect(0, 0, W, H);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey);
    };
    // a new stage = a new seed; primitives so a state resync (new object, same stage) doesn't restart it
  }, [kind, seed, lv]);

  return (
    <div className="relative mx-auto w-full overflow-hidden rounded-2xl border border-white/10 bg-black shadow-xl" style={{ maxWidth: "min(100%, calc(72vh * 9 / 16))", aspectRatio: "9 / 16" }}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none select-none" style={{ cursor: running ? "crosshair" : "default" }} aria-label="사격 화면 — 탭하거나 클릭해서 쏘기" />
      {running && !final && (
        <div className="pointer-events-none absolute right-2 top-2 flex flex-col items-end gap-1 text-[11px] font-black text-white" aria-live="off">
          <span className={`rounded-full bg-black/55 px-2 py-0.5 tabular-nums ${hud.left <= 3 ? "text-rose-300" : ""}`}>⏱ {hud.left}s</span>
        </div>
      )}
      {running && !final && Number.isFinite(hud.max) && hud.max > 0 && <AmmoBelt ammo={hud.ammo} max={hud.max} />}
      {final && <ResultCard b={final.b} clear={final.clear} />}
      {overlay}
    </div>
  );
}

/**
 * Bottom-left magazine: one cartridge per round — brass = loaded, hollow =
 * fired — plus a big count, so "how many shots are left" reads at a glance.
 */
function AmmoBelt({ ammo, max }: { ammo: number; max: number }) {
  const perRow = max <= 10 ? max : Math.ceil(max / Math.ceil(max / 12));
  const rows: number[][] = [];
  for (let i = 0; i < max; i += perRow) rows.push(Array.from({ length: Math.min(perRow, max - i) }, (_, k) => i + k));
  const size = max > 24 ? 8 : max > 12 ? 10 : 13;
  const low = ammo <= 2;
  return (
    <div
      className={`pointer-events-none absolute bottom-2 left-2 rounded-xl border px-2 pb-1.5 pt-1 shadow-lg backdrop-blur-sm ${ammo === 0 ? "border-rose-500/70 bg-rose-950/70" : low ? "border-rose-400/60 bg-black/65" : "border-white/15 bg-black/55"}`}
      role="status"
      aria-label={`남은 총알 ${ammo}발 / ${max}발`}
    >
      <div className="flex items-baseline gap-1 font-black leading-none text-white">
        <span className={`text-[22px] tabular-nums ${ammo === 0 ? "text-rose-400" : low ? "animate-pulse text-rose-300" : "text-amber-200"}`}>{ammo}</span>
        <span className="text-[11px] text-white/60">/ {max}발</span>
        {ammo === 0 && <span className="ml-1 text-[10px] text-rose-300">탄약 소진</span>}
      </div>
      <div className="mt-1 flex flex-col gap-0.5">
        {rows.map((row, r) => (
          <div key={r} className="flex gap-[2px]">
            {row.map((i) => (
              <Cartridge key={i} size={size} loaded={i < ammo} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Cartridge({ size, loaded }: { size: number; loaded: boolean }) {
  const w = size * 0.6;
  return (
    <svg width={w} height={size * 1.6} viewBox="0 0 6 16" aria-hidden className="transition-opacity duration-200" style={{ opacity: loaded ? 1 : 0.35 }}>
      {loaded ? (
        <>
          <defs>
            <linearGradient id="tsBrass" x1="0" x2="1">
              <stop offset="0" stopColor="#92400e" />
              <stop offset="0.45" stopColor="#fde68a" />
              <stop offset="1" stopColor="#a16207" />
            </linearGradient>
            <linearGradient id="tsTip" x1="0" x2="1">
              <stop offset="0" stopColor="#7c2d12" />
              <stop offset="0.45" stopColor="#fdba74" />
              <stop offset="1" stopColor="#9a3412" />
            </linearGradient>
          </defs>
          <path d="M0.6 6 Q0.6 1 3 0.3 Q5.4 1 5.4 6 Z" fill="url(#tsTip)" />
          <rect x="0.4" y="6" width="5.2" height="8.6" rx="0.4" fill="url(#tsBrass)" />
          <rect x="0" y="14.4" width="6" height="1.6" rx="0.3" fill="#78350f" />
        </>
      ) : (
        <>
          <rect x="0.7" y="6.3" width="4.6" height="8" rx="0.4" fill="none" stroke="#a8a29e" strokeWidth="0.8" />
          <rect x="0.3" y="14.4" width="5.4" height="1.4" rx="0.3" fill="#57534e" />
        </>
      )}
    </svg>
  );
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

function drawCrack(g: CanvasRenderingContext2D, x: number, y: number, a: number, seed: number) {
  let s = seed;
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  g.save();
  g.globalAlpha = Math.max(0, a);
  g.strokeStyle = "rgba(255,255,255,.85)";
  g.lineWidth = 1.5;
  for (let i = 0; i < 9; i++) {
    let px = x;
    let py = y;
    let ang = (i / 9) * Math.PI * 2 + rnd() * 0.5;
    g.beginPath();
    g.moveTo(px, py);
    for (let k = 0; k < 4; k++) {
      ang += (rnd() - 0.5) * 0.8;
      px += Math.cos(ang) * (20 + rnd() * 30);
      py += Math.sin(ang) * (20 + rnd() * 30);
      g.lineTo(px, py);
    }
    g.stroke();
  }
  g.beginPath();
  g.arc(x, y, 8, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}

function ResultCard({ b, clear }: { b: Breakdown; clear: boolean }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      setShown(Math.round(b.pts * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [b.pts]);
  const rows: [string, number][] = [
    ["🎯 목표", b.obj],
    ["🔫 명중률", b.acc],
    ["⚡ 속도", b.spd],
    ["✨ 보너스", b.bonus],
    ["⚠️ 감점", -b.penalty],
  ];
  return (
    <div className="ts-pop pointer-events-none absolute inset-x-4 top-[22%] flex flex-col items-center gap-2 rounded-2xl border border-white/20 bg-black/75 p-4 text-white shadow-2xl backdrop-blur-sm">
      <span className={`text-xs font-black tracking-widest ${clear ? "text-emerald-300" : "text-rose-300"}`}>{clear ? "STAGE CLEAR" : "STAGE OVER"}</span>
      <b className="text-5xl font-black tabular-nums">{shown}</b>
      <ul className="grid w-full grid-cols-1 gap-0.5 text-xs">
        {rows.map(([label, v]) => (
          <li key={label} className="flex justify-between border-b border-white/10 py-0.5">
            <span className="text-white/70">{label}</span>
            <b className={`tabular-nums ${v < 0 ? "text-rose-300" : v > 0 ? "text-white" : "text-white/40"}`}>{v > 0 ? `+${v}` : v}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
