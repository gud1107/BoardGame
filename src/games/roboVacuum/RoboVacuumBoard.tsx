"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import MyTurnOverlay, { SIMULTANEOUS_LABEL } from "@/components/common/MyTurnOverlay";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  beatsOf,
  CARDS,
  computeRankings,
  DECK,
  MAPS,
  moveOrder,
  parseMap,
  pendingSeats,
  rc,
  REGISTERS,
  replayBeatMs,
  runRegisters,
  SIZE,
  TUNING,
  type Beat,
  type CardKind,
  type EngineAction,
  type Ev,
  type GameState,
  type Robot,
  type Seat,
  type Snap,
} from "./engine";
import { cueForEvent, getRoboVacuumSound, roboIntensity, roboSoundCuesFor } from "./roboVacuumSound";

export interface RoboVacuumBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number on every robot, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00"];
export const SEAT_ROBOT_NAMES = ["주황", "하늘", "초록", "노랑", "분홍", "다홍"];

const PANEL = "rounded-2xl border border-white/10 bg-[#1d2333]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-teal-100/85";

const KIND_ORDER: CardKind[] = ["M1", "M2", "M3", "BK", "TL", "TR", "UT", "SK", "SP"];
const KIND_STYLE: Record<CardKind, string> = {
  M1: "from-sky-500 to-sky-700",
  M2: "from-sky-500 to-blue-700",
  M3: "from-blue-500 to-indigo-700",
  BK: "from-slate-500 to-slate-700",
  TL: "from-amber-500 to-orange-700",
  TR: "from-amber-500 to-orange-700",
  UT: "from-orange-500 to-red-700",
  SK: "from-fuchsia-500 to-purple-700",
  SP: "from-pink-500 to-rose-700",
};

const pct = (n: number) => `${(n / SIZE) * 100}%`;
const cellStyle = (cell: number): CSSProperties => {
  const [r, c] = rc(cell);
  return { left: pct(c), top: pct(r), width: pct(1), height: pct(1) };
};

function SeatDot({ seat, size = 5 }: { seat: Seat; size?: number }) {
  return (
    <b className="inline-flex shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat], width: `${size * 4}px`, height: `${size * 4}px` }} aria-hidden>
      {seat + 1}
    </b>
  );
}

// ───────────────────────── floor (static SVG) ─────────────────────────

function FloorSvg({ v }: { v: GameState }) {
  const map = parseMap(v.mapId);
  const props = new Map(map.info.props.map(([r, c, e]) => [r * SIZE + c, e]));
  const dockSeat = new Map(v.docks.map((cell, seat) => [cell, seat]));
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <pattern id="rv-wood" width="2" height="1" patternUnits="userSpaceOnUse">
          <rect width="2" height="1" fill="#caa173" />
          <rect width="2" height="0.5" fill="#c49a6b" />
          <line x1="0" y1="0.5" x2="2" y2="0.5" stroke="#a98159" strokeWidth="0.02" />
          <line x1="1.3" y1="0" x2="1.3" y2="0.5" stroke="#a98159" strokeWidth="0.02" />
          <line x1="0.5" y1="0.5" x2="0.5" y2="1" stroke="#a98159" strokeWidth="0.02" />
        </pattern>
        <linearGradient id="rv-hole" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0f172a" />
          <stop offset="1" stopColor="#334155" />
        </linearGradient>
      </defs>
      <rect width={SIZE} height={SIZE} fill="url(#rv-wood)" />
      {map.tiles.map((t, cell) => {
        const [r, c] = rc(cell);
        const x = c;
        const y = r;
        if (t.k === "wall") {
          return (
            <g key={cell}>
              <rect x={x + 0.04} y={y + 0.04} width={0.92} height={0.92} rx={0.12} fill="#5b4636" stroke="#3b2c22" strokeWidth={0.04} />
              <rect x={x + 0.1} y={y + 0.1} width={0.8} height={0.3} rx={0.08} fill="#6f5643" />
              <text x={x + 0.5} y={y + 0.68} fontSize={0.5} textAnchor="middle">
                {props.get(cell) ?? "📦"}
              </text>
            </g>
          );
        }
        if (t.k === "hole") {
          return (
            <g key={cell}>
              <rect x={x} y={y} width={1} height={1} fill="url(#rv-hole)" />
              {[0.18, 0.38, 0.58, 0.78].map((k) => (
                <line key={k} x1={x + 0.08} y1={y + k} x2={x + 0.92} y2={y + k} stroke="#475569" strokeWidth={0.05} />
              ))}
              <rect x={x + 0.02} y={y + 0.02} width={0.96} height={0.96} fill="none" stroke="#facc15" strokeWidth={0.05} strokeDasharray="0.12 0.08" />
              <text x={x + 0.5} y={y + 0.62} fontSize={0.34} textAnchor="middle" fill="#fde68a">
                계단
              </text>
            </g>
          );
        }
        if (t.k === "wet") {
          return (
            <g key={cell}>
              <rect x={x + 0.02} y={y + 0.02} width={0.96} height={0.96} rx={0.3} fill="#7dd3fc" opacity={0.55} />
              <ellipse cx={x + 0.35} cy={y + 0.32} rx={0.16} ry={0.07} fill="#f0f9ff" opacity={0.8} />
              <text x={x + 0.7} y={y + 0.82} fontSize={0.3} textAnchor="middle">
                💧
              </text>
            </g>
          );
        }
        if (t.k === "rail") {
          const horiz = t.d === 1 || t.d === 3;
          const rot = [0, 90, 180, 270][t.d!];
          return (
            <g key={cell}>
              <rect x={x} y={y} width={1} height={1} fill="#a8a29e" opacity={0.55} />
              {[0.15, 0.38, 0.62, 0.85].map((k) =>
                horiz ? <rect key={k} x={x + k - 0.04} y={y + 0.18} width={0.08} height={0.64} fill="#78350f" /> : <rect key={k} x={x + 0.18} y={y + k - 0.04} width={0.64} height={0.08} fill="#78350f" />,
              )}
              {horiz ? (
                <>
                  <line x1={x} y1={y + 0.3} x2={x + 1} y2={y + 0.3} stroke="#e5e7eb" strokeWidth={0.06} />
                  <line x1={x} y1={y + 0.7} x2={x + 1} y2={y + 0.7} stroke="#e5e7eb" strokeWidth={0.06} />
                </>
              ) : (
                <>
                  <line x1={x + 0.3} y1={y} x2={x + 0.3} y2={y + 1} stroke="#e5e7eb" strokeWidth={0.06} />
                  <line x1={x + 0.7} y1={y} x2={x + 0.7} y2={y + 1} stroke="#e5e7eb" strokeWidth={0.06} />
                </>
              )}
              <g transform={`rotate(${rot} ${x + 0.5} ${y + 0.5})`}>
                <path d={`M ${x + 0.32} ${y + 0.62} L ${x + 0.5} ${y + 0.38} L ${x + 0.68} ${y + 0.62}`} fill="none" stroke="#f97316" strokeWidth={0.1} strokeLinecap="round" strokeLinejoin="round" className="rv-chev" />
              </g>
            </g>
          );
        }
        if (t.k === "rug") {
          return (
            <g key={cell}>
              <circle cx={x + 0.5} cy={y + 0.5} r={0.46} fill={t.spin === 1 ? "#c084fc" : "#f9a8d4"} opacity={0.85} />
              <circle cx={x + 0.5} cy={y + 0.5} r={0.34} fill="none" stroke="#fff" strokeWidth={0.04} strokeDasharray="0.1 0.07" />
              <text x={x + 0.5} y={y + 0.66} fontSize={0.46} textAnchor="middle" fill="#4c1d95" fontWeight={700}>
                {t.spin === 1 ? "↻" : "↺"}
              </text>
            </g>
          );
        }
        if (t.dock !== undefined) {
          const seat = dockSeat.get(cell);
          if (seat === undefined) return <rect key={cell} x={x + 0.1} y={y + 0.1} width={0.8} height={0.8} rx={0.15} fill="none" stroke="#a98159" strokeWidth={0.04} strokeDasharray="0.1 0.08" />;
          return (
            <g key={cell}>
              <rect x={x + 0.05} y={y + 0.05} width={0.9} height={0.9} rx={0.18} fill={SEAT_COLORS[seat]} opacity={0.35} />
              <rect x={x + 0.05} y={y + 0.05} width={0.9} height={0.9} rx={0.18} fill="none" stroke={SEAT_COLORS[seat]} strokeWidth={0.07} />
              <text x={x + 0.22} y={y + 0.32} fontSize={0.24} fill="#1f2937" fontWeight={800}>
                ⚡
              </text>
              <text x={x + 0.8} y={y + 0.32} fontSize={0.22} textAnchor="end" fill="#1f2937" fontWeight={800}>
                {seat + 1}
              </text>
            </g>
          );
        }
        return null;
      })}
      {/* grid */}
      {Array.from({ length: SIZE + 1 }, (_, i) => (
        <g key={i} opacity={0.18}>
          <line x1={i} y1={0} x2={i} y2={SIZE} stroke="#3b2c22" strokeWidth={0.015} />
          <line x1={0} y1={i} x2={SIZE} y2={i} stroke="#3b2c22" strokeWidth={0.015} />
        </g>
      ))}
    </svg>
  );
}

// ───────────────────────── dust / socks / robots ─────────────────────────

const FLUFF: [number, number, number][] = [
  [0.5, 0.5, 0.16],
  [0.3, 0.36, 0.12],
  [0.7, 0.64, 0.12],
  [0.68, 0.32, 0.1],
  [0.32, 0.68, 0.1],
];

function DustLayer({ dust, socks }: { dust: number[]; socks: number[] }) {
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
      {dust.map((n, cell) => {
        if (n <= 0) return null;
        const [r, c] = rc(cell);
        return (
          <g key={cell} className="rv-dust">
            {FLUFF.slice(0, Math.min(5, n + (n >= 3 ? 2 : 0))).map(([dx, dy, rad], i) => (
              <circle key={i} cx={c + dx} cy={r + dy} r={rad} fill={i % 2 ? "#9ca3af" : "#6b7280"} stroke="#4b5563" strokeWidth={0.02} />
            ))}
            {n >= 2 && (
              <text x={c + 0.86} y={r + 0.26} fontSize={0.24} textAnchor="end" fill="#111827" fontWeight={800} stroke="#f9fafb" strokeWidth={0.04} paintOrder="stroke">
                {n}
              </text>
            )}
          </g>
        );
      })}
      {socks.map((cell) => {
        const [r, c] = rc(cell);
        return (
          <text key={`s${cell}`} x={c + 0.5} y={r + 0.68} fontSize={0.5} textAnchor="middle">
            🧦
          </text>
        );
      })}
    </svg>
  );
}

function RobotToken({ robot, seat, angle, me, acting }: { robot: Robot; seat: Seat; angle: number; me: boolean; acting: boolean }) {
  const [r, c] = rc(robot.pos);
  const fill = robot.bin / TUNING.binCap;
  return (
    <div
      className="pointer-events-none absolute flex items-center justify-center"
      style={{
        left: pct(c),
        top: pct(r),
        width: pct(1),
        height: pct(1),
        transition: "left .42s cubic-bezier(.3,.7,.3,1), top .42s cubic-bezier(.3,.7,.3,1), transform .6s, opacity .6s",
        transform: robot.out ? "scale(.15) rotate(540deg)" : "scale(1)",
        opacity: robot.out ? 0 : 1,
        zIndex: acting ? 6 : 5,
      }}
    >
      <div className={`relative h-[86%] w-[86%] ${acting ? "rv-acting" : ""}`} style={{ transform: `rotate(${angle}deg)`, transition: "transform .32s ease-out" }}>
        {/* body */}
        <div className="absolute inset-0 rounded-full shadow-[0_3px_6px_rgba(0,0,0,.45)]" style={{ background: `radial-gradient(circle at 35% 30%, #ffffffcc 0 8%, ${SEAT_COLORS[seat]} 22%, ${SEAT_COLORS[seat]} 62%, #1f2937 100%)`, border: me ? "2px solid #fff" : "2px solid #111827" }} />
        {/* bin gauge ring */}
        <div className="absolute inset-[16%] rounded-full" style={{ background: `conic-gradient(#374151 ${fill * 360}deg, #f3f4f6 0)` }} />
        <div className="absolute inset-[24%] rounded-full bg-slate-900/85" />
        {/* front bumper + sensor eye */}
        <div className="absolute left-[18%] right-[18%] top-[-3%] h-[22%] rounded-t-full border-t-[3px] border-slate-900 bg-slate-200" />
        <div className="absolute left-1/2 top-[3%] h-[10%] w-[10%] -translate-x-1/2 rounded-full bg-teal-300 shadow-[0_0_6px_#5eead4]" />
      </div>
      <span className="absolute text-[clamp(9px,2.6vw,14px)] font-black text-white" style={{ textShadow: "0 0 3px #000" }}>
        {seat + 1}
      </span>
      {robot.jam > 0 && !robot.out && <span className="absolute -right-0.5 -top-1 text-[clamp(9px,2.2vw,13px)]">🧦</span>}
    </div>
  );
}

// ───────────────────────── FX overlay ─────────────────────────

interface FxItem {
  key: string;
  cell: number;
  kind: "bump" | "push" | "spill" | "collect" | "bank" | "fall" | "sock" | "jam" | "suck" | "spin" | "full" | "slide";
  text?: string;
  color?: string;
}

function fxForBeat(beat: Beat | null, prefix: string): FxItem[] {
  if (!beat) return [];
  const out: FxItem[] = [];
  beat.ev.forEach((e, i) => {
    const key = `${prefix}-${i}`;
    const color = "s" in e ? SEAT_COLORS[e.s] : undefined;
    switch (e.t) {
      case "bump":
        out.push({ key, cell: e.cell, kind: "bump", text: e.into === "cat" ? "냥!" : "쿵!" });
        break;
      case "move":
        if (e.via === "push") out.push({ key, cell: e.from, kind: "push", text: "쾅!" });
        if (e.via === "slide") out.push({ key, cell: e.to, kind: "slide", text: "미끌~" });
        break;
      case "spill":
        out.push({ key, cell: e.cell, kind: "spill", text: "먼지 −1" });
        break;
      case "collect":
        out.push({ key, cell: e.cell, kind: "collect", text: `+${e.n}`, color });
        break;
      case "full":
        out.push({ key, cell: e.cell, kind: "full", text: "가득!" });
        break;
      case "bank":
        out.push({ key, cell: -1 - e.s, kind: "bank", text: `⭐+${e.n}`, color });
        break;
      case "fall":
        out.push({ key, cell: e.cell, kind: "fall", text: e.lost > 0 ? `으악! −${e.lost}` : "으악!" });
        break;
      case "sock":
        out.push({ key, cell: e.cell, kind: "sock", text: "양말 꿀꺽!" });
        break;
      case "jam":
        out.push({ key, cell: -100 - e.s, kind: "jam", text: "엉켜서 멈춤" });
        break;
      case "suck":
        out.push({ key, cell: e.cells[0], kind: "suck", text: e.n ? `흡입 +${e.n}` : "흡입!" });
        break;
      case "spin":
        out.push({ key, cell: -200 - e.s, kind: "spin", text: e.pushed.length ? "회오리!" : "휘잉~" });
        break;
    }
  });
  return out;
}

function FxLayer({ items, snap, docks }: { items: FxItem[]; snap: Snap; docks: number[] }) {
  return (
    <div className="pointer-events-none absolute inset-0" style={{ zIndex: 8 }}>
      {items.map((f) => {
        // negative cells point at a seat: -1-s dock, -100-s / -200-s robot
        const cell = f.cell <= -200 ? snap.robots[-200 - f.cell]?.pos ?? 0 : f.cell <= -100 ? snap.robots[-100 - f.cell]?.pos ?? 0 : f.cell < 0 ? docks[-1 - f.cell] : f.cell;
        const big = f.kind === "bank" || f.kind === "fall";
        return (
          <div key={f.key} className="absolute flex items-center justify-center" style={cellStyle(cell)}>
            {(f.kind === "bump" || f.kind === "push") && <span className="rv-burst absolute h-[140%] w-[140%] rounded-full border-4 border-yellow-300/90" />}
            {(f.kind === "suck" || f.kind === "spin") && <span className={`absolute h-[260%] w-[260%] rounded-full border-4 ${f.kind === "suck" ? "rv-suck border-fuchsia-300/80" : "rv-spin border-dashed border-pink-300/90"}`} />}
            {f.kind === "spill" && <span className="rv-puff absolute h-[90%] w-[90%] rounded-full bg-slate-300/80" />}
            {f.kind === "bank" && <span className="rv-flash absolute h-[180%] w-[180%] rounded-full bg-yellow-200/70" />}
            {f.kind === "fall" && <span className="rv-flash absolute h-[150%] w-[150%] rounded-full bg-rose-500/50" />}
            {f.text && (
              <span
                className={`rv-float absolute whitespace-nowrap rounded-full px-1.5 py-0.5 font-black ${big ? "text-[clamp(12px,3.4vw,18px)]" : "text-[clamp(9px,2.6vw,13px)]"} ${f.kind === "fall" ? "bg-rose-600 text-white" : f.kind === "bank" ? "bg-yellow-300 text-slate-900" : f.kind === "collect" ? "bg-white text-slate-900" : "bg-slate-900/85 text-white"}`}
                style={f.color ? { boxShadow: `0 0 0 2px ${f.color}` } : undefined}
              >
                {f.text}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ───────────────────────── board view (snap + robots + cat) ─────────────────────────

function useRobotAngles(robots: Robot[]): number[] {
  const key = robots.map((r) => r.dir).join("");
  const [angles, setAngles] = useState<{ key: string; a: number[] }>(() => ({ key, a: robots.map((r) => r.dir * 90) }));
  if (angles.key !== key) {
    const a = robots.map((r, i) => {
      const prev = angles.a[i] ?? r.dir * 90;
      const delta = ((((r.dir * 90 - prev) % 360) + 540) % 360) - 180;
      return prev + delta;
    });
    setAngles({ key, a });
    return a;
  }
  return angles.a;
}

interface GhostPath {
  points: number[];
  marks: { cell: number; reg: number }[];
  end: Robot;
  fell: boolean;
}

function GhostLayer({ ghost, seat }: { ghost: GhostPath; seat: Seat }) {
  const pts = ghost.points.map((cell) => {
    const [r, c] = rc(cell);
    return `${c + 0.5},${r + 0.5}`;
  });
  const [er, ec] = rc(ghost.end.pos);
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="pointer-events-none absolute inset-0 h-full w-full" style={{ zIndex: 4 }} aria-hidden>
      {pts.length > 1 && <polyline points={pts.join(" ")} fill="none" stroke={SEAT_COLORS[seat]} strokeWidth={0.12} strokeDasharray="0.18 0.12" strokeLinecap="round" strokeLinejoin="round" opacity={0.95} />}
      {ghost.marks.map((m, i) => {
        const [r, c] = rc(m.cell);
        const off = (i % 3) * 0.16 - 0.16;
        return (
          <g key={i}>
            <circle cx={c + 0.5 + off} cy={r + 0.18} r={0.15} fill="#0f172a" stroke={SEAT_COLORS[seat]} strokeWidth={0.04} />
            <text x={c + 0.5 + off} y={r + 0.26} fontSize={0.2} textAnchor="middle" fill="#fff" fontWeight={800}>
              {m.reg + 1}
            </text>
          </g>
        );
      })}
      {ghost.fell ? (
        <text x={ec + 0.5} y={er + 0.75} fontSize={0.7} textAnchor="middle" fill="#ef4444" fontWeight={900}>
          ✕
        </text>
      ) : (
        <g transform={`rotate(${ghost.end.dir * 90} ${ec + 0.5} ${er + 0.5})`} opacity={0.75}>
          <circle cx={ec + 0.5} cy={er + 0.5} r={0.36} fill="none" stroke={SEAT_COLORS[seat]} strokeWidth={0.08} strokeDasharray="0.12 0.08" />
          <path d={`M ${ec + 0.32} ${er + 0.3} L ${ec + 0.5} ${er + 0.08} L ${ec + 0.68} ${er + 0.3}`} fill={SEAT_COLORS[seat]} />
        </g>
      )}
    </svg>
  );
}

function BoardView({ v, snap, catNext, me, actingSeat, fx, ghost, shakeKey, pulseDock = false }: { v: GameState; snap: Snap; catNext: number; me: Seat; actingSeat: Seat | null; fx: FxItem[]; ghost: GhostPath | null; shakeKey: number; pulseDock?: boolean }) {
  const angles = useRobotAngles(snap.robots);
  const shake = shakeKey > 0 ? (shakeKey % 2 ? "rv-shake-a" : "rv-shake-b") : undefined;
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[min(100%,34rem)] overflow-hidden rounded-2xl border-4 border-[#6b4f3a] shadow-xl" style={shake ? { animation: `${shake} .32s` } : undefined}>
      <FloorSvg v={v} />
      <DustLayer dust={snap.dust} socks={snap.socks} />
      {pulseDock && v.docks[me] !== undefined && (
        <div className="rv-dockpulse pointer-events-none absolute rounded-lg border-[3px] border-amber-300" style={cellStyle(v.docks[me])} aria-hidden />
      )}
      {ghost && <GhostLayer ghost={ghost} seat={me} />}
      {catNext >= 0 && snap.cat >= 0 && catNext !== snap.cat && (
        <div className="pointer-events-none absolute flex items-center justify-center text-[clamp(10px,2.8vw,16px)] opacity-70" style={cellStyle(catNext)}>
          🐾
        </div>
      )}
      {snap.cat >= 0 && (
        <div className="pointer-events-none absolute flex items-center justify-center text-[clamp(16px,5vw,30px)]" style={{ ...cellStyle(snap.cat), transition: "left .6s, top .6s", zIndex: 5 }}>
          🐈
        </div>
      )}
      {snap.robots.map((r, seat) => (
        <RobotToken key={seat} robot={r} seat={seat} angle={angles[seat]} me={seat === me} acting={actingSeat === seat} />
      ))}
      <FxLayer items={fx} snap={snap} docks={v.docks} />
    </div>
  );
}

// ───────────────────────── cards ─────────────────────────

function CardFace({ kind, small, dim, onClick, label, badge }: { kind: CardKind | null; small?: boolean; dim?: boolean; onClick?: () => void; label?: string; badge?: string }) {
  const info = kind ? CARDS[kind] : null;
  const size = small ? "h-11 w-9 text-[9px]" : "h-[4.6rem] w-[3.6rem] text-[10px] sm:h-[5.2rem] sm:w-[4rem]";
  const body = info ? (
    <>
      <span className={small ? "text-base leading-none" : "text-2xl leading-none"}>{info.icon}</span>
      <span className="mt-0.5 font-bold leading-tight">{info.name}</span>
    </>
  ) : (
    <span className="text-white/35">{label ?? "빈칸"}</span>
  );
  const cls = `relative flex ${size} shrink-0 flex-col items-center justify-center rounded-xl border text-center transition ${
    info ? `border-white/30 bg-gradient-to-b ${KIND_STYLE[kind!]} text-white shadow-md` : "border-dashed border-white/25 bg-black/20"
  } ${dim ? "opacity-35" : ""}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} hover:-translate-y-0.5 active:scale-95`} title={info ? `${info.name} — ${info.desc}` : label}>
      {badge && <b className="absolute -left-1 -top-1 rounded-full bg-slate-950 px-1 text-[9px] text-white">{badge}</b>}
      {body}
    </button>
  ) : (
    <div className={cls} title={info ? `${info.name} — ${info.desc}` : label}>
      {badge && <b className="absolute -left-1 -top-1 rounded-full bg-slate-950 px-1 text-[9px] text-white">{badge}</b>}
      {body}
    </div>
  );
}

function ProgramPanel({ v, me, secLeft, onSubmit, slots, setSlots, preview, setPreview }: { v: GameState; me: Seat; secLeft: number | null; onSubmit: (cards: number[]) => void; slots: (number | null)[]; setSlots: (s: (number | null)[]) => void; preview: boolean; setPreview: (b: boolean) => void }) {
  const hand = useMemo(() => [...(v.hands[me] ?? [])].sort((a, b) => KIND_ORDER.indexOf(DECK[a]) - KIND_ORDER.indexOf(DECK[b]) || a - b), [v.hands, me]);
  const used = useMemo(() => new Set(slots.filter((x): x is number => x !== null)), [slots]);
  const need = Math.min(REGISTERS, hand.length);
  const full = slots.slice(0, need).every((x) => x !== null);
  const sound = getRoboVacuumSound;
  const pick = useCallback(
    (card: number) => {
      if (used.has(card)) return;
      const i = slots.findIndex((x) => x === null);
      if (i < 0 || i >= need) return;
      const next = [...slots];
      next[i] = card;
      setSlots(next);
      sound().play("cardPick");
    },
    [slots, used, need, setSlots, sound],
  );
  const unpick = (i: number) => {
    if (slots[i] === null) return;
    const next = [...slots];
    next[i] = null;
    setSlots(next);
    sound().play("cardBack");
  };
  // keyboard: 1-8 pick, Backspace undo, Enter lock in
  const keyRef = useRef({ hand, pick, slots, full });
  useEffect(() => {
    keyRef.current = { hand, pick, slots, full };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const k = keyRef.current;
      if (/^[1-8]$/.test(e.key)) {
        const card = k.hand[Number(e.key) - 1];
        if (card !== undefined) k.pick(card);
      } else if (e.key === "Backspace") {
        const last = [...k.slots].map((x, i) => (x !== null ? i : -1)).filter((i) => i >= 0).pop();
        if (last !== undefined) {
          const next = [...k.slots];
          next[last] = null;
          setSlots(next);
          getRoboVacuumSound().play("cardBack");
        }
      } else if (e.key === "Enter" && k.full) {
        onSubmit(k.slots.filter((x): x is number => x !== null));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSubmit, setSlots]);

  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🃏 내 프로그램 — 카드 {need}장을 실행 순서대로</span>
        <label className="flex cursor-pointer items-center gap-1 font-normal text-white/70">
          <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} className="accent-teal-400" />
          👣 경로 미리보기
        </label>
      </div>
      <div className="flex items-end justify-center gap-1.5">
        {Array.from({ length: need }, (_, i) => (
          <div key={i} className="flex flex-col items-center gap-0.5">
            <span className="text-[10px] font-bold text-teal-200/80">{["①", "②", "③", "④", "⑤"][i]}</span>
            <CardFace kind={slots[i] !== null ? DECK[slots[i]!] : null} onClick={slots[i] !== null ? () => unpick(i) : undefined} label={`${i + 1}번`} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap justify-center gap-1.5">
        {hand.map((card, i) => (
          <CardFace key={card} kind={DECK[card]} dim={used.has(card)} onClick={used.has(card) ? undefined : () => pick(card)} badge={String(i + 1)} />
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" onClick={() => setSlots(Array(REGISTERS).fill(null))} className="rounded-xl border border-white/15 px-3 py-2 text-xs text-white/70 hover:border-white/40">
          ↺ 비우기
        </button>
        <button
          type="button"
          disabled={!full}
          onClick={() => onSubmit(slots.filter((x): x is number => x !== null))}
          className={`flex-1 rounded-xl py-2.5 text-sm font-black transition ${full ? "bg-teal-400 text-slate-950 hover:bg-teal-300" : "cursor-not-allowed bg-white/10 text-white/40"}`}
        >
          {full ? "🔒 이대로 출발! (Enter)" : `카드 ${need - used.size}장 더 꽂기`}
        </button>
      </div>
      <p className="mt-1.5 break-keep text-center text-[10px] text-white/50">
        카드를 누르면 다음 빈칸에, 꽂은 카드를 누르면 손으로 · 키보드 1~8 / ⌫ / Enter{secLeft !== null && secLeft <= 10 ? " · ⏱ 시간이 다 되면 꽂은 5장 그대로, 모자라면 자동으로 짜요" : ""}
      </p>
    </div>
  );
}

// ───────────────────────── roster / log / final ─────────────────────────

function BinPips({ n }: { n: number }) {
  return (
    <span className="inline-flex gap-[2px]" aria-label={`먼지통 ${n}/${TUNING.binCap}`}>
      {Array.from({ length: TUNING.binCap }, (_, i) => (
        <i key={i} className={`h-2 w-1.5 rounded-[2px] ${i < n ? (n >= TUNING.binCap ? "bg-rose-400" : "bg-slate-300") : "bg-white/15"}`} />
      ))}
    </span>
  );
}

function Roster({ v, snap, me, nameOf, showStatus }: { v: GameState; snap: Snap; me: Seat; nameOf: (s: Seat) => string; showStatus: boolean }) {
  const pending = new Set(pendingSeats(v));
  return (
    <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
      {snap.robots.map((r, seat) => (
        <div key={seat} className={`flex items-center gap-1.5 rounded-xl px-2 py-1 text-[11px] ${seat === me ? "bg-teal-400/15 ring-1 ring-teal-300/50" : "bg-black/25"}`}>
          <SeatDot seat={seat} />
          <span className="min-w-0 flex-1 truncate font-semibold"><SeatName>{nameOf(seat)}</SeatName></span>
          <span className="tabular-nums font-black text-yellow-200">⭐{r.banked}</span>
          {/* 폰에선 칸 여섯 개 대신 숫자로 — 이름이 두 글자로 잘리지 않게 */}
          <span className="tabular-nums text-white/75 sm:hidden" aria-label={`먼지통 ${r.bin}/${TUNING.binCap}`}>
            🗑️{r.bin}
          </span>
          <span className="hidden sm:inline-flex">
            <BinPips n={r.bin} />
          </span>
          {showStatus && <span className="w-4 text-center">{r.out ? "📴" : pending.has(seat) ? "⏳" : "✔"}</span>}
        </div>
      ))}
    </div>
  );
}

function roundLines(v: GameState, nameOf: (s: Seat) => string): string[] {
  const rec = v.last;
  if (!rec) return [];
  const out: string[] = [`📋 ${rec.round}라운드 결과`];
  rec.gained.forEach((g, seat) => {
    if (g > 0) out.push(`⚡ ${nameOf(seat)} 충전기에 먼지 ${g}개 비움 → ⭐${v.board.robots[seat].banked}`);
  });
  for (const seat of rec.falls) out.push(`⬇️ ${nameOf(seat)} 계단 추락 — 충전기에서 다시 출발`);
  for (const seat of rec.auto) out.push(`⏱ ${nameOf(seat)} 시간 초과 — 자동 프로그램`);
  if (rec.end.catTo !== rec.end.catFrom && rec.end.catFrom >= 0) out.push("🐈 고양이가 자리를 옮기며 털 한 뭉치를 남겼어요");
  if (rec.end.spawned.length) out.push(`🌬️ 먼지 ${rec.end.spawned.length}개가 새로 날아들었어요`);
  if (rec.end.sockAt >= 0) out.push("🧦 바닥에 양말이 하나 떨어졌어요");
  return out;
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  return (
    <div className={`${PANEL} border-teal-300/40`}>
      <div className={H}>🏆 최종 결과 — 가장 깨끗하게 청소한 로봇</div>
      <div className="flex flex-col gap-1">
        {ranks.map((r) => {
          const robot = v.board.robots[r.seat];
          const t = v.tally[r.seat] ?? {};
          return (
            <div key={r.seat} className={`rounded-lg px-2 py-1.5 ${r.seat === me ? "bg-teal-400/15" : "bg-black/20"}`}>
              <div className="flex items-center justify-between text-sm font-bold">
                <span className="flex items-center gap-1">
                  {v.seatCount > 1 ? (r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`) : "🧹"} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
                </span>
                <span className="tabular-nums text-yellow-200">⭐ {r.score}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-2 text-[11px] text-white/70">
                <span>🧹 주운 먼지 {t.collected ?? 0}</span>
                <span>💥 밀치기 {t.pushes ?? 0}</span>
                <span>⬇️ 추락 {t.falls ?? 0}</span>
                <span>🧦 양말 {t.socks ?? 0}</span>
                {robot.bin > 0 && <span className="text-rose-300">먼지통에 남은 {robot.bin}개는 점수 아님</span>}
              </div>
            </div>
          );
        })}
      </div>
      {v.seatCount === 1 && <p className="mt-1.5 text-center text-[11px] text-white/60">혼자 연습 기록 — {v.options.rounds}라운드에 ⭐{v.options.rounds * 3}을 넘기면 훌륭한 청소 실력이에요.</p>}
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-teal-400 py-2.5 text-sm font-bold text-slate-950 hover:bg-teal-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

function CoachCard() {
  return (
    <div className="rounded-2xl border border-teal-300/30 bg-teal-400/10 p-2.5 text-[11px] leading-relaxed text-teal-50">
      <b className="text-xs">🤖 처음이라면</b>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        <li>카드 5장을 순서대로 꽂으면 모두 동시에 1번 칸부터 실행돼요. <b>먼지통이 가벼운 로봇이 먼저</b> 움직여요.</li>
        <li>먼지(회색 뭉치)를 지나가면 먼지통에 쏙 — 하지만 <b>내 ⚡충전기에 돌아와 비워야</b> 점수예요 (먼지통 {TUNING.binCap}칸).</li>
        <li>앞에 로봇이 있으면 밀어내요. 밀린 로봇은 먼지 1개를 흘려요. 🟨 계단에 빠지면 먼지통이 통째로 날아가요!</li>
        <li>👣 경로 미리보기는 다른 로봇이 가만히 있다고 쳤을 때의 길이에요.</li>
      </ul>
    </div>
  );
}

// ───────────────────────── replay driver ─────────────────────────

const SPEED_KEY = "robo-vacuum:replay-speed";

function readSpeed(): 1 | 2 {
  try {
    return window.localStorage.getItem(SPEED_KEY) === "2" ? 2 : 1;
  } catch {
    return 1;
  }
}

/** Round 2+ coaching: dust in the bin is not score until it is emptied at my own dock. */
function BankNudge({ v, me }: { v: GameState; me: Seat }) {
  const r = v.board.robots[me];
  if (!r || r.out || r.bin <= 0) return null;
  const last = v.round >= v.options.rounds;
  if (!last && (v.round < 2 || r.banked > 0)) return null;
  const map = parseMap(v.mapId);
  const d = map.dist[r.pos * SIZE * SIZE + v.docks[me]];
  const far = d > 0 ? ` (충전기까지 ${d}칸)` : "";
  return (
    <div role="status" className="flex items-start gap-2 rounded-2xl border-2 border-amber-300/70 bg-amber-400/15 p-2.5 text-[12px] leading-relaxed text-amber-50 shadow-[0_0_18px_rgba(251,191,36,.25)]">
      <span className="text-2xl leading-none">{last ? "🏁" : "⚠️"}</span>
      <div>
        {last ? (
          <b className="text-[13px]">마지막 라운드! 먼지통 {r.bin}개는 아직 점수가 아니에요</b>
        ) : (
          <b className="text-[13px]">아직 ⭐0점 — 먼지통에 든 {r.bin}개는 점수가 아니에요</b>
        )}
        <p className="mt-0.5 text-amber-100/85">
          반짝이는 내 <b>⚡충전기 칸</b>에 들어가야 비워지고 ⭐가 돼요{far}.{last ? " 이번에 못 돌아오면 그대로 사라져요." : ""}
        </p>
      </div>
    </div>
  );
}

const HIT_EVENTS: Ev["t"][] = ["bump", "fall"];

// ───────────────────────── main board ─────────────────────────

export default function RoboVacuumBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: RoboVacuumBoardProps) {
  const sound = getRoboVacuumSound;
  useSoundCues(v, sound, roboSoundCuesFor(me));
  useSuiteBgm(sound, v.phase !== "ended", roboIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(v);
  const programming = v.phase === "program";
  const myPending = programming && pending.includes(me);
  const secLeft = deadlineMs && programming ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const map = MAPS[v.mapId];

  // ── my program draft (reset every round) ──
  const [draft, setDraft] = useState<{ stage: number; slots: (number | null)[] }>({ stage: v.stage, slots: Array(REGISTERS).fill(null) });
  const slots = draft.stage === v.stage ? draft.slots : Array<number | null>(REGISTERS).fill(null);
  const setSlots = useCallback((s: (number | null)[]) => setDraft({ stage: v.stage, slots: s }), [v.stage]);
  const [preview, setPreview] = useState(true);
  const submit = useCallback(
    (cards: number[]) => {
      if (!myPending || cards.length !== Math.min(REGISTERS, v.hands[me]?.length ?? 0)) return;
      sound().play("submit");
      onAction({ type: "PROGRAM", seat: me, stage: v.stage, cards });
    },
    [myPending, v.hands, v.stage, me, onAction, sound],
  );

  // last-5-s tick + lock in a full program at the buzzer
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || secLeft === null) return;
    if (secLeft <= 5 && secLeft > 0 && tickRef.current !== secLeft) {
      tickRef.current = secLeft;
      sound().play("tick");
    }
    const filled = slots.filter((x): x is number => x !== null);
    if (deadlineMs && deadlineMs - nowMs < 900 && filled.length === Math.min(REGISTERS, v.hands[me]?.length ?? 0)) submit(filled);
  }, [myPending, secLeft, sound, slots, deadlineMs, nowMs, submit, v.hands, me]);

  // ── replay of the last resolved round ──
  const rec = v.last;
  const replayKey = rec ? `${rec.round}` : "";
  const docksKey = v.docks.join(",");
  // the round's beats, recomputed only when a new round resolves (views refresh often)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const beats = useMemo(() => (rec ? beatsOf(v, rec) : []), [replayKey, v.mapId, docksKey]);
  const wantReplay = !!rec && (v.phase === "replay" || v.phase === "ended");
  const [rp, setRp] = useState<{ key: string; idx: number; done: boolean }>({ key: "", idx: -1, done: true });
  const [speed, setSpeedState] = useState<1 | 2>(readSpeed);
  const setSpeed = useCallback((x: 1 | 2) => {
    setSpeedState(x);
    try {
      window.localStorage.setItem(SPEED_KEY, String(x));
    } catch {
      /* private mode */
    }
  }, []);
  if (wantReplay && rp.key !== replayKey) setRp({ key: replayKey, idx: -1, done: false });
  const replaying = wantReplay && rp.key === replayKey && !rp.done;
  const finishedReplay = !wantReplay || (rp.key === replayKey && rp.done);

  useEffect(() => {
    if (!replaying) return;
    const idx = rp.idx;
    const wait = (idx < 0 || idx >= beats.length ? TUNING.replayHoldMs : replayBeatMs(beats[idx])) / speed;
    const id = window.setTimeout(() => {
      setRp((p) => (p.key !== replayKey ? p : idx >= beats.length ? { ...p, done: true } : { ...p, idx: idx + 1 }));
    }, wait);
    return () => window.clearTimeout(id);
  }, [replaying, rp.idx, beats, replayKey, speed]);

  // sounds per beat
  const playedRef = useRef("");
  useEffect(() => {
    if (!replaying) return;
    const tag = `${replayKey}:${rp.idx}`;
    if (playedRef.current === tag) return;
    playedRef.current = tag;
    const s = sound();
    if (rp.idx >= 0 && rp.idx < beats.length) {
      const b = beats[rp.idx];
      if (b.kind === "card" && b.seat !== undefined && (rp.idx === 0 || beats[rp.idx - 1].reg !== b.reg)) s.play("register", b.reg);
      const seen = new Set<string>();
      let n = 0;
      for (const e of b.ev) {
        const cue = cueForEvent(e, b.card);
        if (!cue || seen.has(cue.name) || n >= 4) continue;
        seen.add(cue.name);
        n++;
        window.setTimeout(() => s.play(cue.name, cue.arg), n * 70);
      }
    } else if (rp.idx >= beats.length && rec) {
      if (rec.end.reboot.length) s.play("reboot");
      if (rec.end.catTo !== rec.end.catFrom) window.setTimeout(() => s.play(Math.random() < 0.5 ? "cat" : "catMove"), 150);
      if (rec.end.spawned.length) window.setTimeout(() => s.play("dust"), 300);
    }
  }, [replaying, rp.idx, beats, replayKey, rec, sound]);

  // the round's replay finished → tell the room I'm ready (bots/server move on when everyone is)
  const readySentRef = useRef("");
  useEffect(() => {
    if (v.phase !== "replay" || !finishedReplay || v.ready[me]) return;
    const tag = `${v.stage}`;
    if (readySentRef.current === tag) return;
    readySentRef.current = tag;
    onAction({ type: "READY", seat: me, stage: v.stage });
  }, [v.phase, finishedReplay, v.ready, v.stage, me, onAction]);

  // victory fanfare once the final replay is over
  const fanfareRef = useRef(false);
  useEffect(() => {
    if (v.phase === "ended" && finishedReplay && !fanfareRef.current) {
      fanfareRef.current = true;
      sound().play("victory");
    }
  }, [v.phase, finishedReplay, sound]);

  // ── what the board shows ──
  const curBeat = replaying && rp.idx >= 0 && rp.idx < beats.length ? beats[rp.idx] : null;
  const snap: Snap = replaying ? (rp.idx < 0 ? rec!.start : curBeat ? curBeat.snap : v.board) : v.board;
  const fx = useMemo(() => fxForBeat(curBeat, `${replayKey}-${rp.idx}`), [curBeat, replayKey, rp.idx]);
  const shakeKey = curBeat && curBeat.ev.some((e) => HIT_EVENTS.includes(e.t) || (e.t === "move" && e.via === "push")) ? rp.idx + 1 : 0;

  // ── ghost path of my draft ──
  const ghost = useMemo<GhostPath | null>(() => {
    if (!programming || !preview || !myPending) return null;
    const mine = slots.map((x) => (x !== null ? DECK[x] : null));
    if (mine.every((k) => k === null)) return null;
    const programs = v.board.robots.map((_, i) => (i === me ? mine : Array<CardKind | null>(REGISTERS).fill(null)));
    const res = runRegisters(v.mapId, v.board, programs, v.firstSeat, v.docks, true);
    const points = [v.board.robots[me].pos];
    const marks: GhostPath["marks"] = [];
    let fell = false;
    for (let reg = 0; reg < REGISTERS; reg++) {
      const regBeats = res.beats.filter((b) => b.reg === reg);
      for (const b of regBeats) {
        const p = b.snap.robots[me].pos;
        if (points[points.length - 1] !== p) points.push(p);
        if (b.snap.robots[me].out) fell = true;
      }
      if (mine[reg] && regBeats.length) marks.push({ cell: regBeats[regBeats.length - 1].snap.robots[me].pos, reg });
    }
    return { points, marks, end: res.end.robots[me], fell };
  }, [programming, preview, myPending, slots, v.board, v.mapId, v.firstSeat, v.docks, me]);

  // ── log (round results only once the replay has shown them — no spoilers) ──
  const [log, setLog] = useState<{ k: string; text: string }[]>([]);
  const [logged, setLogged] = useState<{ key: string; round: number }>({ key: "", round: 0 });
  const logKey = v.phase === "program" ? `p${v.stage}` : finishedReplay ? `r${v.stage}` : "";
  if (logKey && logKey !== logged.key) {
    const lines: string[] = [];
    let round = logged.round;
    if (v.last && v.last.round > logged.round && (v.phase !== "program" || v.round > 1)) {
      lines.push(...roundLines(v, nameOf));
      round = v.last.round;
    }
    if (v.phase === "program") lines.push(`🃏 ${v.round}라운드 — 카드 ${REGISTERS}장을 몰래 꽂으세요 (선: ${nameOf(v.firstSeat)})`);
    setLogged({ key: logKey, round });
    if (lines.length) setLog((prev) => [...lines.reverse().map((text, i) => ({ k: `${logKey}-${i}`, text })), ...prev].slice(0, 24));
  }

  // register order chips for the current replay register
  const regOrder = useMemo(() => {
    if (!curBeat || !rec) return [];
    const firstOfReg = beats.findIndex((b) => b.reg === curBeat.reg);
    const before = firstOfReg <= 0 ? rec.start : beats[firstOfReg - 1].snap;
    return moveOrder(before, rec.firstSeat);
  }, [curBeat, rec, beats]);

  const myBot = v.board.robots[me];
  const nudgeDock = programming && myPending && !!myBot && !myBot.out && myBot.bin > 0 && (v.round >= v.options.rounds || (v.round >= 2 && myBot.banked === 0));
  const replayWait = deadlineMs && v.phase === "replay" ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const statusText = replaying
    ? curBeat
      ? curBeat.kind === "card"
        ? `▶ ${curBeat.reg + 1}번 칸 · ${nameOf(curBeat.seat!)} — ${curBeat.card ? `${CARDS[curBeat.card].icon} ${CARDS[curBeat.card].name}` : "(멈춤)"}`
        : curBeat.kind === "rail"
          ? `🚂 ${curBeat.reg + 1}번 칸 끝 — 장난감 레일이 움직여요`
          : `🌀 ${curBeat.reg + 1}번 칸 끝 — 회전 러그가 돌아요`
      : rp.idx < 0
        ? `🎴 ${rec?.round}라운드 프로그램 공개!`
        : "🌬️ 라운드 정리 — 추락한 로봇 복귀 · 고양이 이동 · 새 먼지"
    : programming
      ? myPending
        ? "🃏 카드 5장을 골라 실행 순서대로 꽂으세요"
        : `✔ 확정! 다른 로봇 기다리는 중 (${v.seatCount - pending.length}/${v.seatCount})`
      : v.phase === "replay"
        ? `⏳ 다른 사람이 아직 실행 장면을 보는 중 — 준비 ${v.seatCount - pending.length}/${v.seatCount}${replayWait !== null ? ` · 늦어도 ${replayWait}초 뒤 시작` : ""}`
        : "🏁 청소 끝!";

  return (
    <div className="relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-gradient-to-b from-[#263247] via-[#171d2b] to-[#0c1018] p-2 text-white sm:p-3">
      <style>{`
@keyframes rv-shake-a{0%,100%{transform:translate(0,0)}20%{transform:translate(-5px,2px)}40%{transform:translate(4px,-3px)}60%{transform:translate(-3px,1px)}80%{transform:translate(2px,-1px)}}
@keyframes rv-shake-b{0%,100%{transform:translate(0,0)}20%{transform:translate(5px,-2px)}40%{transform:translate(-4px,3px)}60%{transform:translate(3px,-1px)}80%{transform:translate(-2px,1px)}}
@keyframes rv-float{0%{transform:translateY(0) scale(.6);opacity:0}15%{transform:translateY(-6px) scale(1.15);opacity:1}100%{transform:translateY(-34px) scale(1);opacity:0}}
@keyframes rv-burst{0%{transform:scale(.3);opacity:1}100%{transform:scale(1.5);opacity:0}}
@keyframes rv-ring{0%{transform:scale(.3);opacity:.9}100%{transform:scale(1);opacity:0}}
@keyframes rv-spinr{0%{transform:scale(.4) rotate(0);opacity:1}100%{transform:scale(1) rotate(300deg);opacity:0}}
@keyframes rv-puff{0%{transform:scale(.4);opacity:.9}100%{transform:scale(1.8);opacity:0}}
@keyframes rv-flash{0%{transform:scale(.5);opacity:.95}100%{transform:scale(1.4);opacity:0}}
@keyframes rv-act{0%,100%{filter:drop-shadow(0 0 0 #fff)}50%{filter:drop-shadow(0 0 6px #fff)}}
@keyframes rv-chev{0%{opacity:.35}50%{opacity:1}100%{opacity:.35}}
.rv-float{animation:rv-float 1.1s ease-out forwards}
.rv-burst{animation:rv-burst .45s ease-out forwards}
.rv-suck{animation:rv-ring .7s ease-out reverse forwards}
.rv-spin{animation:rv-spinr .6s ease-out forwards}
.rv-puff{animation:rv-puff .6s ease-out forwards}
.rv-flash{animation:rv-flash .7s ease-out forwards}
.rv-acting{animation:rv-act .6s ease-in-out infinite}
.rv-chev{animation:rv-chev 1.2s ease-in-out infinite}
@keyframes rv-dock{0%,100%{box-shadow:0 0 0 0 rgba(252,211,77,.85);opacity:1}50%{box-shadow:0 0 0 7px rgba(252,211,77,0);opacity:.55}}
.rv-dockpulse{animation:rv-dock 1.1s ease-in-out infinite;z-index:3}
[data-reduce-motion] .rv-float,[data-reduce-motion] .rv-burst,[data-reduce-motion] .rv-acting{animation-duration:.01s}
`}</style>
      <MyTurnOverlay isMyTurn={myPending && !replaying} sound={false} label={v.seatCount > 1 ? SIMULTANEOUS_LABEL : undefined} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🤖</span>
          로봇청소기 대소동
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-teal-100">
            {map.emoji} {map.name} · {Math.min(v.round, v.options.rounds)}/{v.options.rounds}라운드
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>}
          <SuiteSoundHud suite={sound} icon="🤖" label="Dust Bunny Funk" preview="bank" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/30 px-2.5 py-1.5 text-xs font-semibold" aria-live="polite">
        <span className="break-keep">{statusText}</span>
        {replaying && (
          <span className="flex items-center gap-1">
            {Array.from({ length: REGISTERS }, (_, i) => (
              <i key={i} className={`h-2 w-4 rounded-full ${curBeat && curBeat.reg >= i ? "bg-teal-300" : "bg-white/15"}`} />
            ))}
            <button
              type="button"
              onClick={() => setSpeed(speed === 2 ? 1 : 2)}
              aria-pressed={speed === 2}
              title="실행 장면 재생 속도 (기억돼요)"
              className={`ml-1 rounded-full border px-2 py-0.5 text-[10px] tabular-nums ${speed === 2 ? "border-teal-300 bg-teal-400/20 text-teal-100" : "border-white/20 text-white/80 hover:border-white/50"}`}
            >
              ×{speed === 2 ? 2 : 1}
            </button>
            <button type="button" onClick={() => setRp((p) => ({ ...p, done: true }))} title="내 화면만 건너뛰어요 — 다음 라운드는 모두 준비되면 시작" className="rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-white/80 hover:border-white/50">
              ⏩ 건너뛰기
            </button>
          </span>
        )}
      </div>

      {v.round === 1 && programming && myPending && <CoachCard />}
      {programming && myPending && <BankNudge v={v} me={me} />}

      {replaying && rec && (
        <div className="flex flex-col gap-1 rounded-xl bg-black/25 p-1.5">
          {rec.programs.map((prog, seat) => (
            <div key={seat} className={`flex items-center gap-1 rounded-lg px-1 ${curBeat?.seat === seat ? "bg-white/10" : ""}`}>
              <SeatDot seat={seat} size={4} />
              <span className="w-14 truncate text-[10px] text-white/70"><SeatName>{nameOf(seat)}</SeatName></span>
              {regOrder.length > 0 && <span className="w-5 text-center text-[10px] font-black text-teal-200">{regOrder.indexOf(seat) >= 0 ? `${regOrder.indexOf(seat) + 1}째` : "—"}</span>}
              <div className="flex gap-0.5">
                {prog.map((k, i) => (
                  <div key={i} className={`rounded-lg ${curBeat && curBeat.reg === i ? "ring-2 ring-teal-300" : curBeat && curBeat.reg > i ? "opacity-45" : ""}`}>
                    <CardFace kind={k} small />
                  </div>
                ))}
              </div>
            </div>
          ))}
          <p className="text-center text-[10px] text-white/45">같은 칸에서는 먼지통이 가벼운 로봇부터 · 같으면 선({nameOf(rec.firstSeat)})부터 돌아가며</p>
        </div>
      )}

      <BoardView v={v} snap={snap} catNext={programming ? v.catNext : -1} me={me} actingSeat={curBeat?.seat ?? null} fx={fx} ghost={ghost} shakeKey={shakeKey} pulseDock={nudgeDock} />

      <Roster v={v} snap={snap} me={me} nameOf={nameOf} showStatus={!replaying && v.phase !== "ended"} />

      {programming && myPending && <ProgramPanel v={v} me={me} secLeft={secLeft} onSubmit={submit} slots={slots} setSlots={setSlots} preview={preview} setPreview={setPreview} />}
      {programming && !myPending && v.programs[me] && (
        <div className={PANEL}>
          <div className={H}>
            <span>🔒 내 프로그램 (확정)</span>
            <span className="font-normal text-white/55">모두 확정하면 동시에 출발</span>
          </div>
          <div className="flex justify-center gap-1.5">
            {v.programs[me]!.map((c, i) => (
              <CardFace key={i} kind={DECK[c]} small badge={String(i + 1)} />
            ))}
          </div>
        </div>
      )}

      {v.phase === "ended" && finishedReplay && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      <div className={PANEL}>
        <div className={H}>
          <span>📜 기록</span>
          <span className="font-normal text-white/50">
            {map.emoji} {map.name}: {map.blurb}
          </span>
        </div>
        <ul className="flex max-h-36 flex-col gap-0.5 overflow-y-auto text-[11px] text-white/75">
          {log.map((l) => (
            <li key={l.k} className="break-keep">
              {l.text}
            </li>
          ))}
        </ul>
      </div>

      <Legend />
    </div>
  );
}

function Legend() {
  const items: [string, string][] = [
    ["⚡", "내 충전기 — 들어오면 먼지통을 비워 점수"],
    ["🟨", "계단 — 빠지면 먼지통 잃고 이번 라운드 끝"],
    ["💧", "젖은 바닥 — 멈추지 못하고 한 칸 더 미끄러짐"],
    ["🚂", "장난감 레일 — 칸마다 화살표 쪽으로 1칸"],
    ["↻↺", "회전 러그 — 칸마다 그쪽으로 90° 회전"],
    ["🧦", "양말 — 빨아들이면 다음 카드 1장 엉켜서 무효"],
    ["🐈", "고양이 — 못 지나감, 라운드마다 🐾로 이동하며 털 남김"],
  ];
  return (
    <details className="rounded-xl bg-black/20 px-2.5 py-1.5 text-[11px] text-white/70">
      <summary className="cursor-pointer font-semibold text-white/80">🗺️ 바닥 기호 보기</summary>
      <ul className="mt-1 grid gap-0.5 sm:grid-cols-2">
        {items.map(([i, t]) => (
          <li key={i}>
            <b className="mr-1">{i}</b>
            {t}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-white/50">카드 — {(Object.keys(CARDS) as CardKind[]).map((k) => `${CARDS[k].icon} ${CARDS[k].name}`).join(" · ")}</p>
    </details>
  );
}

export { fxForBeat };
