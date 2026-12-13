"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from "react";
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
  lastResult,
  pendingSeats,
  pinnedRopes,
  placePoints,
  replay,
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
  pulse?: number | null;
  shake?: { rope: number; k: number } | null;
  onPointerDown?: (e: ReactPointerEvent<SVGSVGElement>) => void;
  onPointerMove?: (e: ReactPointerEvent<SVGSVGElement>) => void;
  onPointerUp?: (e: ReactPointerEvent<SVGSVGElement>) => void;
  svgRef?: Ref<SVGSVGElement>;
}

export function RopeSvg({ board: b, layout: l, className, label, sel, targets, drag, hint, pulse, shake, onPointerDown, onPointerMove, onPointerUp, svgRef }: RopeSvgProps) {
  const pad = 0.75;
  const w = b.cols - 1 + pad * 2;
  const h = b.rows - 1 + pad * 2;
  const pinned = pinnedRopes(b, l);
  const free = freeRopes(b, l);
  const meets = crossings(b, l).map(([lo, hi]) => meetPoint(b, l.ends[lo], l.ends[hi]));
  const occ = new Map<number, { rope: number; end: number }>();
  l.ends.forEach((e, rope) => {
    occ.set(e[0], { rope, end: 0 });
    occ.set(e[1], { rope, end: 1 });
  });
  const targetSet = new Set(targets ?? []);
  const pos = (rope: number, end: number): [number, number] => {
    if (drag && sel && sel.rope === rope && sel.end === end) return [drag.x, drag.y];
    return holeXY(b, l.ends[rope][end]) as [number, number];
  };
  const interactive = !!onPointerDown;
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
      <defs>
        <linearGradient id="ru-wood" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d6a46a" />
          <stop offset="0.55" stopColor="#b9814b" />
          <stop offset="1" stopColor="#8f5d31" />
        </linearGradient>
        <radialGradient id="ru-knob" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fff" stopOpacity="0.65" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x={-pad + 0.08} y={-pad + 0.08} width={w - 0.16} height={h - 0.16} rx={0.35} fill="url(#ru-wood)" stroke="#5b3a1e" strokeWidth={0.06} />
      {Array.from({ length: 6 }, (_, i) => (
        <path key={i} d={`M ${-pad + 0.2} ${-pad + 0.4 + (i * h) / 6} q ${w / 3} 0.12 ${w - 0.4} -0.05`} stroke="#7a4b24" strokeOpacity={0.18} strokeWidth={0.03} fill="none" />
      ))}
      {/* holes */}
      {Array.from({ length: holeCount(b) }, (_, hole) => {
        const [x, y] = holeXY(b, hole);
        const isTarget = targetSet.has(hole);
        return (
          <g key={hole}>
            <circle cx={x} cy={y} r={0.12} fill="#3b2414" />
            <circle cx={x} cy={y + 0.02} r={0.07} fill="#1d1109" />
            {isTarget && (
              <circle cx={x} cy={y} r={0.3} fill="#4ade80" fillOpacity={0.22} stroke="#bbf7d0" strokeWidth={0.04} strokeDasharray="0.09 0.06">
                <animate attributeName="r" values="0.26;0.32;0.26" dur="1.2s" repeatCount="indefinite" />
              </circle>
            )}
            {hint && hint.to === hole && <circle cx={x} cy={y} r={0.36} fill="none" stroke="#fde047" strokeWidth={0.06} strokeDasharray="0.12 0.06" />}
          </g>
        );
      })}
      {/* ropes, bottom → top */}
      {l.order.map((rope, layer) => {
        const [x1, y1] = pos(rope, 0);
        const [x2, y2] = pos(rope, 1);
        const color = ROPE_COLORS[rope % ROPE_COLORS.length];
        const lift = 0.05 + layer * 0.014 + (sel?.rope === rope ? 0.08 : 0);
        const isFree = free.has(rope);
        const isPinned = pinned.has(rope);
        return (
          <g key={rope} opacity={isPinned && interactive ? 0.92 : 1}>
            <line x1={x1 + lift} y1={y1 + lift * 1.4} x2={x2 + lift} y2={y2 + lift * 1.4} stroke="#000" strokeOpacity={0.35} strokeWidth={0.2} strokeLinecap="round" />
            {isFree && <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#bbf7d0" strokeOpacity={0.55} strokeWidth={0.3} strokeLinecap="round" />}
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={0.18} strokeLinecap="round" />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#000" strokeOpacity={0.22} strokeWidth={0.18} strokeDasharray="0.05 0.09" strokeLinecap="butt" />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeOpacity={0.28} strokeWidth={0.05} strokeLinecap="round" />
            {pulse === rope && (
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeWidth={0.34} strokeLinecap="round" fill="none">
                <animate attributeName="stroke-opacity" values="0.7;0" dur="0.5s" fill="freeze" />
              </line>
            )}
            {[0, 1].map((end) => {
              const [x, y] = pos(rope, end);
              const selected = sel?.rope === rope && sel.end === end;
              const hinted = hint && hint.rope === rope && hint.end === end;
              const canLift = interactive && !isPinned;
              return (
                <g key={shake?.rope === rope ? `${end}-${shake.k}` : end}>
                  {shake?.rope === rope && (
                    <animateTransform attributeName="transform" type="translate" values="0 0;0.06 0;-0.06 0;0.04 0;0 0" dur="0.35s" fill="freeze" />
                  )}
                  {canLift && <circle cx={x} cy={y} r={0.27} fill="none" stroke="#fff" strokeOpacity={selected ? 0.95 : 0.6} strokeWidth={0.04} />}
                  {hinted && <circle cx={x} cy={y} r={0.33} fill="none" stroke="#fde047" strokeWidth={0.06} />}
                  <circle cx={x} cy={y} r={selected ? 0.24 : 0.2} fill={color} stroke="#2b1a0e" strokeWidth={0.035} />
                  <circle cx={x} cy={y} r={selected ? 0.24 : 0.2} fill="url(#ru-knob)" />
                  <text x={x} y={y + 0.075} textAnchor="middle" fontSize={0.21} fontWeight={900} fill={rope === 8 || rope === 2 ? "#1f2937" : "#fff"} style={{ pointerEvents: "none" }}>
                    {ROPE_MARKS[rope % ROPE_MARKS.length]}
                  </text>
                  {isPinned && interactive && <text x={x + 0.2} y={y - 0.16} fontSize={0.16} style={{ pointerEvents: "none" }}>🔒</text>}
                </g>
              );
            })}
          </g>
        );
      })}
      {/* crossing marks on top */}
      {meets.map(([x, y], i) => {
        // a rope lying over a knob: ring the knob instead of hiding its letter
        const onKnob = Number.isInteger(x) && Number.isInteger(y) && occ.has(y * b.cols + x);
        return onKnob ? (
          <circle key={i} cx={x} cy={y} r={0.29} fill="none" stroke="#f87171" strokeWidth={0.05} strokeDasharray="0.08 0.05" style={{ pointerEvents: "none" }} />
        ) : (
          <g key={i} style={{ pointerEvents: "none" }}>
            <circle cx={x} cy={y} r={0.1} fill="#7f1d1d" fillOpacity={0.55} stroke="#fecaca" strokeWidth={0.03} />
            <path d={`M ${x - 0.045} ${y - 0.045} L ${x + 0.045} ${y + 0.045} M ${x + 0.045} ${y - 0.045} L ${x - 0.045} ${y + 0.045}`} stroke="#fff" strokeWidth={0.025} />
          </g>
        );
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
  const [pulse, setPulse] = useState<number | null>(null);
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

  function doMove(m: Move) {
    const before = crossCount(p, layout);
    const freeBefore = freeRopes(p, layout).size;
    const next = applyMove(layout, m);
    const after = crossCount(p, next);
    const list = [...moves, m];
    setMoves(list);
    setSel(null);
    setDrag(null);
    setHint(null);
    setPulse(m.rope);
    setMsg(null);
    sound().play("drop");
    if (after === 0) {
      sound().play("solved");
      setSent(true);
      submit(list, Date.now() - start);
    } else if (after < before) sound().play(freeRopes(p, next).size > freeBefore ? "freed" : "loosen");
    else if (after > before) sound().play("tighten");
    onProgress({ stage: v.stage, left: after, count: list.length });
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
    if (rope < 0) {
      setSel(null);
      return;
    }
    if (pinned.has(rope)) {
      const over = crossings(p, layout)
        .filter(([lo]) => lo === rope)
        .map(([, hi]) => ROPE_MARKS[hi]);
      setShake({ rope, k: Date.now() });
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
    (e.target as Element).setPointerCapture?.(e.pointerId);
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
  }

  function undo() {
    if (locked || !moves.length) return;
    const list = moves.slice(0, -1);
    setMoves(list);
    setSel(null);
    setHint(null);
    sound().play("ui");
    onProgress({ stage: v.stage, left: crossCount(p, replay(p, p.start, list) ?? p.start), count: list.length });
  }
  function reset() {
    if (locked || !moves.length) return;
    setMoves([]);
    setSel(null);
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
          pulse={pulse}
          shake={shake}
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
      {msg && <p className="mt-1 rounded-lg bg-rose-500/15 px-2 py-1 text-center text-[11px] text-rose-100">{msg}</p>}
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
        흰 테두리 매듭 = 지금 들 수 있는 줄 · 🔒 = 위에 다른 줄이 덮여 있음 · 매듭을 끌어 초록 구멍에 놓거나, 눌러서 고른 뒤 구멍을 누르세요. 옮긴 줄은 맨 위로 올라가요.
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
                  <span className="truncate">{nameOf(seat)}</span>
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
            <span className="max-w-[6rem] truncate">{nameOf(r.seat)}</span>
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
        <li>줄 길이는 정해져 있어서 갈 수 있는 구멍만 초록으로 보여요. {Object.values(LEN_NAMES).join(" · ")}.</li>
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
          <button onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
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
