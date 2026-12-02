"use client";

import { useEffect, useRef, useState } from "react";
import { getColorRecallSound } from "./colorRecallSound";
import { MAX_DROPS, mixRgb, mixTotal, PAINTS, type Mix } from "./paint";

/**
 * 🎨 물감 섞기 — the hands-on palette (rulebook §3-1).
 *
 * Instead of tapping "+1 red", the player works like a painter:
 *   ① tap a paint pot → the brush dips in (the brush stays loaded),
 *   ② tap the palette → a blob of that paint lands where you tapped,
 *   ③ rub the palette in circles → the palette knife smears the blobs into
 *      the pool until they melt in. The pool only shows the mixed colour as
 *      the blobs are worked in, so you have to stir to see what you made.
 *
 * Scoring never depends on stirring — the recipe is the sum of everything on
 * the palette, stirred or not — stirring is how you *see* it.
 */

export interface Blob {
  id: number;
  /** Paint index (PAINTS). */
  p: number;
  /** Where it landed, palette coords: centre 0,0, rim radius 1. */
  x: number;
  y: number;
}
/** `mixed` = drops already worked into the pool; `pending` = blobs still sitting on it. */
export interface Dish {
  mixed: Mix;
  pending: Blob[];
}
export const EMPTY_DISH: Dish = { mixed: [0, 0, 0, 0, 0], pending: [] };

/** Full recipe on the palette (stirred + not yet stirred). */
export function dishMix(d: Dish): Mix {
  const m = [...d.mixed];
  for (const b of d.pending) m[b.p] += 1;
  return m;
}

/** Palette radius the paint pool can reach (drops land inside it). */
const POOL_MAX = 0.74;
/** Pointer travel (in palette radii) that fully works one blob in — about 1½ laps at half radius. */
const STIR_PER_BLOB = 4.6;

interface Props {
  dish: Dish;
  brush: number | null;
  disabled: boolean;
  onPickBrush: (p: number) => void;
  onDab: (x: number, y: number) => void;
  /** Blobs that have been fully worked in. */
  onMerged: (ids: number[]) => void;
  onRemoveOne: (p: number) => void;
  onUndo: () => void;
  onClear: () => void;
  canUndo: boolean;
}

export default function PaintStudio({ dish, brush, disabled, onPickBrush, onDab, onMerged, onRemoveOne, onUndo, onClear, canUndo }: Props) {
  const mix = dishMix(dish);
  const total = mixTotal(mix);
  const pending = dish.pending.length;
  const [dipKey, setDipKey] = useState(0);
  const [nudge, setNudge] = useState<"pots" | null>(null);
  const [stirred, setStirred] = useState(false);

  const coach = disabled
    ? null
    : brush === null
      ? { n: "①", text: "물감 통을 눌러 붓에 물감을 묻혀요", where: "pots" as const }
      : pending > 0
        ? { n: "③", text: "접시를 빙글빙글 문질러 섞어요 — 섞어야 진짜 색이 보여요", where: "dish" as const }
        : total === 0
          ? { n: "②", text: `접시를 톡 눌러 ${PAINTS[brush].name}을 떨어뜨려요`, where: "dish" as const }
          : { n: "✔", text: "목표와 비교해 보고, 더 넣거나 🔒 제출해요", where: null };

  return (
    <div className="flex flex-col gap-2">
      <style>{STUDIO_CSS}</style>
      {coach && (
        <div className="flex items-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-100 light:border-sky-300 light:bg-sky-50 light:text-sky-800" aria-live="polite">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-500 text-[12px] font-black text-white">{coach.n}</span>
          <span className="break-keep">{coach.text}</span>
          {brush !== null && <BrushChip p={brush} />}
        </div>
      )}

      <div className="flex flex-col items-center gap-2">
        <PaletteCanvas dish={dish} brush={brush} disabled={disabled} glow={coach?.where === "dish"} pending={pending} stirred={stirred} onStirred={() => setStirred(true)} onDab={onDab} onMerged={onMerged} onNoBrush={() => {
          getColorRecallSound().play("nope");
          setNudge("pots");
          window.setTimeout(() => setNudge(null), 600);
        }} />
      </div>

      {/* paint pots */}
      <div className={`grid grid-cols-5 gap-1.5 ${nudge === "pots" ? "crs-shake" : ""}`}>
        {PAINTS.map((p, i) => {
          const sel = brush === i;
          const full = mix[i] >= MAX_DROPS;
          const lightInk = p.key === "blue" || p.key === "black" || p.key === "red";
          return (
            <button
              key={p.key}
              type="button"
              disabled={disabled}
              onClick={() => {
                onPickBrush(i);
                setDipKey((k) => k + 1);
              }}
              aria-pressed={sel}
              aria-label={`${p.name} 붓에 묻히기 (접시에 ${mix[i]}방울)`}
              className={`relative flex h-[74px] flex-col items-center justify-end overflow-hidden rounded-b-[22px] rounded-t-lg border-2 pb-1 transition active:scale-95 disabled:opacity-50 ${sel ? "border-sky-300 ring-2 ring-sky-400 ring-offset-2 ring-offset-transparent" : "border-white/25 light:border-slate-300"} ${coach?.where === "pots" ? "crs-glow" : ""}`}
              style={{ background: `linear-gradient(180deg, rgba(255,255,255,.14) 0 22%, ${p.hex} 22% 100%)` }}
            >
              <span className="pointer-events-none absolute inset-x-0 top-[22%] h-1.5 bg-white/30" aria-hidden />
              {sel && (
                <span key={dipKey} className="crs-dip pointer-events-none absolute left-1/2 top-0 -ml-3 text-2xl" aria-hidden>
                  🖌️
                </span>
              )}
              <b className="relative text-[10px] font-black" style={{ color: lightInk ? "#fff" : "#111" }}>
                {p.name}
              </b>
              <span
                className={`absolute right-1 top-1 rounded-full px-1.5 text-[10px] font-black tabular-nums ${mix[i] ? "bg-black/60 text-white" : "bg-black/25 text-white/60"}`}
                title={full ? "가득 — 더 못 넣어요" : undefined}
              >
                {full ? "MAX" : mix[i]}
              </span>
            </button>
          );
        })}
      </div>

      {/* tools: recipe chips (tap × to scoop one out), undo, clear */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-bold text-white/55 light:text-slate-500">접시 위</span>
        {total === 0 && <span className="text-[11px] text-white/40 light:text-slate-400">— 비어 있어요</span>}
        {mix.map((v, i) =>
          v > 0 ? (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => onRemoveOne(i)}
              aria-label={`${PAINTS[i].name} 한 방울 덜어내기`}
              className="flex items-center gap-1 rounded-full border border-white/15 py-0.5 pl-1 pr-1.5 text-[11px] font-bold text-white/80 transition hover:border-rose-300/60 disabled:opacity-40 light:border-slate-300 light:text-slate-700"
            >
              <span className="inline-block h-3 w-3 rounded-full border border-black/25" style={{ background: PAINTS[i].hex }} aria-hidden />
              {v}
              <span className="text-white/45 light:text-slate-400" aria-hidden>
                ✕
              </span>
            </button>
          ) : null,
        )}
        <span className="ml-auto flex gap-1.5">
          <button
            type="button"
            disabled={disabled || !canUndo}
            onClick={onUndo}
            className="rounded-full border border-white/20 px-3 py-1.5 text-xs font-bold text-white/85 transition hover:border-sky-300 disabled:opacity-30 light:border-slate-300 light:text-slate-700"
            title="되돌리기 (Ctrl+Z)"
          >
            ↩️ 되돌리기
          </button>
          <button
            type="button"
            disabled={disabled || total === 0}
            onClick={onClear}
            className="rounded-full border border-rose-400/40 px-3 py-1.5 text-xs font-bold text-rose-200 transition hover:bg-rose-500/15 disabled:opacity-30 light:text-rose-700"
            title="접시 비우기 (Delete) — 되돌리기로 살릴 수 있어요"
          >
            🗑️ 비우기
          </button>
        </span>
      </div>
      <p className="break-keep text-center text-[10px] text-white/40 light:text-slate-400">
        키보드: 1~5 물감 한 방울 · Shift+1~5 덜어내기 · S 휘젓기 · Ctrl+Z 되돌리기 · Delete 비우기
      </p>
    </div>
  );
}

function BrushChip({ p }: { p: number }) {
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-black/30 px-2 py-0.5 text-[10px] text-white light:bg-slate-800">
      <svg width="34" height="10" viewBox="0 0 34 10" aria-hidden>
        <rect x="0" y="3" width="18" height="4" rx="2" fill="#b7793f" />
        <rect x="17" y="2.5" width="5" height="5" fill="#c9ccd1" />
        <path d="M22 2 Q30 2 34 5 Q30 8 22 8 Z" fill={PAINTS[p].hex} stroke="rgba(0,0,0,.35)" strokeWidth=".6" />
      </svg>
      {PAINTS[p].name}
    </span>
  );
}

const STUDIO_CSS = `
@keyframes crs-dip { 0% { transform: translateY(-14px) rotate(-30deg) } 45% { transform: translateY(18px) rotate(-8deg) } 100% { transform: translateY(-2px) rotate(-20deg) } }
@keyframes crs-glow { 0%,100% { box-shadow: 0 0 0 0 rgba(56,189,248,0) } 50% { box-shadow: 0 0 0 4px rgba(56,189,248,.45) } }
@keyframes crs-shake { 0%,100% { transform: translateX(0) } 25% { transform: translateX(-5px) } 75% { transform: translateX(5px) } }
.crs-dip { animation: crs-dip .45s ease-out both }
.crs-glow { animation: crs-glow 1.3s ease-in-out infinite }
.crs-shake { animation: crs-shake .25s ease-in-out 2 }
@media (prefers-reduced-motion: reduce) { .crs-dip, .crs-glow, .crs-shake { animation: none !important } }
`;

/* ── the palette canvas ─────────────────────────────────────────────────── */

type Rgb = [number, number, number];
const hexRgb = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const PAINT_RGB = PAINTS.map((p) => hexRgb(p.hex));
const css = (c: Rgb, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

interface Live {
  /** Per blob: how far it's been worked in (0–1) and how far round it has been dragged (rad). */
  blobs: Map<number, { s: number; rot: number }>;
  /** Swirl angle of the pool's sheen. */
  swirl: number;
  pointer: { x: number; y: number; over: boolean; mouse: boolean } | null;
  down: { x: number; y: number; px: number; py: number; moved: boolean; lastAng: number; lastX: number; lastY: number } | null;
  /** Knife heading (rad) while stirring. */
  knife: number;
  stirringUntil: number;
  lastStirSfx: number;
  /** Splash rings: x, y, born (ms), colour. */
  rings: { x: number; y: number; t: number; c: Rgb }[];
}

function PaletteCanvas({
  dish,
  brush,
  disabled,
  glow,
  pending,
  stirred,
  onStirred,
  onDab,
  onMerged,
  onNoBrush,
}: {
  dish: Dish;
  brush: number | null;
  disabled: boolean;
  glow: boolean;
  pending: number;
  stirred: boolean;
  onStirred: () => void;
  onDab: (x: number, y: number) => void;
  onMerged: (ids: number[]) => void;
  onNoBrush: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef<Live>({ blobs: new Map(), swirl: 0, pointer: null, down: null, knife: 0, stirringUntil: 0, lastStirSfx: 0, rings: [] });
  const props = useRef({ dish, brush, disabled, onDab, onMerged, onNoBrush, onStirred, stirred });
  useEffect(() => {
    props.current = { dish, brush, disabled, onDab, onMerged, onNoBrush, onStirred, stirred };
  });

  /** Work every pending blob in by `amount` (fraction of one blob) and swing them round by `dAng`. */
  const stirRef = useRef((amount: number, dAng: number) => {
    const L = live.current;
    const { dish: d, onMerged: merged, onStirred: st, stirred: was } = props.current;
    L.swirl += dAng;
    if (!was && d.pending.length) st();
    const done: number[] = [];
    for (const b of d.pending) {
      const e = L.blobs.get(b.id) ?? { s: 0, rot: 0 };
      e.s = Math.min(1, e.s + amount);
      e.rot += dAng * 0.85;
      L.blobs.set(b.id, e);
      if (e.s >= 1) done.push(b.id);
    }
    const now = performance.now();
    L.stirringUntil = now + 120;
    if (now - L.lastStirSfx > 170) {
      L.lastStirSfx = now;
      getColorRecallSound().play("stir");
    }
    if (done.length) {
      getColorRecallSound().play("mixed");
      merged(done);
    }
  });

  // keyboard S = a stroke of stirring
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if ((e.key === "s" || e.key === "S") && !e.ctrlKey && !e.metaKey && !props.current.disabled) {
        e.preventDefault();
        stirRef.current(0.34, 1.1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const L = live.current;
      const { dish: d, brush: br, disabled: off } = props.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = cv.clientWidth;
      if (!cssW) return;
      const W = Math.round(cssW * dpr);
      if (cv.width !== W || cv.height !== W) {
        cv.width = W;
        cv.height = W;
      }
      const now = performance.now();
      const C = W / 2;
      const R = W * 0.47; // rim radius in px
      const P = (x: number, y: number) => [C + x * R, C + y * R] as const;
      ctx.clearRect(0, 0, W, W);

      // forget blobs that left the palette (undo / clear / merged)
      for (const id of L.blobs.keys()) if (!d.pending.some((b) => b.id === id)) L.blobs.delete(id);

      // ceramic palette
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.45)";
      ctx.shadowBlur = 18 * dpr;
      ctx.shadowOffsetY = 6 * dpr;
      ctx.beginPath();
      ctx.arc(C, C, R, 0, Math.PI * 2);
      const plate = ctx.createRadialGradient(C - R * 0.3, C - R * 0.35, R * 0.1, C, C, R);
      plate.addColorStop(0, "#ffffff");
      plate.addColorStop(0.8, "#eef0f3");
      plate.addColorStop(1, "#c9cdd4");
      ctx.fillStyle = plate;
      ctx.fill();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(C, C, R * 0.86, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(0,0,0,.08)";
      ctx.lineWidth = 2 * dpr;
      ctx.stroke();

      // pool = stirred drops + the part of each blob already worked in
      const frac = [...d.mixed];
      for (const b of d.pending) frac[b.p] += L.blobs.get(b.id)?.s ?? 0;
      const amount = frac.reduce((a, b) => a + b, 0);
      if (amount > 0.02) {
        const rgb = mixRgb(frac) as Rgb;
        const pr = R * (0.34 + (POOL_MAX - 0.34) * Math.min(1, amount / 8));
        ctx.beginPath();
        // a slightly wobbly puddle edge
        for (let k = 0; k <= 48; k++) {
          const a = (k / 48) * Math.PI * 2;
          const rr = pr * (1 + 0.035 * Math.sin(a * 5 + L.swirl * 0.7) + 0.02 * Math.sin(a * 3 - 1.3));
          const px = C + Math.cos(a) * rr;
          const py = C + Math.sin(a) * rr;
          if (k) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = css(rgb);
        ctx.fill();
        // sheen that turns while you stir
        ctx.save();
        ctx.clip();
        for (let k = 0; k < 3; k++) {
          const a0 = L.swirl * 0.9 + (k * Math.PI * 2) / 3;
          ctx.beginPath();
          ctx.arc(C, C, pr * (0.35 + k * 0.18), a0, a0 + 1.1);
          ctx.strokeStyle = `rgba(255,255,255,${0.1 + (now < L.stirringUntil ? 0.08 : 0)})`;
          ctx.lineWidth = 5 * dpr;
          ctx.lineCap = "round";
          ctx.stroke();
        }
        const g = ctx.createRadialGradient(C - pr * 0.4, C - pr * 0.45, 0, C - pr * 0.4, C - pr * 0.45, pr * 0.7);
        g.addColorStop(0, "rgba(255,255,255,.35)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, W);
        ctx.restore();
      } else if (!d.pending.length) {
        ctx.fillStyle = "rgba(100,116,139,.55)";
        ctx.font = `bold ${Math.round(13 * dpr)}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText("빈 팔레트", C, C + 5 * dpr);
      }

      // blobs: round glossy drops that smear into arcs as they're worked in
      const blobR = R * 0.1;
      for (const b of d.pending) {
        const e = L.blobs.get(b.id) ?? { s: 0, rot: 0 };
        const rad = Math.hypot(b.x, b.y) * R;
        const ang = Math.atan2(b.y, b.x) + e.rot;
        const c = PAINT_RGB[b.p];
        const alpha = 1 - e.s * 0.85;
        if (e.s < 0.04) {
          const [x, y] = [C + Math.cos(ang) * rad, C + Math.sin(ang) * rad];
          ctx.beginPath();
          ctx.ellipse(x, y + blobR * 0.15, blobR * 1.05, blobR * 0.95, 0, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(0,0,0,.18)";
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, y, blobR, 0, Math.PI * 2);
          ctx.fillStyle = css(c);
          ctx.fill();
          ctx.strokeStyle = "rgba(0,0,0,.18)";
          ctx.lineWidth = dpr;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x - blobR * 0.35, y - blobR * 0.35, blobR * 0.28, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(255,255,255,.7)";
          ctx.fill();
        } else {
          const trail = 0.25 + e.s * 2.6;
          ctx.beginPath();
          ctx.arc(C, C, Math.max(rad, blobR), ang - trail, ang);
          ctx.strokeStyle = css(c, alpha);
          ctx.lineWidth = blobR * 2 * (1 - e.s * 0.55);
          ctx.lineCap = "round";
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(C, C, Math.max(rad, blobR) + blobR * 0.5, ang - trail * 0.6, ang);
          ctx.strokeStyle = `rgba(255,255,255,${0.25 * alpha})`;
          ctx.lineWidth = 1.5 * dpr;
          ctx.stroke();
        }
      }

      // splash rings
      L.rings = L.rings.filter((r) => now - r.t < 500);
      for (const r of L.rings) {
        const k = (now - r.t) / 500;
        const [x, y] = P(r.x, r.y);
        ctx.beginPath();
        ctx.arc(x, y, blobR * (1 + k * 2.2), 0, Math.PI * 2);
        ctx.strokeStyle = css(r.c, 0.7 * (1 - k));
        ctx.lineWidth = 3 * dpr * (1 - k);
        ctx.stroke();
      }

      // the tool in hand: palette knife while stirring, else the loaded brush (mouse hover)
      const ptr = L.pointer;
      if (ptr && ptr.over && !off) {
        const [x, y] = P(ptr.x, ptr.y);
        const knifeOut = L.down?.moved || now < L.stirringUntil;
        if (knifeOut) drawKnife(ctx, x, y, L.knife, dpr);
        else if (ptr.mouse || L.down) drawBrush(ctx, x, y, br, dpr);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const toLocal = (e: React.PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const R = rect.width * 0.47;
    return { x: (e.clientX - rect.left - rect.width / 2) / R, y: (e.clientY - rect.top - rect.height / 2) / R, px: e.clientX, py: e.clientY };
  };

  return (
    <div className="relative w-full max-w-[300px]">
      <canvas
        ref={canvasRef}
        className={`block aspect-square w-full touch-none select-none rounded-full ${disabled ? "opacity-80" : "cursor-none"} ${glow ? "crs-glow" : ""}`}
        aria-label={`물감 팔레트 — ${disabled ? "제출함" : "누르면 붓의 물감을 떨어뜨리고, 문지르면 섞여요"}`}
        role="img"
        onPointerDown={(e) => {
          if (props.current.disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = toLocal(e);
          const L = live.current;
          L.down = { x: p.x, y: p.y, px: p.px, py: p.py, moved: false, lastAng: Math.atan2(p.y, p.x), lastX: p.x, lastY: p.y };
          L.pointer = { x: p.x, y: p.y, over: true, mouse: e.pointerType === "mouse" };
        }}
        onPointerMove={(e) => {
          const p = toLocal(e);
          const L = live.current;
          L.pointer = { x: p.x, y: p.y, over: Math.hypot(p.x, p.y) < 1.15, mouse: e.pointerType === "mouse" };
          const dn = L.down;
          if (!dn || props.current.disabled) return;
          if (!dn.moved && Math.hypot(p.px - dn.px, p.py - dn.py) > 8) dn.moved = true;
          if (!dn.moved) return;
          const dx = p.x - dn.lastX;
          const dy = p.y - dn.lastY;
          const dist = Math.hypot(dx, dy);
          if (dist < 0.002) return;
          const ang = Math.atan2(p.y, p.x);
          let dAng = ang - dn.lastAng;
          if (dAng > Math.PI) dAng -= Math.PI * 2;
          if (dAng < -Math.PI) dAng += Math.PI * 2;
          L.knife = Math.atan2(dy, dx);
          dn.lastAng = ang;
          dn.lastX = p.x;
          dn.lastY = p.y;
          if (Math.hypot(p.x, p.y) < 1.05) stirRef.current(dist / STIR_PER_BLOB, Math.hypot(p.x, p.y) > 0.12 ? dAng : 0);
        }}
        onPointerUp={(e) => {
          const L = live.current;
          const dn = L.down;
          L.down = null;
          if (e.pointerType !== "mouse" && L.pointer) L.pointer.over = false;
          if (!dn || dn.moved || props.current.disabled) return;
          const { brush: br } = props.current;
          if (br === null) {
            props.current.onNoBrush();
            return;
          }
          // land inside the pool area
          let { x, y } = dn;
          const r = Math.hypot(x, y);
          if (r > 1.05) return;
          if (r > POOL_MAX) {
            x *= POOL_MAX / r;
            y *= POOL_MAX / r;
          }
          L.rings.push({ x, y, t: performance.now(), c: PAINT_RGB[br] });
          props.current.onDab(x, y);
        }}
        onPointerCancel={() => {
          live.current.down = null;
        }}
        onPointerLeave={(e) => {
          if (live.current.pointer && e.pointerType === "mouse") live.current.pointer.over = false;
        }}
      />
      {/* stir hint: a circling hand until the player has stirred once */}
      {!disabled && pending > 0 && !stirred && (
        <span className="crs-orbit pointer-events-none absolute left-1/2 top-1/2 text-3xl" aria-hidden>
          👆
        </span>
      )}
      <style>{`@keyframes crs-orbit { from { transform: rotate(0deg) translateX(58px) rotate(0deg) } to { transform: rotate(360deg) translateX(58px) rotate(-360deg) } } .crs-orbit { margin: -18px 0 0 -14px; animation: crs-orbit 1.6s linear infinite } @media (prefers-reduced-motion: reduce) { .crs-orbit { animation: none } }`}</style>
    </div>
  );
}

function drawBrush(ctx: CanvasRenderingContext2D, x: number, y: number, p: number | null, dpr: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.75);
  const s = dpr;
  // bristle tip at the pointer, handle up-right
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(10 * s, -6 * s, 18 * s, -5 * s);
  ctx.lineTo(18 * s, 5 * s);
  ctx.quadraticCurveTo(10 * s, 6 * s, 0, 0);
  ctx.fillStyle = p === null ? "#d6c7a8" : PAINTS[p].hex;
  ctx.strokeStyle = "rgba(0,0,0,.45)";
  ctx.lineWidth = s;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#c9ccd1";
  ctx.fillRect(18 * s, -5 * s, 8 * s, 10 * s);
  ctx.strokeRect(18 * s, -5 * s, 8 * s, 10 * s);
  ctx.beginPath();
  ctx.roundRect(26 * s, -3.5 * s, 40 * s, 7 * s, 3.5 * s);
  ctx.fillStyle = "#b7793f";
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawKnife(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, dpr: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading + Math.PI * 0.85);
  const s = dpr;
  // flexible steel blade (tip at the pointer)
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(14 * s, -9 * s, 28 * s, -4 * s);
  ctx.lineTo(28 * s, 3 * s);
  ctx.quadraticCurveTo(14 * s, 6 * s, 0, 0);
  const g = ctx.createLinearGradient(0, -8 * s, 0, 6 * s);
  g.addColorStop(0, "#f8fafc");
  g.addColorStop(1, "#94a3b8");
  ctx.fillStyle = g;
  ctx.strokeStyle = "rgba(0,0,0,.45)";
  ctx.lineWidth = s;
  ctx.fill();
  ctx.stroke();
  // crank + handle
  ctx.beginPath();
  ctx.moveTo(28 * s, 0);
  ctx.lineTo(36 * s, -6 * s);
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 2.5 * s;
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(35 * s, -10 * s, 34 * s, 8 * s, 4 * s);
  ctx.fillStyle = "#8b5a2b";
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.45)";
  ctx.lineWidth = s;
  ctx.stroke();
  ctx.restore();
}
