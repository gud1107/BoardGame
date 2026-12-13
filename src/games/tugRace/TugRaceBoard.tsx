"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  beatAt,
  COMBO_CAP,
  comboMult,
  COUNT_BEATS,
  GRADE_INFO,
  gradeOf,
  HEAVE_MULT,
  HEAVE_ONE_HAND,
  isHeaveBeat,
  nearestBeat,
  SEAT_COLORS,
  SEAT_SYMBOLS,
  SET_BEATS,
  SETS_INFO,
  SYNC_MIN_PLAYERS,
  TEAM_INFO,
  TWO_HAND_WINDOW_MS,
  teamOf,
  WIN_LINE,
  type Grade,
  type Team,
} from "./data";
import { teamSizes, type TugAction, type TugState } from "./engine";
import { getTugRaceSound } from "./tugRaceSound";
import RulebookModal from "./RulebookModal";

/**
 * 줄다리기 레이스 보드: 운동장 그림(줄·깃발·선수·관중) + 박자 줄 + 왼손/오른손 "당겨!" 버튼 (영차엔 두 손 같이).
 *
 * 박자 오차는 여기서 잰다 (룰북 §5). 세트 첫 박자 시각 `state.pullAt`(방장 시계)을 `clockOffset`(방장 − 내 시계)으로
 * 내 시계에 옮기고, 세트가 시작될 때 그 값을 고정한다 — 세트 도중에 박자가 튀지 않게. 누른 순간(`pointerdown`의
 * `timeStamp`, 키는 `keydown`)과 가장 가까운 박자의 차이를 보낸다.
 */

export interface TugRaceBoardProps {
  state: TugState;
  mySeat: number;
  names: string[];
  botSeats: Set<number>;
  /** 방장 시계 − 내 시계 (ms). 방장은 0. */
  clockOffset: number;
  onAction: (a: TugAction) => void;
}

/** 박자 줄에 보이는 앞날 (ms) */
const LANE_AHEAD = 1600;
const LANE_BEHIND = 250;
const HIT_X = 14; // %

function useLocalPullAt(state: TugState, clockOffset: number): number {
  const [frozen, setFrozen] = useState(() => ({ pullAt: state.pullAt, local: state.pullAt - clockOffset }));
  if (frozen.pullAt !== state.pullAt) {
    const next = { pullAt: state.pullAt, local: state.pullAt - clockOffset };
    setFrozen(next);
    return next.local;
  }
  return frozen.local;
}

/** 이벤트 시각을 Date.now 기준 ms로 (pointer/key 이벤트의 timeStamp는 performance.now 기준). */
function eventWallTime(e?: { timeStamp: number }): number {
  const now = Date.now();
  if (!e || typeof performance === "undefined" || !(e.timeStamp > 0)) return now;
  const lag = performance.now() - e.timeStamp;
  return lag >= 0 && lag < 200 ? now - lag : now;
}

/* ── 박자 줄 (자기만 다시 그린다) ─────────────────────────────────── */

function BeatLane({ localPullAt, active, onBeat }: { localPullAt: number; active: boolean; onBeat: (beat: number) => void }) {
  const [now, setNow] = useState(() => Date.now());
  const lastBeat = useRef<number>(-COUNT_BEATS - 1);
  const onBeatRef = useRef(onBeat);
  useEffect(() => {
    onBeatRef.current = onBeat;
  }, [onBeat]);
  useEffect(() => {
    lastBeat.current = -COUNT_BEATS - 1;
  }, [localPullAt]);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const loop = () => {
      const t = Date.now();
      setNow(t);
      // 지나간 박자마다 소리 (준비 박자 포함)
      const cur = nearestBeat(t - localPullAt);
      const curAt = localPullAt + beatAt(cur);
      const passed = t >= curAt ? cur : cur - 1;
      if (passed > lastBeat.current && passed < SET_BEATS) {
        if (passed - lastBeat.current <= 2) onBeatRef.current(passed);
        lastBeat.current = passed;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, localPullAt]);

  const rel = now - localPullAt;
  const first = Math.max(-COUNT_BEATS, nearestBeat(rel - LANE_BEHIND) - 1);
  const dots: { beat: number; x: number }[] = [];
  for (let b = first; b < SET_BEATS; b++) {
    const dt = beatAt(b) - rel;
    if (dt < -LANE_BEHIND) continue;
    if (dt > LANE_AHEAD) break;
    dots.push({ beat: b, x: HIT_X + (dt / LANE_AHEAD) * (100 - HIT_X - 4) });
  }
  const sinceBeat = rel - beatAt(nearestBeat(rel));
  const pulse = Math.max(0, 1 - Math.abs(sinceBeat) / 120);

  return (
    <div className="relative h-14 w-full overflow-hidden rounded-xl border border-white/10 bg-slate-900/80" aria-hidden>
      <div className="absolute inset-y-0 left-0 right-0 my-auto h-1 bg-white/10" style={{ top: "50%" }} />
      <div
        className="absolute top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-amber-300"
        style={{ left: `${HIT_X}%`, boxShadow: `0 0 ${8 + pulse * 18}px rgba(252,211,77,${0.3 + pulse * 0.6})` }}
      />
      {dots.map((d) =>
        d.beat < 0 ? (
          <div key={d.beat} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-xs font-black text-white/60" style={{ left: `${d.x}%` }}>
            {COUNT_BEATS + d.beat + 1 <= COUNT_BEATS ? COUNT_BEATS + d.beat + 1 : ""}
          </div>
        ) : isHeaveBeat(d.beat) ? (
          <div key={d.beat} className="absolute top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-amber-400 text-[10px] font-black text-slate-900 shadow-[0_0_10px_rgba(251,191,36,0.8)]" style={{ left: `${d.x}%` }}>
            영차
          </div>
        ) : (
          <div key={d.beat} className="absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/80 bg-white/30" style={{ left: `${d.x}%` }} />
        ),
      )}
    </div>
  );
}

/** 운동장 이름표용: 봇 배지·[Lv.N] 떼고 앞 5글자 ("🤖 [Lv.6] AI 봇 1" → "봇 1"). */
const shortName = (name: string): string => name.replace(/^\S*\s*\[Lv\.?\d+\]\s*(AI\s*)?/, "").replace(/^🤖\s*(AI\s*)?/, "").slice(0, 5);

/* ── 운동장 ──────────────────────────────────────────────────────── */

export type BeatFx = { beat: number; key: number } | null;

/** 관중 머리 — 자리가 매번 같도록 고정 표 (x, 높이 흔들림, 색 단계). */
const CROWD = Array.from({ length: 30 }, (_, i) => ({ x: 8 + i * 13.2, dy: (i * 7) % 5, shade: i % 3 }));
const CROWD_SHADES: Record<Team, string[]> = { 0: ["#fca5a5", "#f87171", "#fecaca"], 1: ["#93c5fd", "#60a5fa", "#bfdbfe"] };
const SKIN = ["#fde2c4", "#f1c27d", "#e0ac69"];

function Field({
  state,
  mySeat,
  names,
  flashes,
  beatFx,
  syncKey,
}: {
  state: TugState;
  mySeat: number;
  names: string[];
  flashes: Record<number, { grade: Grade; key: number }>;
  beatFx: BeatFx;
  /** 새 호흡 착착이면 바뀌는 값 */
  syncKey: number;
}) {
  const W = 400;
  const H = 180;
  const cx = W / 2;
  const ROPE_Y = 106;
  const FOOT_Y = 126;
  const scale = 118 / WIN_LINE;
  const shift = state.rope * scale;
  const seats = Array.from({ length: state.playerCount }, (_, i) => i);
  const red = seats.filter((p) => teamOf(p) === 0);
  const blue = seats.filter((p) => teamOf(p) === 1);
  const n = Math.max(red.length, blue.length);
  const gap = Math.min(34, 150 / Math.max(1, n));
  const lean = Math.min(1, Math.abs(state.rope) / WIN_LINE);
  const lastSet = state.sets.at(-1);
  const ended = state.phase === "setEnd" && lastSet ? lastSet : null;
  const heave = state.phase === "pull" && beatFx !== null && beatFx.beat >= 0 && isHeaveBeat(beatFx.beat);
  const danger = Math.abs(state.rope) >= WIN_LINE * 0.7 ? (state.rope < 0 ? 0 : 1) : null;
  const sync = state.sync;

  const figure = (seat: number, idx: number, team: Team) => {
    const dir = team === 0 ? -1 : 1;
    const x = cx + dir * (34 + idx * gap);
    const winning = (team === 0 ? state.rope < 0 : state.rope > 0) && state.rope !== 0;
    const tilt = dir * (16 + (winning ? 10 : 4) * (0.5 + lean));
    const color = SEAT_COLORS[seat];
    const f = flashes[seat];
    const hit = f && f.grade !== "miss" && f.grade !== "slip";
    // 세트 끝: 진 팀은 가운데 진흙 쪽으로 고꾸라지고, 이긴 팀은 폴짝
    const endClass = ended && ended.winner !== null ? (ended.winner === team ? "tug-cheer" : dir < 0 ? "tug-fall-l" : "tug-fall-r") : "";
    const motion = hit ? (dir < 0 ? "tug-yank-l" : "tug-yank-r") : f?.grade === "slip" ? "tug-slip" : "";
    return (
      <g key={seat} transform={"translate(" + x + " " + FOOT_Y + ")"}>
        <g className={endClass} style={{ transformBox: "fill-box", transformOrigin: "50% 100%", animationDelay: idx * 60 + "ms" }}>
          {/* 그림자 */}
          <ellipse cx={0} cy={15} rx={9} ry={2.5} fill="#052e16" opacity={0.35} />
          <g key={f?.key ?? "idle"} className={motion} style={{ transformBox: "fill-box", transformOrigin: "50% 100%" }}>
            <g transform={"rotate(" + tilt + ")"}>
              <line x1={0} y1={0} x2={0} y2={-30} stroke={color} strokeWidth={7} strokeLinecap="round" />
              {/* 머리띠 + 얼굴 */}
              <circle cx={0} cy={-40} r={10} fill={SKIN[seat % SKIN.length]} stroke={seat === mySeat ? "#fde047" : "#0f172a"} strokeWidth={seat === mySeat ? 3 : 1.5} />
              <path d="M -10 -44 Q 0 -50 10 -44" stroke={color} strokeWidth={4} fill="none" />
              <text x={0} y={-36} textAnchor="middle" fontSize={9} fill={color} fontWeight={900} stroke="#0f172a" strokeWidth={0.6}>
                {SEAT_SYMBOLS[seat]}
              </text>
              {/* 두 팔이 줄을 잡는다 */}
              <line x1={0} y1={-22} x2={-dir * 14} y2={-20 + (ROPE_Y - FOOT_Y + 20) * 0.5} stroke={color} strokeWidth={4.5} strokeLinecap="round" />
              <line x1={0} y1={-16} x2={-dir * 18} y2={-14 + (ROPE_Y - FOOT_Y + 14) * 0.5} stroke={color} strokeWidth={4.5} strokeLinecap="round" opacity={0.85} />
            </g>
            <line x1={-5} y1={0} x2={-8 + dir * 6} y2={14} stroke="#1e293b" strokeWidth={5} strokeLinecap="round" />
            <line x1={5} y1={0} x2={2 + dir * 6} y2={14} stroke="#1e293b" strokeWidth={5} strokeLinecap="round" />
          </g>
          {/* 발밑 흙먼지 */}
          {hit && (
            <g key={"d" + f.key} className="tug-dust">
              <circle cx={dir * 10} cy={13} r={3.5} fill="#a16207" opacity={0.55} />
              <circle cx={dir * 16} cy={10} r={2.5} fill="#ca8a04" opacity={0.45} />
              <circle cx={dir * 6} cy={9} r={2} fill="#a16207" opacity={0.4} />
            </g>
          )}
          <text x={0} y={32} textAnchor="middle" fontSize={9} fill="#fff" stroke="#0f172a" strokeWidth={2.5} paintOrder="stroke" fontWeight={700}>
            {seat === mySeat ? "나" : shortName(names[seat] ?? "")}
          </text>
        </g>
        {f && (
          <text key={f.key} x={0} y={-62} textAnchor="middle" fontSize={11} fontWeight={900} fill={GRADE_INFO[f.grade].color} stroke="#0f172a" strokeWidth={3} paintOrder="stroke" className="tug-pop">
            {GRADE_INFO[f.grade].label}
          </text>
        )}
      </g>
    );
  };

  return (
    <svg
      viewBox={"0 0 " + W + " " + H}
      className="w-full select-none rounded-2xl"
      role="img"
      aria-label={"줄 위치: " + (state.rope < 0 ? "홍팀 쪽" : state.rope > 0 ? "청팀 쪽" : "가운데") + " " + Math.abs(Math.round(state.rope))}
    >
      <defs>
        <linearGradient id="tug-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#bae6fd" />
        </linearGradient>
        <linearGradient id="tug-grass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4ade80" />
          <stop offset="1" stopColor="#15803d" />
        </linearGradient>
        <radialGradient id="tug-mud" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#57260b" />
          <stop offset="1" stopColor="#92400e" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill="url(#tug-sky)" />
      <circle cx={360} cy={22} r={13} fill="#fde047" opacity={0.9} />
      {/* 만국기 — 박자마다 살랑 */}
      <g key={"flags-" + (beatFx?.key ?? 0)} className="tug-sway">
        <path d={"M 0 10 Q " + cx + " 30 " + W + " 10"} stroke="#475569" strokeWidth={1} fill="none" />
        {Array.from({ length: 16 }, (_, i) => {
          const fx = 12 + i * 24.5;
          const fy = 10 + 20 * (1 - Math.pow((fx - cx) / cx, 2)) * 0.98;
          const c = ["#ef4444", "#facc15", "#3b82f6", "#22c55e", "#f97316", "#a855f7"][i % 6];
          return <path key={i} d={"M " + (fx - 6) + " " + (fy - 1) + " L " + (fx + 6) + " " + (fy - 1) + " L " + fx + " " + (fy + 9) + " Z"} fill={c} opacity={0.9} />;
        })}
      </g>
      {/* 관중석 — 박자에 맞춰 들썩, 이기는 쪽 응원석이 더 크게 */}
      <rect y={62} width={W} height={36} fill="#64748b" opacity={0.55} />
      <rect y={94} width={W} height={4} fill="#334155" opacity={0.6} />
      <g key={"crowd-" + (beatFx?.key ?? 0)}>
        {CROWD.map((c, i) => {
          const team: Team = c.x < cx ? 0 : 1;
          const loud = (team === 0 && state.rope < -15) || (team === 1 && state.rope > 15);
          return (
            <g key={i} className={state.phase === "pull" || ended ? (loud ? "tug-hop-big" : "tug-hop") : ""} style={{ animationDelay: (i % 4) * 25 + "ms" }}>
              <rect x={c.x - 4.5} y={80 + c.dy} width={9} height={14} rx={3} fill={CROWD_SHADES[team][c.shade]} />
              <circle cx={c.x} cy={76 + c.dy} r={4.2} fill={SKIN[i % SKIN.length]} />
              {loud && <line x1={c.x + 3} y1={80 + c.dy} x2={c.x + 7} y2={70 + c.dy} stroke={CROWD_SHADES[team][c.shade]} strokeWidth={2.4} strokeLinecap="round" />}
            </g>
          );
        })}
      </g>
      <rect y={98} width={W} height={H - 98} fill="url(#tug-grass)" />
      {/* 잔디 줄무늬 */}
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x={i * 50} y={98} width={25} height={H - 98} fill="#ffffff" opacity={0.05} />
      ))}
      {/* 가운데 진흙 웅덩이 (고정) */}
      <ellipse cx={cx} cy={FOOT_Y + 14} rx={30} ry={9} fill="url(#tug-mud)" />
      {ended?.pulledOver && (
        <g className="tug-splash">
          {[-22, -12, -4, 6, 14, 24].map((dx, i) => (
            <circle key={i} cx={cx + dx} cy={FOOT_Y + 8 - (i % 3) * 5} r={2.4 + (i % 2)} fill="#78350f" />
          ))}
        </g>
      )}
      {/* 끝선 (줄 깃발이 여기 닿으면 그 팀이 세트 승리) — 가까워지면 번쩍 */}
      {([0, 1] as Team[]).map((t) => {
        const lx = cx + (t === 0 ? -118 : 118);
        return (
          <g key={t}>
            {danger === t && <rect x={lx - 7} y={100} width={14} height={H - 100} fill={TEAM_INFO[t].color} className="tug-glow" />}
            <line x1={lx} y1={100} x2={lx} y2={H} stroke={TEAM_INFO[t].color} strokeWidth={3} strokeDasharray="5 4" />
            <text x={lx} y={H - 4} textAnchor="middle" fontSize={8} fill="#fff" fontWeight={700} stroke="#0f172a" strokeWidth={2} paintOrder="stroke">
              {t === 0 ? "🔴 홍팀 선" : "청팀 선 🔵"}
            </text>
          </g>
        );
      })}
      <g style={{ transform: "translateX(" + shift + "px)", transition: "transform 140ms ease-out" }}>
        {/* 줄 — 누가 당길 때마다 팽팽하게 튕긴다 */}
        <g key={"rope-" + state.seq} className={state.phase === "pull" ? "tug-twang" : ""} style={{ transformBox: "fill-box", transformOrigin: "50% 50%" }}>
          <path d={"M -60 " + ROPE_Y + " Q " + cx + " " + (ROPE_Y + 3) + " " + (W + 60) + " " + ROPE_Y} stroke="#78350f" strokeWidth={5} fill="none" />
          <path d={"M -60 " + ROPE_Y + " Q " + cx + " " + (ROPE_Y + 3) + " " + (W + 60) + " " + ROPE_Y} stroke="#fde68a" strokeWidth={2} strokeDasharray="4 4" fill="none" />
        </g>
        {sync && (
          <path
            key={"sync-" + syncKey}
            d={sync.team === 0 ? "M 0 " + ROPE_Y + " L " + cx + " " + (ROPE_Y + 1.5) : "M " + cx + " " + (ROPE_Y + 1.5) + " L " + W + " " + ROPE_Y}
            stroke={TEAM_INFO[sync.team].color}
            strokeWidth={7}
            strokeLinecap="round"
            className="tug-flash"
          />
        )}
        {/* 가운데 깃발 */}
        <line x1={cx} y1={ROPE_Y + 1} x2={cx} y2={ROPE_Y - 30} stroke="#334155" strokeWidth={2} />
        <path d={"M " + cx + " " + (ROPE_Y - 30) + " L " + (cx + 18) + " " + (ROPE_Y - 24) + " L " + cx + " " + (ROPE_Y - 17) + " Z"} fill="#fbbf24" stroke="#92400e" strokeWidth={1} />
        {red.map((p, i) => figure(p, i, 0))}
        {blue.map((p, i) => figure(p, i, 1))}
      </g>
      {heave && (
        <text key={"heave-" + beatFx?.key} x={cx} y={56} textAnchor="middle" fontSize={30} fontWeight={900} fill="#fbbf24" stroke="#7c2d12" strokeWidth={5} paintOrder="stroke" className="tug-heave">
          영차!
        </text>
      )}
      {sync && syncKey > 0 && (
        <text
          key={"synct-" + syncKey}
          x={cx + (sync.team === 0 ? -80 : 80)}
          y={60}
          textAnchor="middle"
          fontSize={14}
          fontWeight={900}
          fill="#fff"
          stroke={TEAM_INFO[sync.team].color}
          strokeWidth={5}
          paintOrder="stroke"
          className="tug-pop-long"
        >
          🤝 호흡 착착!
        </text>
      )}
    </svg>
  );
}

/* ── 보드 ────────────────────────────────────────────────────────── */

type Hand = "L" | "R";
const KEY_HAND: Record<string, Hand> = { KeyF: "L", KeyD: "L", Space: "L", KeyJ: "R", KeyK: "R", Enter: "R" };

const CSS = [
  "@keyframes tug-pop{0%{opacity:0;transform:translateY(6px) scale(.8)}20%{opacity:1;transform:translateY(0) scale(1.1)}100%{opacity:0;transform:translateY(-10px)}}",
  ".tug-pop{animation:tug-pop .7s ease-out forwards}",
  ".tug-pop-long{animation:tug-pop 1.3s ease-out forwards}",
  "@keyframes tug-yank-l{0%{transform:translateX(0) rotate(0)}35%{transform:translateX(-5px) rotate(-11deg)}100%{transform:translateX(0) rotate(0)}}",
  "@keyframes tug-yank-r{0%{transform:translateX(0) rotate(0)}35%{transform:translateX(5px) rotate(11deg)}100%{transform:translateX(0) rotate(0)}}",
  ".tug-yank-l{animation:tug-yank-l .32s ease-out}.tug-yank-r{animation:tug-yank-r .32s ease-out}",
  "@keyframes tug-slip{0%,100%{transform:translateY(0)}30%{transform:translateY(3px) rotate(6deg)}60%{transform:translateY(1px) rotate(-6deg)}}",
  ".tug-slip{animation:tug-slip .4s ease-out}",
  "@keyframes tug-dust{0%{opacity:.9;transform:translate(0,0) scale(.6)}100%{opacity:0;transform:translate(0,-6px) scale(1.6)}}",
  ".tug-dust{animation:tug-dust .45s ease-out forwards;transform-box:fill-box;transform-origin:center}",
  "@keyframes tug-twang{0%{transform:scaleY(1)}25%{transform:scaleY(.55) translateY(-1px)}55%{transform:scaleY(1.25)}100%{transform:scaleY(1)}}",
  ".tug-twang{animation:tug-twang .25s ease-out}",
  "@keyframes tug-hop{0%,100%{transform:translateY(0)}30%{transform:translateY(-2px)}}",
  "@keyframes tug-hop-big{0%,100%{transform:translateY(0)}30%{transform:translateY(-5px)}}",
  ".tug-hop{animation:tug-hop .3s ease-out}.tug-hop-big{animation:tug-hop-big .3s ease-out}",
  "@keyframes tug-sway{0%,100%{transform:translateY(0)}40%{transform:translateY(1.5px)}}",
  ".tug-sway{animation:tug-sway .35s ease-out}",
  "@keyframes tug-shake{0%,100%{transform:translate(0,0)}20%{transform:translate(-3px,1px)}40%{transform:translate(3px,-1px)}60%{transform:translate(-2px,0)}80%{transform:translate(2px,1px)}}",
  ".tug-shake{animation:tug-shake .3s ease-out}",
  "@keyframes tug-heave{0%{opacity:0;transform:scale(.5)}25%{opacity:1;transform:scale(1.15)}70%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.05)}}",
  ".tug-heave{animation:tug-heave .6s ease-out forwards;transform-box:fill-box;transform-origin:center}",
  "@keyframes tug-glow{0%,100%{opacity:.15}50%{opacity:.55}}",
  ".tug-glow{animation:tug-glow .6s ease-in-out infinite}",
  "@keyframes tug-flash{0%{opacity:.95}100%{opacity:0}}",
  ".tug-flash{animation:tug-flash .7s ease-out forwards}",
  "@keyframes tug-fall-l{0%{transform:rotate(0)}60%{transform:translateX(10px) rotate(60deg)}100%{transform:translateX(12px) translateY(4px) rotate(80deg)}}",
  "@keyframes tug-fall-r{0%{transform:rotate(0)}60%{transform:translateX(-10px) rotate(-60deg)}100%{transform:translateX(-12px) translateY(4px) rotate(-80deg)}}",
  ".tug-fall-l{animation:tug-fall-l .7s ease-in forwards}.tug-fall-r{animation:tug-fall-r .7s ease-in forwards}",
  "@keyframes tug-cheer{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}",
  ".tug-cheer{animation:tug-cheer .45s ease-in-out infinite}",
  "@keyframes tug-splash{0%{opacity:0;transform:translateY(6px)}30%{opacity:1;transform:translateY(-6px)}100%{opacity:0;transform:translateY(4px)}}",
  ".tug-splash{animation:tug-splash .9s ease-out .35s both}",
  "@keyframes tug-hint{0%,100%{box-shadow:0 0 0 0 rgba(251,191,36,.0)}50%{box-shadow:0 0 0 4px rgba(251,191,36,.8)}}",
  ".tug-hint{animation:tug-hint .4s ease-in-out infinite}",
  "@media (prefers-reduced-motion: reduce){.tug-shake,.tug-twang,.tug-hop,.tug-hop-big,.tug-sway,.tug-cheer,.tug-glow,.tug-hint{animation:none}}",
].join("");

export default function TugRaceBoard({ state, mySeat, names, botSeats, clockOffset, onAction }: TugRaceBoardProps) {
  const sound = getTugRaceSound;
  const myTeam = teamOf(mySeat);
  const [rulebook, setRulebook] = useState(false);
  const localPullAt = useLocalPullAt(state, clockOffset);
  const pulling = state.phase === "pull";
  const laneActive = state.phase === "count" || state.phase === "pull";

  /* ── 내 입력 (두 손) ──────────────────────────────────────────── */
  const myLast = useRef<{ pullAt: number; beat: number }>({ pullAt: -1, beat: -1 });
  /** 영차 박자의 첫 손 — TWO_HAND_WINDOW_MS 동안 다른 손을 기다린다 */
  const pending = useRef<{ beat: number; off: number; hand: Hand; timer: number } | null>(null);
  /** 보통 박자에서 마지막으로 보낸 손 — 바로 뒤 다른 손은 헛손질이 아니라 한 번으로 친다 */
  const lastSent = useRef<{ beat: number; hand: Hand; at: number } | null>(null);
  const [mine, setMine] = useState<{ grade: Grade; off: number; both: boolean; key: number } | null>(null);
  const [held, setHeld] = useState<Record<Hand, boolean>>({ L: false, R: false });

  const send = useCallback(
    (beat: number, off: number, both: boolean, grade: Grade, playSound: boolean) => {
      onAction(both ? { type: "pull", seat: mySeat, beat, off, both: true } : { type: "pull", seat: mySeat, beat, off });
      if (playSound) sound().play(grade);
      if (both) sound().play("heave");
      setMine({ grade, off, both, key: Date.now() });
    },
    [mySeat, onAction, sound],
  );

  const flushPending = useCallback(() => {
    const p = pending.current;
    if (!p) return;
    window.clearTimeout(p.timer);
    pending.current = null;
    send(p.beat, p.off, false, gradeOf(p.off), false);
  }, [send]);
  useEffect(() => () => {
    if (pending.current) window.clearTimeout(pending.current.timer);
  }, []);

  const pullNow = useCallback(
    (hand: Hand, e?: { timeStamp: number }) => {
      if (state.phase !== "pull" && state.phase !== "count") return;
      const wall = eventWallTime(e);
      const t = wall - localPullAt;
      const beat = nearestBeat(t);
      if (beat < 0 || beat >= SET_BEATS) return;
      const off = Math.round(t - beatAt(beat));
      if (myLast.current.pullAt !== state.pullAt) {
        myLast.current = { pullAt: state.pullAt, beat: -1 };
        lastSent.current = null;
      }

      const p = pending.current;
      if (p && p.beat === beat && p.hand !== hand) {
        // 두 손 같이! — 첫 손의 오차로 보낸다
        window.clearTimeout(p.timer);
        pending.current = null;
        send(beat, p.off, true, gradeOf(p.off), false);
        return;
      }
      if (p) flushPending();
      const ls = lastSent.current;
      if (ls && ls.beat === beat && ls.hand !== hand && wall - ls.at <= TWO_HAND_WINDOW_MS) return;
      if (beat < myLast.current.beat) return;

      const grade: Grade = beat === myLast.current.beat ? "slip" : gradeOf(off);
      myLast.current.beat = beat;
      lastSent.current = { beat, hand, at: wall };
      if (grade !== "slip" && isHeaveBeat(beat)) {
        sound().play(grade);
        pending.current = { beat, off, hand, timer: window.setTimeout(flushPending, TWO_HAND_WINDOW_MS) };
        return;
      }
      send(beat, off, false, grade, true);
    },
    [state.phase, state.pullAt, localPullAt, send, flushPending, sound],
  );

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const hand = KEY_HAND[e.code];
      if (hand) {
        e.preventDefault();
        setHeld((h) => ({ ...h, [hand]: true }));
        pullNow(hand, e);
      }
    };
    const up = (e: KeyboardEvent) => {
      const hand = KEY_HAND[e.code];
      if (hand) setHeld((h) => ({ ...h, [hand]: false }));
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [pullNow]);

  /* ── 다른 사람 판정 팝업 ───────────────────────────────────────── */
  const [flashes, setFlashes] = useState<Record<number, { grade: Grade; key: number }>>({});
  const seenSeq = useRef<number[]>([]);
  useEffect(() => {
    const next: Record<number, { grade: Grade; key: number }> = {};
    let changed = false;
    state.live.forEach((l, seat) => {
      if (l.lastGrade && l.lastSeq !== seenSeq.current[seat]) {
        seenSeq.current[seat] = l.lastSeq;
        next[seat] = { grade: l.lastGrade, key: l.lastSeq };
        changed = true;
      }
    });
    if (!changed) return;
    const id = window.setTimeout(() => setFlashes((f) => ({ ...f, ...next })), 0);
    return () => window.clearTimeout(id);
  }, [state.live]);

  /* ── 호흡 착착 ─────────────────────────────────────────────────── */
  const syncSeq = state.sync?.seq ?? 0;
  const syncTeam = state.sync?.team ?? null;
  const seenSync = useRef(0);
  const [syncKey, setSyncKey] = useState(0);
  useEffect(() => {
    if (!syncSeq || syncSeq === seenSync.current) return;
    seenSync.current = syncSeq;
    if (syncTeam === myTeam) sound().play("combo");
    const id = window.setTimeout(() => setSyncKey(syncSeq), 0);
    return () => window.clearTimeout(id);
  }, [syncSeq, syncTeam, myTeam, sound]);

  /* ── 소리 · 박자 연출 ──────────────────────────────────────────── */
  useSuiteBgm(sound, state.phase !== "finished", pulling ? 1 : 0);
  const [beatFx, setBeatFx] = useState<BeatFx>(null);
  const beatKey = useRef(0);
  const onBeat = useCallback(
    (beat: number) => {
      if (beat < 0) sound().play("count");
      else if (beat === 0) sound().play("whistle");
      else sound().play(isHeaveBeat(beat) ? "heave" : "beat");
      beatKey.current += 1;
      setBeatFx({ beat, key: beatKey.current });
    },
    [sound],
  );
  const prev = useRef(state);
  useEffect(() => {
    const p = prev.current;
    prev.current = state;
    if (p.phase === state.phase) return;
    if (state.phase === "setEnd") {
      const last = state.sets.at(-1);
      if (last?.pulledOver) sound().play("over");
      if (last && last.winner !== null) sound().play(last.winner === myTeam ? "setWin" : "setLose");
    }
  }, [state, sound, myTeam]);
  const myCombo = state.live[mySeat]?.combo ?? 0;
  const prevCombo = useRef(0);
  useEffect(() => {
    if (myCombo === COMBO_CAP && prevCombo.current < COMBO_CAP) sound().play("combo");
    prevCombo.current = myCombo;
  }, [myCombo, sound]);

  /* ── 화면 ──────────────────────────────────────────────────────── */
  const [redN, blueN] = teamSizes(state.playerCount);
  const lastSet = state.sets.at(-1);
  const leaning = state.rope === 0 ? null : state.rope < 0 ? 0 : 1;
  const leadText = leaning === null ? "팽팽!" : leaning === myTeam ? "우리 쪽으로 오고 있어요!" : "밀리고 있어요 — 박자에 맞춰!";
  /** 다음 박자가 영차 — 두 손 준비 */
  const heaveNext = laneActive && beatFx !== null && beatFx.beat + 1 >= 0 && isHeaveBeat(beatFx.beat + 1);
  const syncOn = state.playerCount >= SYNC_MIN_PLAYERS;

  const handButton = (hand: Hand) => (
    <button
      type="button"
      onPointerDown={(e) => {
        e.preventDefault();
        setHeld((h) => ({ ...h, [hand]: true }));
        pullNow(hand, e.nativeEvent);
      }}
      onPointerUp={() => setHeld((h) => ({ ...h, [hand]: false }))}
      onPointerLeave={() => setHeld((h) => ({ ...h, [hand]: false }))}
      onPointerCancel={() => setHeld((h) => ({ ...h, [hand]: false }))}
      disabled={!laneActive}
      className={"relative flex h-24 flex-1 touch-none select-none flex-col items-center justify-center rounded-2xl font-black text-white shadow-lg transition disabled:opacity-40 " + (heaveNext ? "tug-hint" : "")}
      style={{
        background: "linear-gradient(180deg, " + TEAM_INFO[myTeam].color + ", #0f172a)",
        transform: held[hand] ? "translateY(3px) scale(0.98)" : undefined,
      }}
      aria-label={hand === "L" ? "왼손으로 당기기" : "오른손으로 당기기"}
    >
      <span className="text-3xl transition-transform" style={{ transform: held[hand] ? "translateX(" + (myTeam === 0 ? -6 : 6) + "px) rotate(" + (myTeam === 0 ? -12 : 12) + "deg)" : undefined }}>
        {hand === "L" ? "🫲" : "🫱"}
      </span>
      <span className="text-[11px] font-semibold text-white/70">{hand === "L" ? "왼손 · F D Space" : "오른손 · J K Enter"}</span>
    </button>
  );

  return (
    <div className="flex flex-col gap-2">
      <style>{CSS}</style>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="rounded-full px-2 py-0.5 font-bold text-white" style={{ background: TEAM_INFO[0].color }}>
            🔴 {state.setWins[0]}
          </span>
          <span className="text-white/60 light:text-slate-500">
            {SETS_INFO[state.setsOption].label} · {state.setNo + 1}세트
          </span>
          <span className="rounded-full px-2 py-0.5 font-bold text-white" style={{ background: TEAM_INFO[1].color }}>
            {state.setWins[1]} 🔵
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-semibold text-white/80 light:text-slate-700">
            나는 {TEAM_INFO[myTeam].emoji} {TEAM_INFO[myTeam].label} ({TEAM_INFO[myTeam].side})
          </span>
          <button onClick={() => setRulebook(true)} className="rounded-full border border-white/15 px-2.5 py-1 text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600">
            📖
          </button>
        </div>
      </div>

      <div className={"relative " + (pulling && beatFx && beatFx.beat >= 0 && isHeaveBeat(beatFx.beat) ? "tug-shake" : "")}>
        <Field state={state} mySeat={mySeat} names={names} flashes={flashes} beatFx={beatFx} syncKey={syncKey} />
        {state.phase === "intro" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-2xl bg-slate-950/60 text-center text-white">
            <p className="text-lg font-black">
              🔴 홍팀 {redN}명 vs 🔵 청팀 {blueN}명
            </p>
            <p className="text-xs text-white/80">박자에 맞춰 한 번씩 · 금색 영차엔 두 손 같이! · 연타하면 헛손질</p>
            {syncOn && <p className="text-xs text-white/80">🤝 팀 전원이 같은 박자에 좋아 이상이면 호흡 착착 보너스</p>}
          </div>
        )}
        {state.phase === "setEnd" && lastSet && (
          <div className="pointer-events-none absolute inset-x-0 top-2 flex flex-col items-center gap-1 text-center text-white">
            <p className="rounded-xl bg-slate-950/65 px-3 py-1 text-2xl font-black">
              {lastSet.winner === null ? "무승부 — 다시!" : TEAM_INFO[lastSet.winner].emoji + " " + TEAM_INFO[lastSet.winner].label + " 세트 승리!"}
            </p>
            <p className="rounded-lg bg-slate-950/55 px-2 py-0.5 text-xs text-white/85">
              {lastSet.winner === null ? "줄이 정확히 가운데였어요" : lastSet.pulledOver ? "끝선까지 끌어당겼어요 — 진흙탕으로 풍덩!" : "시간 끝 — 줄이 기운 쪽이 이겨요"}
            </p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-xs text-white/70 light:text-slate-600">
        <span>{heaveNext ? "🙌 다음 박자 영차 — 두 손 같이!" : pulling ? leadText : state.phase === "count" ? "준비… 박자를 세어 보세요" : ""}</span>
        <span className="tabular-nums">
          콤보 <b className="text-amber-300 light:text-amber-600">{myCombo}</b> · 힘 ×{comboMult(Math.max(0, myCombo - 1)).toFixed(2)}
        </span>
      </div>

      <BeatLane localPullAt={localPullAt} active={laneActive} onBeat={onBeat} />

      <div className="relative flex gap-2">
        {handButton("L")}
        {handButton("R")}
        <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-950/70 px-3 py-1 text-lg font-black text-white">
          {heaveNext ? "🙌 두 손!" : "💪 당겨!"}
        </span>
        {mine && (
          <span key={mine.key} className="tug-pop pointer-events-none absolute right-4 top-2 text-sm font-black" style={{ color: GRADE_INFO[mine.grade].color }}>
            {mine.both ? "🙌 두 손 " : ""}
            {GRADE_INFO[mine.grade].label} {mine.grade !== "slip" && <span className="text-[10px] font-semibold text-white/80">{mine.off > 0 ? "+" + mine.off : mine.off}ms</span>}
          </span>
        )}
      </div>
      <p className="text-center text-[11px] text-white/50 light:text-slate-400">
        평소엔 아무 손이나 한 번 · 금색 <b>영차</b>엔 두 손(두 엄지 / F+J) 같이 → 힘 ×{HEAVE_MULT} (한 손 ×{HEAVE_ONE_HAND})
      </p>

      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {state.live.map((l, seat) => (
          <span key={seat} className="rounded-full border border-white/10 px-2 py-0.5 text-white/70 light:border-slate-200 light:text-slate-600">
            <span style={{ color: SEAT_COLORS[seat] }}>{SEAT_SYMBOLS[seat]}</span> {TEAM_INFO[teamOf(seat)].emoji} {names[seat]}
            {botSeats.has(seat) ? " 🤖" : ""} · 콤보 {l.combo}
          </span>
        ))}
      </div>
      {rulebook && <RulebookModal onClose={() => setRulebook(false)} />}
    </div>
  );
}
