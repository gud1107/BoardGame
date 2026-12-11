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
  isHeaveBeat,
  nearestBeat,
  SEAT_COLORS,
  SEAT_SYMBOLS,
  SET_BEATS,
  SETS_INFO,
  TEAM_INFO,
  teamOf,
  WIN_LINE,
  type Grade,
  type Team,
} from "./data";
import { teamSizes, type TugAction, type TugState } from "./engine";
import { getTugRaceSound } from "./tugRaceSound";
import RulebookModal from "./RulebookModal";

/**
 * 줄다리기 레이스 보드: 운동장 그림(줄·깃발·선수) + 박자 줄 + 큰 "당겨!" 버튼.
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

function Field({ state, mySeat, names, flashes }: { state: TugState; mySeat: number; names: string[]; flashes: Record<number, { grade: Grade; key: number }> }) {
  const W = 400;
  const H = 170;
  const cx = W / 2;
  const scale = 118 / WIN_LINE;
  const shift = state.rope * scale;
  const seats = Array.from({ length: state.playerCount }, (_, i) => i);
  const red = seats.filter((p) => teamOf(p) === 0);
  const blue = seats.filter((p) => teamOf(p) === 1);
  const n = Math.max(red.length, blue.length);
  const gap = Math.min(34, 150 / Math.max(1, n));
  const lean = Math.min(1, Math.abs(state.rope) / WIN_LINE);

  const figure = (seat: number, idx: number, team: Team) => {
    const dir = team === 0 ? -1 : 1;
    const x = cx + dir * (34 + idx * gap);
    const winning = (team === 0 ? state.rope < 0 : state.rope > 0) && state.rope !== 0;
    const tilt = dir * (16 + (winning ? 10 : 4) * (0.5 + lean));
    const color = SEAT_COLORS[seat];
    const f = flashes[seat];
    return (
      <g key={seat} transform={`translate(${x} 118)`}>
        <g transform={`rotate(${tilt})`}>
          <line x1={0} y1={0} x2={0} y2={-30} stroke={color} strokeWidth={7} strokeLinecap="round" />
          <circle cx={0} cy={-40} r={10} fill={color} stroke={seat === mySeat ? "#fde047" : "#0f172a"} strokeWidth={seat === mySeat ? 3 : 1.5} />
          <text x={0} y={-36} textAnchor="middle" fontSize={11} fill="#fff" fontWeight={900}>
            {SEAT_SYMBOLS[seat]}
          </text>
          <line x1={0} y1={-20} x2={-dir * 12} y2={-20} stroke={color} strokeWidth={5} strokeLinecap="round" />
        </g>
        <line x1={-5} y1={0} x2={-8 + dir * 4} y2={14} stroke={color} strokeWidth={5} strokeLinecap="round" />
        <line x1={5} y1={0} x2={2 + dir * 4} y2={14} stroke={color} strokeWidth={5} strokeLinecap="round" />
        <text x={0} y={30} textAnchor="middle" fontSize={9} fill="#fff" stroke="#0f172a" strokeWidth={2.5} paintOrder="stroke" fontWeight={700}>
          {seat === mySeat ? "나" : shortName(names[seat] ?? "")}
        </text>
        {f && (
          <text key={f.key} x={0} y={-62} textAnchor="middle" fontSize={11} fontWeight={900} fill={GRADE_INFO[f.grade].color} stroke="#0f172a" strokeWidth={3} paintOrder="stroke" className="tug-pop">
            {GRADE_INFO[f.grade].label}
          </text>
        )}
      </g>
    );
  };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded-2xl" role="img" aria-label={`줄 위치: ${state.rope < 0 ? "홍팀 쪽" : state.rope > 0 ? "청팀 쪽" : "가운데"} ${Math.abs(Math.round(state.rope))}`}>
      <defs>
        <linearGradient id="tug-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#bae6fd" />
        </linearGradient>
        <linearGradient id="tug-grass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4ade80" />
          <stop offset="1" stopColor="#15803d" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill="url(#tug-sky)" />
      <rect y={100} width={W} height={H - 100} fill="url(#tug-grass)" />
      {/* 가운데 진흙 웅덩이 (고정) */}
      <ellipse cx={cx} cy={134} rx={26} ry={8} fill="#78350f" opacity={0.85} />
      {/* 끝선 (줄 깃발이 여기 닿으면 그 팀이 세트 승리) */}
      <line x1={cx - 118} y1={104} x2={cx - 118} y2={H} stroke={TEAM_INFO[0].color} strokeWidth={3} strokeDasharray="5 4" />
      <line x1={cx + 118} y1={104} x2={cx + 118} y2={H} stroke={TEAM_INFO[1].color} strokeWidth={3} strokeDasharray="5 4" />
      <text x={cx - 118} y={164} textAnchor="middle" fontSize={8} fill="#fff" fontWeight={700}>
        🔴 홍팀 선
      </text>
      <text x={cx + 118} y={164} textAnchor="middle" fontSize={8} fill="#fff" fontWeight={700}>
        청팀 선 🔵
      </text>
      <g style={{ transform: `translateX(${shift}px)`, transition: "transform 140ms ease-out" }}>
        <line x1={0} y1={98} x2={W} y2={98} stroke="#a16207" strokeWidth={4} />
        <line x1={0} y1={98} x2={W} y2={98} stroke="#fde68a" strokeWidth={1.5} strokeDasharray="3 5" />
        {/* 깃발 */}
        <line x1={cx} y1={98} x2={cx} y2={70} stroke="#334155" strokeWidth={2} />
        <path d={`M ${cx} 70 L ${cx + 16} 76 L ${cx} 82 Z`} fill="#fbbf24" stroke="#92400e" strokeWidth={1} />
        {red.map((p, i) => figure(p, i, 0))}
        {blue.map((p, i) => figure(p, i, 1))}
      </g>
    </svg>
  );
}

/* ── 보드 ────────────────────────────────────────────────────────── */

export default function TugRaceBoard({ state, mySeat, names, botSeats, clockOffset, onAction }: TugRaceBoardProps) {
  const sound = getTugRaceSound;
  const myTeam = teamOf(mySeat);
  const [rulebook, setRulebook] = useState(false);
  const localPullAt = useLocalPullAt(state, clockOffset);
  const pulling = state.phase === "pull";
  const laneActive = state.phase === "count" || state.phase === "pull";

  /* ── 내 입력 ──────────────────────────────────────────────────── */
  const myLast = useRef<{ pullAt: number; beat: number }>({ pullAt: -1, beat: -1 });
  const [mine, setMine] = useState<{ grade: Grade; off: number; key: number } | null>(null);
  const [pressed, setPressed] = useState(false);

  const pullNow = useCallback(
    (e?: { timeStamp: number }) => {
      if (state.phase !== "pull" && state.phase !== "count") return;
      const t = eventWallTime(e) - localPullAt;
      const beat = nearestBeat(t);
      if (beat < 0 || beat >= SET_BEATS) return;
      const off = Math.round(t - beatAt(beat));
      if (myLast.current.pullAt !== state.pullAt) myLast.current = { pullAt: state.pullAt, beat: -1 };
      if (beat < myLast.current.beat) return;
      const grade: Grade = beat === myLast.current.beat ? "slip" : gradeOf(off);
      myLast.current.beat = beat;
      onAction({ type: "pull", seat: mySeat, beat, off });
      sound().play(grade);
      setMine({ grade, off, key: Date.now() });
    },
    [state.phase, state.pullAt, localPullAt, mySeat, onAction, sound],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (["Space", "Enter", "KeyJ", "KeyF", "KeyK", "KeyD"].includes(e.code)) {
        e.preventDefault();
        pullNow(e);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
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

  /* ── 소리 ──────────────────────────────────────────────────────── */
  useSuiteBgm(sound, state.phase !== "finished", pulling ? 1 : 0);
  const onBeat = useCallback(
    (beat: number) => {
      if (beat < 0) sound().play("count");
      else if (beat === 0) sound().play("whistle");
      else sound().play(isHeaveBeat(beat) ? "heave" : "beat");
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

  return (
    <div className="flex flex-col gap-2">
      <style>{`@keyframes tug-pop{0%{opacity:0;transform:translateY(6px) scale(.8)}20%{opacity:1;transform:translateY(0) scale(1.1)}100%{opacity:0;transform:translateY(-10px)}} .tug-pop{animation:tug-pop .7s ease-out forwards}`}</style>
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

      <div className="relative">
        <Field state={state} mySeat={mySeat} names={names} flashes={flashes} />
        {state.phase === "intro" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-2xl bg-slate-950/60 text-center text-white">
            <p className="text-lg font-black">
              🔴 홍팀 {redN}명 vs 🔵 청팀 {blueN}명
            </p>
            <p className="text-xs text-white/80">박자에 맞춰 누르면 힘이 세져요 · 연타하면 헛손질!</p>
          </div>
        )}
        {state.phase === "setEnd" && lastSet && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-2xl bg-slate-950/55 text-center text-white">
            <p className="text-2xl font-black">{lastSet.winner === null ? "무승부 — 다시!" : `${TEAM_INFO[lastSet.winner].emoji} ${TEAM_INFO[lastSet.winner].label} 세트 승리!`}</p>
            <p className="text-xs text-white/80">{lastSet.winner === null ? "줄이 정확히 가운데였어요" : lastSet.pulledOver ? "끝선까지 끌어당겼어요" : "시간 끝 — 줄이 기운 쪽이 이겨요"}</p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-xs text-white/70 light:text-slate-600">
        <span>{pulling ? leadText : state.phase === "count" ? "준비… 박자를 세어 보세요" : ""}</span>
        <span className="tabular-nums">
          콤보 <b className="text-amber-300 light:text-amber-600">{myCombo}</b> · 힘 ×{comboMult(Math.max(0, myCombo - 1)).toFixed(2)}
        </span>
      </div>

      <BeatLane localPullAt={localPullAt} active={laneActive} onBeat={onBeat} />

      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          setPressed(true);
          pullNow(e.nativeEvent);
        }}
        onPointerUp={() => setPressed(false)}
        onPointerLeave={() => setPressed(false)}
        disabled={!laneActive}
        className={`relative h-24 w-full touch-none select-none rounded-2xl text-2xl font-black text-white shadow-lg transition ${pressed ? "scale-[0.98]" : ""} disabled:opacity-40`}
        style={{ background: `linear-gradient(180deg, ${TEAM_INFO[myTeam].color}, #0f172a)` }}
        aria-label="당기기"
      >
        💪 당겨!
        {mine && (
          <span key={mine.key} className="tug-pop pointer-events-none absolute right-4 top-2 text-sm font-black" style={{ color: GRADE_INFO[mine.grade].color }}>
            {GRADE_INFO[mine.grade].label} {mine.grade !== "slip" && <span className="text-[10px] font-semibold text-white/80">{mine.off > 0 ? `+${mine.off}` : mine.off}ms</span>}
          </span>
        )}
      </button>
      <p className="text-center text-[11px] text-white/50 light:text-slate-400">화면 버튼 · Space / Enter / J / F — 노란 원에 동그라미가 겹칠 때 한 번씩!</p>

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
