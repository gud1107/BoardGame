"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type Ref } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  CLEAN_BONUS,
  computeRankings,
  crossCount,
  crossings,
  freeRopes,
  holeCount,
  holeXY,
  LEN_NAMES,
  LEN_SPANS,
  lastResult,
  pendingSeats,
  pinnedRopes,
  placePoints,
  replay,
  span2,
  starTimeMs,
  targetsFor,
  applyMove,
  type Board,
  type EngineAction,
  type GameState,
  type Layout,
  type Move,
  type ResultRow,
  type Seat,
} from "./engine";
import { hintMove } from "./bot";
import { getRopeUntangleSound, ropeIntensity, ropeSoundCuesFor } from "./ropeUntangleSound";

export interface LiveProgress {
  stage: number;
  left: number;
  count: number;
}

export interface RopeUntangleBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  /** seats a bot plays (their submission arrives early with a simulated time) */
  botSeats: ReadonlySet<Seat>;
  deadlineMs: number | null;
  /** when this round opened on this device */
  roundStartMs: number | null;
  nowMs: number;
  progress: Record<Seat, LiveProgress>;
  onAction: (action: EngineAction) => void;
  onProgress: (p: LiveProgress) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#BBBBBB"];

/** Rope colours — each rope also carries a letter on its knobs, so colour is never the only cue. */
export const ROPE_COLORS = ["#e63946", "#f4a261", "#ffd23f", "#2a9d8f", "#3a86ff", "#9b5de5", "#f15bb5", "#8ac926", "#f1f5f9", "#a47148"];
export const ROPE_MARKS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

const PANEL = "rounded-2xl border border-white/10 bg-[#241b14]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/85";

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

/** how far each rope length reaches, in words */
export const LEN_REACH: Record<number, string> = {
  1: "바로 옆이나 대각선 한 칸",
  2: "두 칸(또는 두 칸 가고 옆으로 한 칸)",
  3: "대각선 두 칸이나 세 칸(또는 세 칸 가고 옆으로 한 칸)",
};

/** how long one rope end takes to fly to its new hole */
const MOVE_MS = 240;

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}초`;
const starText = (n: number) => (n > 0 ? "⭐".repeat(n) : "—");

/** Where two crossing ropes meet (or the peg one lies over). */
function meetPoint(b: Pick<Board, "cols">, p: readonly [number, number], q: readonly [number, number]): [number, number] {
  const [x1, y1] = holeXY(b, p[0]);
  const [x2, y2] = holeXY(b, p[1]);
  const [x3, y3] = holeXY(b, q[0]);
  const [x4, y4] = holeXY(b, q[1]);
  const d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (d !== 0) {
    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / d;
    return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
  }
  // collinear — the shared stretch's middle
  const xs = [x1, x2, x3, x4].sort((a, b) => a - b);
  const ys = [y1, y2, y3, y4].sort((a, b) => a - b);
  return [(xs[1] + xs[2]) / 2, (ys[1] + ys[2]) / 2];
}

// ───────────────────────── the pegboard ─────────────────────────

/** A one-shot board effect (CSS-animated, removed after it plays). */
export interface BoardFx {
  id: number;
  kind: "land" | "untie" | "snag" | "freed" | "solved";
  x: number;
  y: number;
  rope?: number;
}

/** A rope end flying from one spot to another (`t` 0 → 1). */
export interface MoveAnim {
  rope: number;
  end: number;
  from: [number, number];
  to: [number, number];
  t: number;
}

interface RopeSvgProps {
  board: Board;
  layout: Layout;
  className?: string;
  label: string;
  /** interactive bits (my own board only) */
  sel?: { rope: number; end: number } | null;
  targets?: number[];
  drag?: { x: number; y: number } | null;
  hint?: Move | null;
  shake?: { rope: number; k: number } | null;
  anim?: MoveAnim | null;
  fx?: BoardFx[];
  /** hole-first picking: the chosen empty hole and the knobs that can reach it */
  pick?: { hole: number; ends: { rope: number; end: number }[] } | null;
  onPointerDown?: (e: ReactPointerEvent<SVGSVGElement>) => void;
  onPointerMove?: (e: ReactPointerEvent<SVGSVGElement>) => void;
  onPointerUp?: (e: ReactPointerEvent<SVGSVGElement>) => void;
  svgRef?: Ref<SVGSVGElement>;
}

/** rope thickness in hole units */
const ROPE_W = 0.17;
const easeOut = (t: number) => 1 - (1 - t) ** 3;

const FX_CSS = `
.ru-fx{transform-box:fill-box;transform-origin:center;pointer-events:none}
.ru-ring{animation:ru-ring .5s cubic-bezier(.2,.7,.3,1) forwards}
.ru-ring2{animation:ru-ring .7s cubic-bezier(.2,.7,.3,1) .08s forwards;opacity:0}
.ru-part{animation:ru-part .6s cubic-bezier(.15,.75,.35,1) forwards}
.ru-conf{animation:ru-part 1.25s cubic-bezier(.1,.7,.4,1) forwards}
.ru-snag{animation:ru-snag .55s ease-out 2}
.ru-glow{animation:ru-glow .9s ease-out forwards}
.ru-pop{animation:ru-pop .28s ease-out forwards}
.ru-shake{animation:ru-shake .38s ease-in-out}
.ru-spark{animation:ru-spark .7s ease-out forwards}
@keyframes ru-ring{0%{transform:scale(.5);opacity:.95}100%{transform:scale(2.7);opacity:0}}
@keyframes ru-part{0%{transform:translate(0,0) scale(1);opacity:1}100%{transform:translate(var(--dx),var(--dy)) scale(.25);opacity:0}}
@keyframes ru-snag{0%{transform:scale(.7);opacity:1}100%{transform:scale(1.9);opacity:0}}
@keyframes ru-glow{0%{opacity:.95}100%{opacity:0}}
@keyframes ru-pop{0%{transform:scale(1)}45%{transform:scale(1.28)}100%{transform:scale(1.14)}}
@keyframes ru-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(.08px)}40%{transform:translateX(-.08px)}60%{transform:translateX(.05px)}80%{transform:translateX(-.03px)}}
@keyframes ru-spark{0%{transform:translateY(0) scale(.4);opacity:0}25%{opacity:1;transform:translateY(-.1px) scale(1.1)}100%{transform:translateY(-.42px) scale(.8);opacity:0}}
`;

const vars = (dx: number, dy: number) => ({ "--dx": `${dx.toFixed(3)}px`, "--dy": `${dy.toFixed(3)}px` }) as CSSProperties;

/** One rope drawn along its own axis, so the twisted-strand texture and the cylinder shading follow the rope. */
function RopeBody({ x1, y1, x2, y2, color, glow }: { x1: number; y1: number; x2: number; y2: number; color: string; glow?: string | null }) {
  const len = Math.max(0.001, Math.hypot(x2 - x1, y2 - y1));
  const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const W = ROPE_W;
  return (
    <g transform={`translate(${x1} ${y1}) rotate(${ang})`}>
      {glow && <rect x={-0.07} y={-W / 2 - 0.07} width={len + 0.14} height={W + 0.14} rx={W / 2 + 0.07} fill={glow} fillOpacity={0.42} />}
      <rect x={-0.015} y={-W / 2 - 0.015} width={len + 0.03} height={W + 0.03} rx={W / 2 + 0.015} fill="#1a0f08" fillOpacity={0.6} />
      <rect x={0} y={-W / 2} width={len} height={W} rx={W / 2} fill={color} />
      <rect x={0} y={-W / 2} width={len} height={W} rx={W / 2} fill="url(#ru-twist)" />
      <rect x={0} y={-W / 2} width={len} height={W} rx={W / 2} fill="url(#ru-tube)" />
    </g>
  );
}

export function RopeSvg({ board: b, layout: l, className, label, sel, targets, drag, hint, shake, anim, fx, pick, onPointerDown, onPointerMove, onPointerUp, svgRef }: RopeSvgProps) {
  const pad = 0.75;
  const w = b.cols - 1 + pad * 2;
  const h = b.rows - 1 + pad * 2;
  const pinned = pinnedRopes(b, l);
  const free = freeRopes(b, l);
  const flying = anim && anim.t < 1 ? anim.rope : -1;
  // a rope in flight shows its crossings once it lands
  const meets = crossings(b, l)
    .filter(([lo, hi]) => lo !== flying && hi !== flying)
    .map(([lo, hi]) => meetPoint(b, l.ends[lo], l.ends[hi]));
  const occ = new Set<number>();
  l.ends.forEach((e) => {
    occ.add(e[0]);
    occ.add(e[1]);
  });
  const targetSet = new Set(targets ?? []);
  const pos = (rope: number, end: number): [number, number] => {
    if (drag && sel && sel.rope === rope && sel.end === end) return [drag.x, drag.y];
    if (anim && anim.t < 1 && anim.rope === rope && anim.end === end) {
      const e = easeOut(anim.t);
      return [anim.from[0] + (anim.to[0] - anim.from[0]) * e, anim.from[1] + (anim.to[1] - anim.from[1]) * e];
    }
    return holeXY(b, l.ends[rope][end]) as [number, number];
  };
  const interactive = !!onPointerDown;
  const marked = (rope: number) => ROPE_MARKS[rope % ROPE_MARKS.length];
  const darkText = (rope: number) => rope % ROPE_COLORS.length === 8 || rope % ROPE_COLORS.length === 2;
  // knobs are drawn last (over every rope) so a letter is never covered; the lifted end on the very top
  const knobOrder: { rope: number; end: number }[] = [];
  for (const rope of l.order) for (const end of [0, 1]) knobOrder.push({ rope, end });
  const isUp = (k: { rope: number; end: number }) => (sel && sel.rope === k.rope && sel.end === k.end) || (anim && anim.t < 1 && anim.rope === k.rope && anim.end === k.end);
  knobOrder.sort((a, c) => Number(!!isUp(a)) - Number(!!isUp(c)));
  return (
    <svg
      ref={svgRef}
      viewBox={`${-pad} ${-pad} ${w} ${h}`}
      className={`${className ?? ""} select-none ${interactive ? "touch-none" : ""}`}
      role="img"
      aria-label={label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <style>{FX_CSS}</style>
      <defs>
        <clipPath id="ru-clip">
          <rect x={-pad + 0.08} y={-pad + 0.08} width={w - 0.16} height={h - 0.16} rx={0.35} />
        </clipPath>
        <linearGradient id="ru-wood" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d9a86e" />
          <stop offset="0.55" stopColor="#b9814b" />
          <stop offset="1" stopColor="#8a592e" />
        </linearGradient>
        <radialGradient id="ru-vignette" cx="0.5" cy="0.45" r="0.75">
          <stop offset="0.6" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.28" />
        </radialGradient>
        <radialGradient id="ru-knob" cx="0.35" cy="0.3" r="0.75">
          <stop offset="0" stopColor="#fff" stopOpacity="0.75" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.08" />
          <stop offset="1" stopColor="#000" stopOpacity="0.28" />
        </radialGradient>
        <linearGradient id="ru-tube" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.4" />
          <stop offset="0.22" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="0.42" stopColor="#fff" stopOpacity="0.06" />
          <stop offset="0.78" stopColor="#000" stopOpacity="0.12" />
          <stop offset="1" stopColor="#000" stopOpacity="0.5" />
        </linearGradient>
        {/* braided strands: diagonal dark grooves with a thin light edge */}
        <pattern id="ru-twist" patternUnits="userSpaceOnUse" width={0.13} height={ROPE_W}>
          <path d={`M -0.04 ${ROPE_W} L 0.09 0 M 0.09 ${ROPE_W} L 0.22 0`} stroke="#000" strokeOpacity={0.32} strokeWidth={0.034} />
          <path d={`M -0.015 ${ROPE_W} L 0.115 0 M 0.115 ${ROPE_W} L 0.245 0`} stroke="#fff" strokeOpacity={0.18} strokeWidth={0.014} />
        </pattern>
      </defs>
      <rect x={-pad + 0.08} y={-pad + 0.08} width={w - 0.16} height={h - 0.16} rx={0.35} fill="url(#ru-wood)" stroke="#5b3a1e" strokeWidth={0.06} />
      {Array.from({ length: 7 }, (_, i) => (
        <path key={i} d={`M ${-pad + 0.2} ${-pad + 0.35 + (i * h) / 7} q ${w / 3} 0.12 ${w - 0.4} -0.05`} stroke="#6b4020" strokeOpacity={0.16} strokeWidth={0.025} fill="none" />
      ))}
      <rect x={-pad + 0.08} y={-pad + 0.08} width={w - 0.16} height={h - 0.16} rx={0.35} fill="url(#ru-vignette)" />
      {/* holes */}
      {Array.from({ length: holeCount(b) }, (_, hole) => {
        const [x, y] = holeXY(b, hole);
        return (
          <g key={hole}>
            <circle cx={x} cy={y} r={0.125} fill="#e3b986" fillOpacity={0.35} />
            <circle cx={x} cy={y} r={0.1} fill="#3b2414" />
            <circle cx={x} cy={y + 0.02} r={0.065} fill="#140b05" />
            {targetSet.has(hole) && (
              <circle data-target="" cx={x} cy={y} r={0.3} fill="#4ade80" fillOpacity={0.22} stroke="#bbf7d0" strokeWidth={0.04} strokeDasharray="0.09 0.06">
                <animate attributeName="r" values="0.26;0.32;0.26" dur="1.2s" repeatCount="indefinite" />
              </circle>
            )}
            {pick && pick.hole === hole && (
              <circle cx={x} cy={y} r={0.3} fill="#fde047" fillOpacity={0.25} stroke="#fde047" strokeWidth={0.05}>
                <animate attributeName="r" values="0.26;0.33;0.26" dur="0.9s" repeatCount="indefinite" />
              </circle>
            )}
            {hint && hint.to === hole && <circle cx={x} cy={y} r={0.36} fill="none" stroke="#fde047" strokeWidth={0.06} strokeDasharray="0.12 0.06" />}
          </g>
        );
      })}
      {/* reach band: a taut rope keeps its length, so the lifted end can only land this far from the pinned end */}
      {interactive && sel && (() => {
        const anchorHole = l.ends[sel.rope][sel.end === 0 ? 1 : 0];
        const [ax, ay] = holeXY(b, anchorHole);
        const spans = LEN_SPANS[b.lens[sel.rope]];
        const rMin = Math.sqrt(Math.min(...spans));
        const rMax = Math.sqrt(Math.max(...spans));
        const color = ROPE_COLORS[sel.rope % ROPE_COLORS.length];
        return (
          <g style={{ pointerEvents: "none" }} clipPath="url(#ru-clip)">
            <circle cx={ax} cy={ay} r={(rMin + rMax) / 2} fill="none" stroke={color} strokeOpacity={0.2} strokeWidth={rMax - rMin + 0.3} />
            <circle cx={ax} cy={ay} r={rMin - 0.15} fill="none" stroke="#fff" strokeOpacity={0.5} strokeWidth={0.025} strokeDasharray="0.07 0.07" />
            <circle cx={ax} cy={ay} r={rMax + 0.15} fill="none" stroke="#fff" strokeOpacity={0.5} strokeWidth={0.025} strokeDasharray="0.07 0.07" />
          </g>
        );
      })()}
      {/* rope shadows, then ropes, bottom → top */}
      {l.order.map((rope, layer) => {
        const [x1, y1] = pos(rope, 0);
        const [x2, y2] = pos(rope, 1);
        const up = rope === flying ? 0.14 * Math.sin(Math.PI * (anim?.t ?? 0)) + 0.06 : sel?.rope === rope ? 0.09 : 0;
        const lift = 0.045 + layer * 0.012 + up;
        return <line key={rope} x1={x1 + lift} y1={y1 + lift * 1.4} x2={x2 + lift} y2={y2 + lift * 1.4} stroke="#000" strokeOpacity={0.3 - Math.min(0.12, up)} strokeWidth={ROPE_W + 0.03 + up * 0.4} strokeLinecap="round" />;
      })}
      {l.order.map((rope) => {
        const [x1, y1] = pos(rope, 0);
        const [x2, y2] = pos(rope, 1);
        const glow = sel?.rope === rope || rope === flying ? "#fff7d6" : free.has(rope) ? "#86efac" : null;
        return (
          <g key={rope} opacity={pinned.has(rope) && interactive ? 0.9 : 1}>
            <RopeBody x1={x1} y1={y1} x2={x2} y2={y2} color={ROPE_COLORS[rope % ROPE_COLORS.length]} glow={glow} />
          </g>
        );
      })}
      {/* "freed" glow sweeps along a rope that just came loose */}
      {fx
        ?.filter((f) => f.kind === "freed" && f.rope !== undefined)
        .map((f) => {
          const [x1, y1] = pos(f.rope!, 0);
          const [x2, y2] = pos(f.rope!, 1);
          return <line key={f.id} className="ru-glow" x1={x1} y1={y1} x2={x2} y2={y2} stroke="#d9f99d" strokeWidth={0.36} strokeLinecap="round" style={{ pointerEvents: "none", mixBlendMode: "screen" }} />;
        })}
      {/* crossing marks (between two rope bodies) */}
      {meets.map(([x, y], i) => {
        const onKnob = Number.isInteger(x) && Number.isInteger(y) && occ.has(y * b.cols + x);
        if (onKnob) return null; // drawn as a ring around the knob below
        return (
          <g key={i} style={{ pointerEvents: "none" }}>
            <circle cx={x} cy={y} r={0.105} fill="#7f1d1d" fillOpacity={0.7} stroke="#fecaca" strokeWidth={0.028} />
            <path d={`M ${x - 0.045} ${y - 0.045} L ${x + 0.045} ${y + 0.045} M ${x + 0.045} ${y - 0.045} L ${x - 0.045} ${y + 0.045}`} stroke="#fff" strokeWidth={0.025} strokeLinecap="round" />
          </g>
        );
      })}
      {/* knobs — always on top, letters readable */}
      {knobOrder.map(({ rope, end }) => {
        const [x, y] = pos(rope, end);
        const selected = sel?.rope === rope && sel.end === end;
        const hinted = hint && hint.rope === rope && hint.end === end;
        const isPinned = pinned.has(rope);
        const canLift = interactive && !isPinned;
        const color = ROPE_COLORS[rope % ROPE_COLORS.length];
        const shaking = shake?.rope === rope;
        return (
          <g key={`${rope}-${end}-${shaking ? shake.k : 0}`} className={shaking ? "ru-fx ru-shake" : undefined}>
            <circle cx={x + 0.035} cy={y + 0.055} r={0.205} fill="#000" fillOpacity={0.35} />
            {canLift && <circle cx={x} cy={y} r={0.275} fill="none" stroke={selected ? "#fde68a" : "#fff"} strokeOpacity={selected ? 1 : 0.55} strokeWidth={selected ? 0.05 : 0.035} />}
            {hinted && <circle cx={x} cy={y} r={0.34} fill="none" stroke="#fde047" strokeWidth={0.06} />}
            {pick?.ends.some((e) => e.rope === rope && e.end === end) && (
              <circle cx={x} cy={y} r={0.3} fill="none" stroke="#fde047" strokeWidth={0.06} strokeDasharray="0.1 0.05">
                <animate attributeName="stroke-opacity" values="1;0.35;1" dur="0.9s" repeatCount="indefinite" />
              </circle>
            )}
            <g className={selected ? "ru-fx ru-pop" : undefined}>
              <circle cx={x} cy={y} r={0.205} fill={color} stroke="#24150a" strokeWidth={0.032} />
              <circle cx={x} cy={y} r={0.205} fill="url(#ru-knob)" />
              <circle cx={x} cy={y} r={0.145} fill="none" stroke="#000" strokeOpacity={0.18} strokeWidth={0.018} />
              <text
                x={x}
                y={y + 0.072}
                textAnchor="middle"
                fontSize={0.2}
                fontWeight={900}
                fill={darkText(rope) ? "#1f2937" : "#fff"}
                stroke={darkText(rope) ? "#fff" : "#1f2937"}
                strokeOpacity={0.55}
                strokeWidth={0.03}
                paintOrder="stroke"
                style={{ pointerEvents: "none" }}
              >
                {marked(rope)}
              </text>
            </g>
            {interactive && sel && sel.rope === rope && sel.end !== end && (
              <g style={{ pointerEvents: "none" }}>
                <circle cx={x - 0.19} cy={y - 0.17} r={0.09} fill="#fef3c7" stroke="#92400e" strokeWidth={0.02} />
                <text x={x - 0.19} y={y - 0.135} textAnchor="middle" fontSize={0.1}>
                  📌
                </text>
              </g>
            )}
            {isPinned && interactive && (
              <g style={{ pointerEvents: "none" }}>
                <circle cx={x + 0.19} cy={y - 0.17} r={0.085} fill="#1f1308" fillOpacity={0.85} />
                <text x={x + 0.19} y={y - 0.135} textAnchor="middle" fontSize={0.1}>
                  🔒
                </text>
              </g>
            )}
          </g>
        );
      })}
      {/* a rope lying over a knob: ring the knob instead of hiding its letter */}
      {meets.map(([x, y], i) =>
        Number.isInteger(x) && Number.isInteger(y) && occ.has(y * b.cols + x) ? (
          <circle key={`r${i}`} cx={x} cy={y} r={0.29} fill="none" stroke="#f87171" strokeWidth={0.05} strokeDasharray="0.08 0.05" style={{ pointerEvents: "none" }} />
        ) : null,
      )}
      {/* one-shot effects */}
      {fx?.map((f) => {
        if (f.kind === "land")
          return (
            <g key={f.id} style={{ pointerEvents: "none" }}>
              <circle className="ru-fx ru-ring" cx={f.x} cy={f.y} r={0.2} fill="none" stroke="#fff8e1" strokeWidth={0.04} />
              {Array.from({ length: 7 }, (_, i) => {
                const a = (i / 7) * Math.PI * 2 + 0.4;
                return <circle key={i} className="ru-fx ru-part" cx={f.x} cy={f.y} r={0.035} fill="#f3d9b1" style={vars(Math.cos(a) * 0.38, Math.sin(a) * 0.3 + 0.05)} />;
              })}
            </g>
          );
        if (f.kind === "untie")
          return (
            <g key={f.id} style={{ pointerEvents: "none" }}>
              <circle className="ru-fx ru-ring" cx={f.x} cy={f.y} r={0.16} fill="#4ade80" fillOpacity={0.25} stroke="#bbf7d0" strokeWidth={0.04} />
              <circle className="ru-fx ru-ring2" cx={f.x} cy={f.y} r={0.16} fill="none" stroke="#fde68a" strokeWidth={0.025} />
              {Array.from({ length: 8 }, (_, i) => {
                const a = (i / 8) * Math.PI * 2;
                return <circle key={i} className="ru-fx ru-part" cx={f.x} cy={f.y} r={i % 2 ? 0.03 : 0.045} fill={i % 2 ? "#fde68a" : "#bbf7d0"} style={vars(Math.cos(a) * 0.48, Math.sin(a) * 0.48)} />;
              })}
              <text className="ru-fx ru-spark" x={f.x} y={f.y - 0.12} textAnchor="middle" fontSize={0.22}>
                ✨
              </text>
            </g>
          );
        if (f.kind === "snag")
          return <circle key={f.id} className="ru-fx ru-snag" cx={f.x} cy={f.y} r={0.17} fill="#ef4444" fillOpacity={0.3} stroke="#f87171" strokeWidth={0.045} style={{ pointerEvents: "none" }} />;
        if (f.kind === "solved")
          return (
            <g key={f.id} style={{ pointerEvents: "none" }}>
              <circle className="ru-fx ru-ring" cx={f.x} cy={f.y} r={0.5} fill="none" stroke="#fde68a" strokeWidth={0.06} />
              {Array.from({ length: 30 }, (_, i) => {
                const a = (i / 30) * Math.PI * 2 + (i % 3) * 0.2;
                const d = 1.2 + (i % 5) * 0.35;
                return (
                  <rect
                    key={i}
                    className="ru-fx ru-conf"
                    x={f.x - 0.05}
                    y={f.y - 0.03}
                    width={0.1}
                    height={0.06}
                    rx={0.015}
                    fill={ROPE_COLORS[i % ROPE_COLORS.length]}
                    transform={`rotate(${(i * 47) % 360} ${f.x} ${f.y})`}
                    style={vars(Math.cos(a) * d, Math.sin(a) * d)}
                  />
                );
              })}
            </g>
          );
        return null;
      })}
    </svg>
  );
}

// ───────────────────────── my solving pane ─────────────────────────

function SolvePane({
  v,
  me,
  solo,
  roundStartMs,
  deadlineMs,
  nowMs,
  onAction,
  onProgress,
}: {
  v: GameState;
  me: Seat;
  solo: boolean;
  roundStartMs: number | null;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (a: EngineAction) => void;
  onProgress: (p: LiveProgress) => void;
}) {
  const sound = getRopeUntangleSound;
  const p = v.puzzle;
  const sub = v.subs[me];
  const [mountedAt] = useState(() => Date.now());
  const [moves, setMoves] = useState<Move[]>([]);
  const [sel, setSel] = useState<{ rope: number; end: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [hint, setHint] = useState<Move | null>(null);
  const [hints, setHints] = useState(0);
  const [pick, setPick] = useState<{ hole: number; ends: { rope: number; end: number }[] } | null>(null);
  const [anim, setAnim] = useState<(Omit<MoveAnim, "t"> & { k: number; t0: number }) | null>(null);
  const [tick, setTick] = useState<{ k: number; t: number }>({ k: 0, t: 0 });
  const [fx, setFx] = useState<BoardFx[]>([]);
  const fxIdRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const [shake, setShake] = useState<{ rope: number; k: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const downRef = useRef<{ x: number; y: number; moved: boolean; fresh: boolean } | null>(null);
  const sentRef = useRef(false);
  const [sent, setSent] = useState(false);

  const layout = useMemo(() => replay(p, p.start, moves) ?? p.start, [p, moves]);
  const left = crossCount(p, layout);
  const locked = !!sub || sent;
  const pinned = pinnedRopes(p, layout);
  const targets = sel && !locked ? targetsFor(p, layout, sel.rope, sel.end) : [];
  const start = roundStartMs ?? mountedAt;

  function submit(list: Move[], ms: number) {
    if (sentRef.current || sub) return;
    sentRef.current = true;
    onAction({ type: "SUBMIT", seat: me, stage: v.stage, moves: list, ms: Math.max(0, Math.round(ms)) });
  }

  // time's nearly up: hand in what I have (a board I never touched stays idle)
  useEffect(() => {
    if (locked || !deadlineMs || moves.length === 0) return;
    if (nowMs >= deadlineMs - 800) submit(moves, nowMs - start);
  });

  // the flying rope end: one rAF loop per move
  useEffect(() => {
    if (!anim) return;
    let raf = 0;
    const step = () => {
      const t = (performance.now() - anim.t0) / MOVE_MS;
      if (t >= 1) {
        setAnim(null);
        return;
      }
      setTick({ k: anim.k, t });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [anim]);
  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, []);
  function later(ms: number, fn: () => void) {
    timersRef.current.push(window.setTimeout(fn, ms));
  }
  function spawn(items: Omit<BoardFx, "id">[], life = 1300) {
    const made = items.map((it) => ({ ...it, id: ++fxIdRef.current }));
    setFx((prev) => [...prev, ...made]);
    const ids = new Set(made.map((x) => x.id));
    later(life, () => setFx((prev) => prev.filter((x) => !ids.has(x.id))));
  }

  function doMove(m: Move) {
    if (sentRef.current) return;
    const pairKey = (a: number, c: number) => (a < c ? `${a}-${c}` : `${c}-${a}`);
    const meetsOf = (l: Layout) => new Map(crossings(p, l).map(([lo, hi]) => [pairKey(lo, hi), meetPoint(p, l.ends[lo], l.ends[hi])] as const));
    const beforeMeets = meetsOf(layout);
    const freeBefore = freeRopes(p, layout);
    const next = applyMove(layout, m);
    const afterMeets = meetsOf(next);
    const freeAfter = freeRopes(p, next);
    const after = afterMeets.size;
    const list = [...moves, m];
    const from = drag ? ([drag.x, drag.y] as [number, number]) : (holeXY(p, layout.ends[m.rope][m.end]) as [number, number]);
    const to = holeXY(p, m.to) as [number, number];
    const k = ++fxIdRef.current;
    setMoves(list);
    setAnim({ rope: m.rope, end: m.end, from, to, k, t0: performance.now() });
    setSel(null);
    setPick(null);
    setDrag(null);
    setHint(null);
    setMsg(null);
    sound().play("swing");
    if (after === 0) submit(list, Date.now() - start);
    onProgress({ stage: v.stage, left: after, count: list.length });
    // landing: sound + effects where crossings came undone / appeared
    later(MOVE_MS, () => {
      const untied = [...beforeMeets].filter(([key]) => !afterMeets.has(key)).map(([, pt]) => pt);
      const snags = [...afterMeets].filter(([key]) => !beforeMeets.has(key)).map(([, pt]) => pt);
      const freed = [...freeAfter].filter((r) => !freeBefore.has(r));
      const items: Omit<BoardFx, "id">[] = [{ kind: "land", x: to[0], y: to[1] }];
      for (const [x, y] of untied) items.push({ kind: "untie", x, y });
      for (const [x, y] of snags) items.push({ kind: "snag", x, y });
      for (const r of freed) items.push({ kind: "freed", x: 0, y: 0, rope: r });
      if (after === 0) items.push({ kind: "solved", x: (p.cols - 1) / 2, y: (p.rows - 1) / 2 });
      spawn(items);
      sound().play("land");
      if (typeof navigator !== "undefined") navigator.vibrate?.(after === 0 ? [30, 40, 60] : 12);
      if (after === 0) {
        sound().play("solved");
        setSent(true);
      } else if (untied.length) {
        sound().play("untie");
        if (freed.length) later(140, () => sound().play("freed"));
      } else if (snags.length) sound().play("tighten");
    });
  }

  function toSvg(e: { clientX: number; clientY: number }): { x: number; y: number } | null {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const q = pt.matrixTransform(ctm.inverse());
    return { x: q.x, y: q.y };
  }
  function nearestHole(x: number, y: number, max = 0.42): number | null {
    let best: number | null = null;
    let bd = max * max;
    for (let hole = 0; hole < holeCount(p); hole++) {
      const [hx, hy] = holeXY(p, hole);
      const d = (hx - x) ** 2 + (hy - y) ** 2;
      if (d < bd) {
        bd = d;
        best = hole;
      }
    }
    return best;
  }

  function onDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (locked) return;
    const pt = toSvg(e);
    if (!pt) return;
    const hole = nearestHole(pt.x, pt.y);
    if (hole === null) {
      setSel(null);
      return;
    }
    // tap a highlighted hole → move there
    if (sel && targets.includes(hole)) {
      doMove({ rope: sel.rope, end: sel.end, to: hole });
      return;
    }
    const rope = layout.ends.findIndex((en) => en[0] === hole || en[1] === hole);
    // hole-first: a lit knob was tapped → it goes straight to the chosen hole
    if (pick && rope >= 0) {
      const end = layout.ends[rope][0] === hole ? 0 : 1;
      if (pick.ends.some((e) => e.rope === rope && e.end === end)) {
        doMove({ rope, end, to: pick.hole });
        return;
      }
      setPick(null);
    }
    if (rope < 0) {
      if (sel) {
        explainMiss(hole);
        return;
      }
      pickHole(hole);
      return;
    }
    if (pinned.has(rope)) {
      const over = crossings(p, layout)
        .filter(([lo]) => lo === rope)
        .map(([, hi]) => ROPE_MARKS[hi]);
      setShake({ rope, k: ++fxIdRef.current });
      setMsg(`🔒 ${ROPE_MARKS[rope]} 줄 위에 ${[...new Set(over)].join("·")} 줄이 덮여 있어요 — 위 줄부터 옮기세요`);
      sound().play("invalid");
      return;
    }
    const end = layout.ends[rope][0] === hole ? 0 : 1;
    const fresh = !(sel && sel.rope === rope && sel.end === end);
    setSel({ rope, end });
    setMsg(null);
    if (fresh) sound().play("lift");
    downRef.current = { x: pt.x, y: pt.y, moved: false, fresh };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function onMove(e: ReactPointerEvent<SVGSVGElement>) {
    const d = downRef.current;
    if (!d || !sel) return;
    const pt = toSvg(e);
    if (!pt) return;
    if (!d.moved && (pt.x - d.x) ** 2 + (pt.y - d.y) ** 2 < 0.04) return;
    d.moved = true;
    setDrag(pt);
  }
  function onUp(e: ReactPointerEvent<SVGSVGElement>) {
    const d = downRef.current;
    downRef.current = null;
    if (!d || !sel) return;
    if (!d.moved) {
      // second tap on the same knob puts it down
      if (!d.fresh) setSel(null);
      return;
    }
    const pt = toSvg(e);
    setDrag(null);
    const hole = pt ? nearestHole(pt.x, pt.y, 0.5) : null;
    if (hole !== null && targets.includes(hole)) doMove({ rope: sel.rope, end: sel.end, to: hole });
    else if (hole !== null && !layout.ends.some((en) => en.includes(hole))) explainMiss(hole);
  }

  /** Hole first: light every knob that can reach this empty hole (one → pick it right away). */
  function pickHole(hole: number) {
    const pinnedNow = pinnedRopes(p, layout);
    const ends: { rope: number; end: number }[] = [];
    layout.ends.forEach((_, rope) => {
      if (pinnedNow.has(rope)) return;
      for (const end of [0, 1]) if (targetsFor(p, layout, rope, end).includes(hole)) ends.push({ rope, end });
    });
    setHint(null);
    if (ends.length === 0) {
      setPick(null);
      setMsg("🕳️ 지금 이 구멍에 닿는 줄이 없어요 — 줄 길이가 안 맞거나, 닿는 줄이 위 줄에 눌려(🔒) 있어요");
      sound().play("invalid");
      return;
    }
    sound().play("lift");
    if (ends.length === 1) {
      setPick(null);
      setSel(ends[0]);
      setMsg(null);
      return;
    }
    setSel(null);
    setPick({ hole, ends });
    setMsg(null);
  }

  /** Why the lifted end can't go to that empty hole: too far or too close for this rope. */
  function explainMiss(hole: number) {
    if (!sel) return;
    const anchor = layout.ends[sel.rope][sel.end === 0 ? 1 : 0];
    const d2 = span2(p, anchor, hole);
    const spans = LEN_SPANS[p.lens[sel.rope]];
    const far = d2 > Math.max(...spans);
    const name = `${ROPE_MARKS[sel.rope]} 줄(${LEN_NAMES[p.lens[sel.rope]]})`;
    setMsg(
      far
        ? `📏 너무 멀어요 — ${name}은 📌 반대쪽 끝에서 ${LEN_REACH[p.lens[sel.rope]]}까지만 닿아요`
        : `📏 너무 가까워요 — 줄이 팽팽하게 걸려 있어서 ${name}은 📌 반대쪽 끝에서 ${LEN_REACH[p.lens[sel.rope]]} 떨어진 구멍에만 걸려요`,
    );
    setShake({ rope: sel.rope, k: ++fxIdRef.current });
    sound().play("invalid");
  }

  function undo() {
    if (locked || !moves.length) return;
    const list = moves.slice(0, -1);
    setMoves(list);
    setSel(null);
    setPick(null);
    setHint(null);
    sound().play("ui");
    onProgress({ stage: v.stage, left: crossCount(p, replay(p, p.start, list) ?? p.start), count: list.length });
  }
  function reset() {
    if (locked || !moves.length) return;
    setMoves([]);
    setSel(null);
    setPick(null);
    setHint(null);
    sound().play("ui");
    onProgress({ stage: v.stage, left: p.cross0, count: 0 });
  }
  function askHint() {
    if (locked) return;
    const m = hintMove(p, layout, p.par);
    setHint(m);
    setHints((n) => n + 1);
    setSel(m ? { rope: m.rope, end: m.end } : null);
    sound().play("ui");
  }

  const elapsed = Math.max(0, (sub ? sub.ms : nowMs - start) / 1000);
  const tierLabel = `${p.cols}×${p.rows} 못판 · 줄 ${p.lens.length}개`;
  return (
    <div className={PANEL}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-bold text-amber-100">
          🪢 {v.round}판 — {tierLabel}
        </span>
        <span className="flex items-center gap-1.5 tabular-nums">
          <b className={`rounded-md px-1.5 py-0.5 ${left === 0 ? "bg-emerald-500/30 text-emerald-100" : "bg-rose-500/25 text-rose-100"}`}>꼬임 {left}</b>
          <b className="rounded-md bg-white/10 px-1.5 py-0.5">
            {moves.length}수 <span className="font-normal text-white/60">/ 기준 {p.par}</span>
          </b>
          <b className="rounded-md bg-white/10 px-1.5 py-0.5">⏱ {elapsed.toFixed(1)}</b>
        </span>
      </div>
      <div className="relative mx-auto w-full max-w-[34rem]">
        <RopeSvg
          board={p}
          layout={sub?.moves.length ? (replay(p, p.start, sub.moves) ?? layout) : layout}
          label="내 못판"
          className="w-full"
          sel={locked ? null : sel}
          targets={targets}
          drag={drag}
          hint={hint}
          shake={shake}
          anim={anim ? { ...anim, t: tick.k === anim.k ? tick.t : 0 } : null}
          pick={locked ? null : pick}
          fx={fx}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          svgRef={svgRef}
        />
        {locked && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-2xl bg-black/70 px-4 py-2 text-center text-sm font-black shadow-xl">
            {sub?.solved || left === 0 ? (
              <>
                🎉 다 풀었어요! <span className="tabular-nums">{sub ? sec(sub.ms) : ""}</span>
                <span className="block text-[11px] font-semibold text-white/70">
                  {sub?.count ?? moves.length}수 (기준 {p.par}) {sub && sub.count <= p.par ? `· 💎 깔끔 +${CLEAN_BONUS}` : ""}
                </span>
              </>
            ) : (
              <>✋ 여기까지 제출 — 꼬임 {sub?.left ?? left}</>
            )}
            <span className="block text-[10px] font-normal text-white/55">다른 사람을 기다리는 중…</span>
          </div>
        )}
      </div>
      {msg ? (
        <p className="mt-1 rounded-lg bg-rose-500/15 px-2 py-1 text-center text-[11px] text-rose-100">{msg}</p>
      ) : pick && !locked ? (
        <p className="mt-1 rounded-lg bg-yellow-400/10 px-2 py-1 text-center text-[11px] text-yellow-50">
          🕳️ 이 구멍에 닿는 매듭 {pick.ends.length}개가 깜빡여요 ({[...new Set(pick.ends.map((e) => ROPE_MARKS[e.rope]))].join("·")} 줄) — 눌러서 바로 옮기기
        </p>
      ) : sel && !locked ? (
        <p className="mt-1 rounded-lg bg-amber-400/10 px-2 py-1 text-center text-[11px] text-amber-50">
          <b>
            {ROPE_MARKS[sel.rope]} 줄 · {LEN_NAMES[p.lens[sel.rope]]}
          </b>{" "}
          — 📌 반대쪽 끝은 그대로, 들어 올린 끝은 {LEN_REACH[p.lens[sel.rope]]} 거리의 빈 구멍(초록)으로.
          {targets.length === 0 ? " 이 끝은 지금 갈 곳이 없어요 — 📌 쪽 매듭을 잡아 보세요." : targetsFor(p, layout, sel.rope, sel.end === 0 ? 1 : 0).length > 0 ? " 반대쪽 매듭을 잡으면 다른 구멍이 열려요." : ""}
        </p>
      ) : null}
      {!locked && (
        <div className="mt-1.5 flex gap-1.5">
          <button onClick={undo} disabled={!moves.length} className="flex-1 rounded-xl border border-white/15 py-2 text-xs text-white/80 hover:border-white/35 disabled:opacity-40">
            ↩ 한 수 무르기
          </button>
          <button onClick={reset} disabled={!moves.length} className="flex-1 rounded-xl border border-white/15 py-2 text-xs text-white/80 hover:border-white/35 disabled:opacity-40">
            ↺ 처음부터
          </button>
          {solo && (
            <button onClick={askHint} className="flex-1 rounded-xl border border-amber-300/40 py-2 text-xs text-amber-100 hover:border-amber-200">
              💡 힌트{hints ? ` (${hints})` : ""}
            </button>
          )}
          {!solo && moves.length > 0 && (
            <button
              onClick={() => {
                setSent(true);
                submit(moves, Date.now() - start);
              }} className="flex-1 rounded-xl border border-white/15 py-2 text-xs text-white/70 hover:border-white/35" title="못 풀었어도 지금 상태로 제출 — 꼬임을 절반 이하로 줄였으면 1점">
              ✋ 여기까지
            </button>
          )}
        </div>
      )}
      <p className="mt-1 text-[10px] leading-snug text-white/55">
        흰 테두리 매듭 = 지금 들 수 있는 줄 · 🔒 = 위에 다른 줄이 덮여 있음 · 매듭을 끌어 초록 구멍에 놓거나, 눌러서 고른 뒤 구멍을 누르세요. 📌 반대쪽 끝은 그대로, 줄 길이만큼 떨어진 구멍으로만 · 빈 구멍을 먼저 누르면 거기 닿는 매듭이 깜빡여요 · 옮긴 줄은 맨 위로.
      </p>
    </div>
  );
}

// ───────────────────────── others / results ─────────────────────────

function RacePanel({ v, me, nameOf, botSeats, progress, elapsedMs }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; botSeats: ReadonlySet<Seat>; progress: Record<Seat, LiveProgress>; elapsedMs: number }) {
  if (v.seatCount < 2) return null;
  const p = v.puzzle;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🏁 이번 판 경주</span>
        <span className="font-normal text-white/55">빨리 풀수록 {PLACE_LABEL}</span>
      </div>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {Array.from({ length: v.seatCount }, (_, seat) => {
          const x = v.subs[seat];
          const isBot = botSeats.has(seat) && seat !== me;
          // a bot's answer arrives early — show it finishing at its own time
          const shownDone = x && (!isBot || elapsedMs >= x.ms);
          let status: string;
          let left: number;
          if (shownDone && x.solved) {
            status = `✔ ${sec(x.ms)} · ${x.count}수`;
            left = 0;
          } else if (shownDone) {
            status = `✋ 제출 · 꼬임 ${x.left}`;
            left = x.left;
          } else if (isBot && x) {
            const frac = Math.min(1, elapsedMs / Math.max(1, x.ms));
            left = Math.max(x.solved ? 1 : x.left, Math.round(p.cross0 * (1 - frac)));
            status = `🤔 푸는 중`;
          } else {
            const live = progress[seat];
            left = live && live.stage === v.stage ? live.left : p.cross0;
            status = live && live.stage === v.stage ? `🤔 ${live.count}수째` : "🤔 푸는 중";
          }
          const pct = p.cross0 ? Math.round(((p.cross0 - left) / p.cross0) * 100) : 100;
          return (
            <div key={seat} className={`rounded-lg px-2 py-1 text-[11px] ${seat === me ? "bg-amber-400/15" : "bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <SeatDot seat={seat} />
                  <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
                </span>
                <span className="shrink-0 tabular-nums text-white/80">{status}</span>
              </div>
              <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-white/10" aria-label={`풀린 정도 ${pct}%`}>
                <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${Math.max(0, pct)}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
const PLACE_LABEL = "5·4·3·2점";

function resultLine(r: ResultRow, par: number): string {
  if (!r.solved) return r.auto ? "⏱ 손 안 댐" : `꼬임 ${r.left} 남음${r.points ? " · 절반 이상 +1" : ""}`;
  return `${sec(r.ms)} · ${r.count}수${r.count <= par ? " 💎" : ""}`;
}

function RevealPanel({ v, me, nameOf, deadlineMs, nowMs }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; deadlineMs: number | null; nowMs: number }) {
  const res = lastResult(v);
  if (!res) return null;
  const rows = [...res.rows].sort((a, b) => (a.place || 99) - (b.place || 99) || a.left - b.left || a.seat - b.seat);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>
        <span>📋 {res.round}판 결과 — 기준 {res.par}수</span>
        {secLeft !== null && <span className="font-normal text-white/60">다음 판 {secLeft}초 뒤</span>}
      </div>
      <div className="flex flex-col gap-1">
        {rows.map((r) => (
          <div key={r.seat} className={`flex flex-wrap items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs ${r.seat === me ? "bg-amber-400/15" : "bg-black/25"}`}>
            <span className="flex items-center gap-1 font-bold">
              {r.place === 1 ? "🥇" : r.place === 2 ? "🥈" : r.place === 3 ? "🥉" : r.place ? `${r.place}.` : "·"} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
            </span>
            <span className="flex items-center gap-2 tabular-nums">
              <span className="text-white/75">{resultLine(r, res.par)}</span>
              <span>{starText(r.stars)}</span>
              <b className="rounded-md bg-white/10 px-1.5">+{r.points}</b>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ScorePanel({ v, me, nameOf }: { v: GameState; me: Seat; nameOf: (s: Seat) => string }) {
  if (v.seatCount < 2) return null;
  const ranks = computeRankings(v);
  return (
    <div className={PANEL}>
      <div className={H}>🏆 점수</div>
      <div className="flex flex-wrap gap-1.5">
        {ranks.map((r) => (
          <span key={r.seat} className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${r.seat === me ? "bg-amber-400/20" : "bg-black/25"}`}>
            <SeatDot seat={r.seat} />
            <span className="max-w-[6rem] truncate"><SeatName>{nameOf(r.seat)}</SeatName></span>
            <b className="tabular-nums">{r.score}점</b>
            <span className="text-white/60">⭐{v.stars[r.seat]}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  const maxStars = v.options.rounds * 3;
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>🏆 최종 결과 — {v.seatCount > 1 ? "가장 손 빠른 매듭장이" : "혼자 연습"}</div>
      <div className="flex flex-col gap-1">
        {ranks.map((r) => (
          <div key={r.seat} className={`rounded-lg px-2 py-1.5 ${r.seat === me ? "bg-amber-400/15" : "bg-black/25"}`}>
            <div className="flex items-center justify-between text-sm font-bold">
              <span className="flex items-center gap-1">
                {v.seatCount > 1 ? (r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`) : "🪢"} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
              </span>
              <span className="tabular-nums">{v.seatCount > 1 ? `${r.score}점 · ` : ""}⭐ {v.stars[r.seat]}/{maxStars}</span>
            </div>
            <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-white/70">
              {v.history.map((h) => {
                const row = h.rows[r.seat];
                return (
                  <span key={h.round} className="rounded bg-white/5 px-1">
                    {h.round}판 {row.solved ? `${sec(row.ms)}${row.count <= h.par ? "💎" : ""}` : "✕"}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {v.seatCount === 1 && (
        <p className="mt-1.5 text-center text-[11px] text-white/60">
          ⭐ = 풀기 · 기준 수 이하 · {`'4초 + 기준 수×3초'`} 안에. {v.stars[me] >= maxStars - 2 ? "매듭 장인이네요!" : "기준 수 💎를 노려 보세요."}
        </p>
      )}
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-amber-300/40 bg-amber-400/10 p-2.5 text-[12px] text-amber-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🪢 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          목표: <b>어떤 줄도 서로 겹치지 않게</b>. 빨간 ✕가 꼬인 자리예요 (다른 줄 매듭 위를 지나가도 꼬임).
        </li>
        <li>
          <b>위에 아무 줄도 안 덮인 줄</b>만 들 수 있어요(흰 테두리). 매듭 하나를 빈 구멍으로 옮기면 그 줄은 <b>맨 위</b>로 올라가요.
        </li>
        <li>
          줄은 <b>팽팽하게</b> 걸려 있어서 길이가 그대로예요({Object.values(LEN_NAMES).join(" · ")}). 매듭을 집으면 📌 반대쪽 끝을 중심으로 <b>닿는 띠</b>가 보이고, 그 위의 빈 구멍(초록)으로만 옮길 수 있어요. 갈 곳이 마땅치 않으면 반대쪽 매듭을 잡아 보세요. 거꾸로 <b>빈 구멍을 먼저 눌러도</b> 돼요 — 거기 닿는 매듭이 깜빡여요.
        </li>
        <li>모두 같은 판을 동시에 풀어요. 빨리 풀수록 {PLACE_LABEL}, 기준 수 이하로 풀면 💎 +{CLEAN_BONUS}.</li>
      </ul>
    </div>
  );
}

// ───────────────────────── root ─────────────────────────

export default function RopeUntangleBoard({ state: v, viewerSeat: me, names, botSeats, deadlineMs, roundStartMs, nowMs, progress, onAction, onProgress, onGameEnd, onRulebook }: RopeUntangleBoardProps) {
  const sound = getRopeUntangleSound;
  useSoundCues(v, sound, ropeSoundCuesFor(me));
  useSuiteBgm(sound, v.phase !== "ended", ropeIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const myPending = pendingSeats(v).includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const elapsedMs = roundStartMs ? nowMs - roundStartMs : 0;

  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myPending, secLeft, sound]);

  const res = lastResult(v);
  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#3a2a1c] via-[#221911] to-[#120d09] p-2 text-white sm:p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🪢</span>
          엉킨 줄 풀기
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
            {Math.min(v.round, v.options.rounds)}/{v.options.rounds}판
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase === "solve" && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="🪢" label="Knot Workshop" preview="freed" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {v.round === 1 && v.phase === "solve" && <CoachCard />}

      {v.phase === "solve" && <SolvePane key={v.stage} v={v} me={me} solo={v.seatCount === 1} roundStartMs={roundStartMs} deadlineMs={deadlineMs} nowMs={nowMs} onAction={onAction} onProgress={onProgress} />}
      {v.phase === "solve" && <RacePanel v={v} me={me} nameOf={nameOf} botSeats={botSeats} progress={progress} elapsedMs={elapsedMs} />}
      {v.phase === "reveal" && <RevealPanel v={v} me={me} nameOf={nameOf} deadlineMs={deadlineMs} nowMs={nowMs} />}
      {v.phase === "ended" && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}
      {v.phase === "ended" && res && <RevealPanel v={v} me={me} nameOf={nameOf} deadlineMs={null} nowMs={nowMs} />}

      <ScorePanel v={v} me={me} nameOf={nameOf} />

      {v.phase === "solve" && (
        <p className="text-center text-[10px] text-white/45">
          ⭐ 풀기 · ⭐ 기준 {v.puzzle.par}수 이하 · ⭐ {starTimeMs(v.puzzle.par) / 1000}초 안에 · 1등 {placePoints(1)}점
        </p>
      )}
    </div>
  );
}
