"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SeatName from "@/games/shared/bot/SeatName";
import { useEffect, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  autoMove,
  BIG_NODES,
  computeRankings,
  DONE,
  FULL_LAP,
  HOME,
  legalMoves,
  NODE_XY,
  nodeName,
  pieceProgress,
  sideCount,
  sideOf,
  sideStanding,
  START,
  stepMs,
  TILE_INFO,
  YUT_INFO,
  yutName,
  type EngineAction,
  type LogEntry,
  type MoveSim,
  type SeatIndex,
  type Yut,
  type YutState,
} from "./engine";
import { getYutPartySound, yutIntensity, yutSoundCues } from "./yutPartySound";

export interface YutPartyBoardProps {
  state: YutState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#2a1c14]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/85";
export const SIDE_COLORS = ["#ef4444", "#3b82f6", "#eab308", "#22c55e"];
export const SIDE_SHAPES = ["●", "▲", "■", "◆"];
const TEAM_NAMES = ["홍팀", "청팀"];
const COACH_KEY = "yut-party-coach-v1";
const HOP_MS = 170;

/** board-space position of a node (viewBox 0..100) */
const PAD = 10;
const pt = (n: number) => ({ x: PAD + NODE_XY[n][0] * (100 - 2 * PAD), y: PAD + NODE_XY[n][1] * (100 - 2 * PAD) });

/** Ms left in this step by this client's own clock (negative once overdue). */
function useStepClock(step: number, total: number): number {
  const [left, setLeft] = useState({ step, ms: total });
  useEffect(() => {
    const at = Date.now();
    let lastSec = Math.ceil(total / 1000);
    const tick = () => {
      const ms = total - (Date.now() - at);
      const sec = Math.ceil(ms / 1000);
      if (sec !== lastSec || ms <= 0) {
        lastSec = sec;
        setLeft({ step, ms });
      }
    };
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [step, total]);
  return left.step === step ? left.ms : total;
}

function Sticks({ sticks, seq, big }: { sticks: boolean[] | null; seq: number; big?: boolean }) {
  const list = sticks ?? [true, false, true, false];
  return (
    <div className={`flex items-end justify-center ${big ? "gap-2" : "gap-1"}`} aria-hidden>
      {list.map((flat, i) => (
        <span
          key={`${seq}-${i}`}
          className={`relative flex items-center justify-center rounded-full border shadow-md ${big ? "h-16 w-4 sm:h-20 sm:w-5" : "h-8 w-2.5"} ${flat ? "border-amber-200 bg-[#f6e7c1]" : "border-amber-950 bg-[#8a5a2b]"}`}
          style={sticks ? { animation: `yp-stick 0.6s ${i * 0.05}s cubic-bezier(.2,.8,.3,1.2) both` } : undefined}
        >
          {!flat && big && <span className="text-[9px] font-black leading-[0.9] text-amber-200/80">✕<br />✕<br />✕</span>}
          {flat && i === 0 && <span className={`absolute ${big ? "bottom-1 text-[9px]" : "bottom-0 text-[6px]"} font-black text-rose-600`}>빽</span>}
        </span>
      ))}
    </div>
  );
}

function YutChip({ v, selected, onClick, disabled }: { v: Yut; selected?: boolean; onClick?: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || !onClick}
      className={`flex min-w-14 flex-col items-center rounded-xl border-2 px-2 py-1 text-black transition ${selected ? "scale-105 border-white shadow-[0_0_0_3px_rgba(252,211,77,.7)]" : "border-black/20"} disabled:cursor-default`}
      style={{ background: YUT_INFO[v].color }}
      aria-label={`${yutName(v)} ${YUT_INFO[v].steps}`}
      aria-pressed={selected}
    >
      <span className="text-base font-black leading-tight">{yutName(v)}</span>
      <span className="text-[9px] font-bold leading-tight">{v === -1 ? "뒤로 1" : `${v}칸`}</span>
    </button>
  );
}

function Token({ side, count, x, y, r = 4.3, shield, ring, dim, onClick, label }: { side: number; count: number; x: number; y: number; r?: number; shield?: boolean; ring?: boolean; dim?: boolean; onClick?: () => void; label: string }) {
  return (
    <g transform={`translate(${x} ${y})`} onClick={onClick} style={{ cursor: onClick ? "pointer" : undefined, opacity: dim ? 0.55 : 1 }} role={onClick ? "button" : undefined} aria-label={label}>
      {ring && <circle r={r + 2.2} fill="none" stroke="#fde047" strokeWidth={1.1} style={{ animation: "yp-pulse 1s ease-in-out infinite" }} />}
      {shield && <circle r={r + 1.3} fill="rgba(96,165,250,.25)" stroke="#93c5fd" strokeWidth={0.8} />}
      <circle r={r} fill={SIDE_COLORS[side]} stroke="#1c1209" strokeWidth={0.8} />
      <circle r={r * 0.62} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth={0.5} />
      <text y={1.5} textAnchor="middle" fontSize={4.2} fontWeight={900} fill="#fff" style={{ pointerEvents: "none" }}>
        {SIDE_SHAPES[side]}
      </text>
      {count > 1 && (
        <g transform={`translate(${r * 0.8} ${-r * 0.8})`} style={{ pointerEvents: "none" }}>
          <circle r={2.4} fill="#fff" stroke="#1c1209" strokeWidth={0.4} />
          <text y={1.05} textAnchor="middle" fontSize={3} fontWeight={900} fill="#1c1209">
            {count}
          </text>
        </g>
      )}
    </g>
  );
}

export default function YutPartyBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: YutPartyBoardProps) {
  const sound = getYutPartySound;
  useSoundCues(state, sound, yutSoundCues);
  useSuiteBgm(sound, state.phase !== "gameOver", yutIntensity(state));

  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const team = state.options.team;
  const sideLabel = (side: number) => (team ? TEAM_NAMES[side] : nameOf(side));
  const mySide = sideOf(state, viewerSeat);
  const myTurn = state.phase !== "gameOver" && state.turn === viewerSeat;
  const step = state.step;
  const legal = useMemo(() => (myTurn && state.phase === "move" ? legalMoves(state) : []), [myTurn, state]);
  const legalValues = useMemo(() => [...new Set(legal.map((m) => m.value))], [legal]);

  // ── local selection, reset every step ──
  const [selValue, setSelValue] = useState<Yut | null>(null);
  const [selUnit, setSelUnit] = useState<number | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [hintKey, setHintKey] = useState<string | null>(null);
  const [selStep, setSelStep] = useState(step);
  if (selStep !== step) {
    setSelStep(step);
    setSelValue(null);
    setSelUnit(null);
    setHintKey(null);
    setInfo(null);
  }
  const value: Yut | null = selValue !== null && legalValues.includes(selValue) ? selValue : (legalValues[0] ?? null);
  const options = useMemo(() => legal.filter((m) => m.value === value), [legal, value]);
  const selected = selUnit === null ? null : (options.find((m) => m.unit === selUnit) ?? null);

  // ── coach card for first-timers ──
  const [coach, setCoach] = useState(() => {
    try {
      return typeof window !== "undefined" && !window.localStorage.getItem(COACH_KEY);
    } catch {
      return false;
    }
  });
  const closeCoach = () => {
    setCoach(false);
    try {
      window.localStorage.setItem(COACH_KEY, "1");
    } catch {
      /* private mode */
    }
  };

  // ── clock: the seat on turn times itself out; the host covers a silent seat after a grace ──
  const total = stepMs(state);
  const remaining = useStepClock(step, total);
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || seconds > 3 || seconds <= 0 || tickRef.current === seconds) return;
    tickRef.current = seconds;
    sound().play("tick");
  }, [myTurn, seconds, sound]);
  const timedOutRef = useRef(-1);
  useEffect(() => {
    if (state.phase === "gameOver" || remaining > 0 || timedOutRef.current === step) return;
    if (myTurn || (isHost && remaining <= -6000)) {
      timedOutRef.current = step;
      onAction({ type: "timeout", seat: state.turn, step });
    }
  }, [remaining, myTurn, isHost, state.phase, state.turn, step, onAction]);

  // ── my-turn chime ──
  const turnKey = `${state.turnCount}:${state.turn}`;
  const chimedRef = useRef("");
  useEffect(() => {
    if (!myTurn || chimedRef.current === turnKey) return;
    chimedRef.current = turnKey;
    sound().play("myTurn");
  }, [myTurn, turnKey, sound]);

  // ── space bar throws ──
  const canThrow = myTurn && state.phase === "throw";
  useEffect(() => {
    if (!canThrow) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      e.preventDefault();
      onAction({ type: "throw", seat: viewerSeat, step });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canThrow, onAction, viewerSeat, step]);

  // ── hop animation of the latest move ──
  const latestMove = useMemo(() => {
    for (let i = state.log.length - 1; i >= 0; i--) if (state.log[i].kind === "move") return state.log[i];
    return null;
  }, [state.log]);
  const [animDone, setAnimDone] = useState(() => latestMove?.seq ?? 0);
  const [hop, setHop] = useState({ seq: 0, idx: 0 });
  const animating = !!latestMove && latestMove.seq > animDone;
  const animPath = useMemo(() => {
    if (!latestMove?.path) return [];
    return latestMove.from !== undefined && latestMove.from >= 0 ? [latestMove.from, ...latestMove.path] : latestMove.path;
  }, [latestMove]);
  useEffect(() => {
    if (!animating || !latestMove) return;
    const seq = latestMove.seq;
    let i = 0;
    const id = window.setInterval(() => {
      i++;
      if (i >= animPath.length) {
        window.clearInterval(id);
        setAnimDone(seq);
        return;
      }
      setHop({ seq, idx: i });
      sound().play("hop", i);
    }, HOP_MS);
    return () => window.clearInterval(id);
  }, [animating, latestMove, animPath, sound]);
  const hopIdx = animating && hop.seq === latestMove?.seq ? hop.idx : 0;
  const anim = animating && latestMove ? { e: latestMove, at: animPath[Math.min(hopIdx, animPath.length - 1)] } : null;

  // ── actions ──
  function doMove(m: MoveSim) {
    onAction({ type: "move", seat: viewerSeat, step, value: m.value, unit: m.unit });
  }
  function tapUnit(unit: number) {
    if (!myTurn || state.phase !== "move") return;
    const m = options.find((x) => x.unit === unit);
    if (!m) {
      sound().play("invalid");
      setInfo(value === null ? "지금은 움직일 수 없어요." : `${yutName(value)}(으)로는 이 말을 움직일 수 없어요.`);
      return;
    }
    if (selUnit === unit) return doMove(m);
    sound().play("ui");
    setSelUnit(unit);
    setInfo(`${describe(m)} — 한 번 더 누르거나 빛나는 도착 칸을 누르면 이동해요.`);
  }
  function tapNode(n: number) {
    if (selected && !selected.finished && selected.end === n) return doMove(selected);
    const mine = state.pieces.some((p) => p.side === mySide && p.pos === n);
    if (mine) return tapUnit(n);
    if (state.tiles.some((t) => t.node === n)) {
      const t = state.tiles.find((x) => x.node === n)!;
      setInfo(`${TILE_INFO[t.kind].emoji} ${TILE_INFO[t.kind].name} — ${TILE_INFO[t.kind].desc}. 정확히 멈춰야 발동, 쓰면 사라지고 다른 곳에 새로 생겨요.`);
      return;
    }
    if (n === START) setInfo("🏁 참먹이 — 출발점이자 골인 지점. 여기를 지나가면 말이 집에 들어가요.");
    else if (BIG_NODES.has(n)) setInfo(`${nodeName(n)} — 여기에 딱 멈추면 다음 이동은 대각선 지름길로 가요!`);
  }
  function hint() {
    const best = autoMove(state);
    if (!best) return;
    sound().play("ui");
    setSelValue(best.value);
    setSelUnit(best.unit);
    setHintKey(`${best.value}:${best.unit}`);
    setInfo(`💡 추천: ${describe(best)}. 마음에 들면 아래 버튼이나 말을 한 번 더 누르세요.`);
  }

  function unitLabel(m: MoveSim): string {
    if (m.unit === HOME) return "🆕 새 말";
    const n = m.pieceIds.length;
    return `${nodeName(m.unit)}의 말${n > 1 ? ` ${n}개` : ""}`;
  }
  function describe(m: MoveSim): string {
    return `${unitLabel(m)} → ${m.finished ? "🏁 골인" : nodeName(m.end)}`;
  }
  function tags(m: MoveSim): string[] {
    const out: string[] = [];
    if (m.finished) out.push(`🏁 ${m.pieceIds.length}개 골인`);
    if (m.captureIds.length) out.push(`💥 ${sideLabel(m.capturedSide!)} ${m.captureIds.length}개 잡기 · 한 번 더`);
    if (m.stackIds.length) out.push(`🤝 업기(${m.pieceIds.length + m.stackIds.length}동)`);
    if (m.shortcut) out.push("↗️ 지름길");
    for (const t of m.tiles) out.push(`${TILE_INFO[t.kind].emoji} ${TILE_INFO[t.kind].name}`);
    if (!m.finished && BIG_NODES.has(m.end) && m.end !== START) out.push("⭐ 다음엔 지름길");
    return out;
  }

  // ── what the board shows ──
  const stacks = useMemo(() => {
    const map = new Map<number, { side: number; count: number; shield: boolean }>();
    for (const p of state.pieces) {
      if (p.pos < 0) continue;
      const cur = map.get(p.pos);
      map.set(p.pos, { side: p.side, count: (cur?.count ?? 0) + 1, shield: (cur?.shield ?? false) || p.shield });
    }
    return map;
  }, [state.pieces]);
  const movableUnits = new Set(options.map((m) => m.unit));
  const destinations = new Map<number, MoveSim>();
  for (const m of options) if (!m.finished) destinations.set(m.end, m);

  const recentLog = useMemo(
    () =>
      state.log
        .map((e) => ({ e, text: logText(e) }))
        .filter((x) => x.text)
        .slice(-8)
        .reverse(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.log, names],
  );

  function logText(e: LogEntry): string | null {
    const who = e.seat >= 0 ? nameOf(e.seat) : "";
    switch (e.kind) {
      case "turn":
        return `▶ ${who} 차례`;
      case "throw":
        return `${who} 🥢 ${yutName(e.value!)}!${e.value! >= 4 ? " 한 번 더!" : ""}`;
      case "move":
        return `${who} ${yutName(e.value!)} — ${e.count! > 1 ? `${e.count}동 ` : ""}${e.finished ? "🏁 골인!" : `→ ${nodeName(e.end!)}`}${e.captured ? ` 💥 ${sideLabel(e.capturedSide!)} ${e.captured}개 잡기` : ""}${e.stacked ? " 🤝 업기" : ""}${e.shortcut ? " ↗️" : ""}`;
      case "tile":
        return `${TILE_INFO[e.tile!].emoji} ${who} ${TILE_INFO[e.tile!].name}! ${TILE_INFO[e.tile!].desc.split("(")[0]}`;
      case "void":
        return `${who} ${e.values!.map(yutName).join("·")} — 움직일 말이 없어 무효`;
      case "timeout":
        return `${who} ⏰ 시간 초과 — 자동 진행`;
      case "end":
        return e.side !== undefined ? `🏁 ${sideLabel(e.side)} 승리!` : "🏁 게임 끝";
      default:
        return null;
    }
  }

  if (state.phase === "gameOver") {
    return (
      <div className="flex flex-col gap-2.5 rounded-3xl bg-gradient-to-b from-[#4a2e1c] via-[#2b1b12] to-[#160e09] p-2 text-white sm:p-3">
        <FinalPanel state={state} nameOf={nameOf} sideLabel={sideLabel} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
      </div>
    );
  }

  const lt = state.lastThrow;
  const showThrow = lt && state.log.some((e) => e.kind === "throw" && e.seq === lt.seq);
  const guide = !myTurn
    ? `${nameOf(state.turn)} ${state.phase === "throw" ? "윷을 던지는 중…" : "말을 고르는 중…"}`
    : state.phase === "throw"
      ? state.pool.length
        ? `한 번 더! 🥢 윷을 던지세요 (스페이스바)`
        : "🥢 윷 던지기를 누르세요 (스페이스바)"
      : selected
        ? "말을 한 번 더 누르거나 빛나는 도착 칸을 누르면 이동!"
        : `① 쓸 결과를 고르고 ② 빛나는 말을 눌러요 — 아래 목록에서 바로 골라도 돼요`;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#4a2e1c] via-[#2b1b12] to-[#160e09] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn} sound={false} />
      <style>{`@keyframes yp-stick{0%{transform:translateY(-60px) rotate(-260deg);opacity:0}60%{transform:translateY(6px) rotate(20deg);opacity:1}100%{transform:none}}@keyframes yp-pulse{0%,100%{opacity:.35}50%{opacity:1}}@keyframes yp-pop{0%{transform:scale(.3);opacity:0}60%{transform:scale(1.25);opacity:1}100%{transform:scale(1)}}`}</style>
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">🥢</span>
          윷판 대소동
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-amber-100">{state.options.chaos ? "🎪 대소동" : "📜 전통"}</span>
          {team && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-amber-100">🤝 2:2 팀전</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 3 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>
          <SuiteSoundHud suite={sound} icon="🥢" label="마당 잔치" preview="goal" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* players */}
      <div className={`grid gap-1.5 ${state.playerCount <= 2 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"}`}>
        {Array.from({ length: state.playerCount }, (_, seat) => {
          const side = sideOf(state, seat);
          const st = sideStanding(state, side);
          const home = state.pieces.filter((p) => p.side === side && p.pos === HOME).length;
          const turn = state.turn === seat;
          const mine = side === mySide;
          return (
            <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${turn ? "border-amber-300 bg-amber-300/15" : "border-white/10 bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <span style={{ color: SIDE_COLORS[side] }} aria-hidden>
                    {SIDE_SHAPES[side]}
                  </span>
                  <span className="truncate">
                    <SeatName>{nameOf(seat)}</SeatName>
                    {seat === viewerSeat ? " (나)" : ""}
                  </span>
                  {!connectedSeats.has(seat) && <span className="text-[10px] text-white/55">📡</span>}
                </span>
                {turn && <span className="shrink-0 animate-pulse">🥢</span>}
              </div>
              <div className="mt-0.5 flex items-center justify-between text-white/65">
                <span>{team ? `${TEAM_NAMES[side]}${mine && seat !== viewerSeat ? " · 우리 편" : ""}` : `대기 ${home}`}</span>
                <span className="font-bold text-white/85">🏁 {st.done}/{state.options.pieces}</span>
              </div>
            </div>
          );
        })}
      </div>

      {coach && (
        <div className="rounded-2xl border border-amber-300/50 bg-amber-300/15 p-3 text-xs leading-relaxed">
          <div className="mb-1 flex items-center justify-between text-sm font-black text-amber-100">
            <span>👋 처음이신가요? 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
              알겠어요 ✕
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-amber-50/90">
            <li>
              <b>🥢 윷 던지기</b> → 도(1)·개(2)·걸(3)·윷(4)·모(5)칸. <b>윷·모</b>가 나오거나 상대 말을 <b>잡으면 한 번 더</b>!
            </li>
            <li>나온 결과를 고르고, 빛나는 말을 누르면 움직여요. 아래 목록에 결과가 미리 적혀 있어요(💥잡기, 🤝업기, 🏁골인).</li>
            <li>
              큰 동그라미(모퉁이·한가운데)에 <b>딱 멈추면 지름길</b>! 내 말끼리 만나면 <b>업혀서 같이</b> 움직여요.
            </li>
            <li>
              말 {state.options.pieces}개를 모두 🏁 참먹이로 먼저 돌려보내면 승리. 막히면 <b>💡 추천</b>!
            </li>
          </ol>
        </div>
      )}

      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start">
        {/* board */}
        <div className={`${PANEL} lg:flex-1`}>
          <svg viewBox="0 0 100 100" className="mx-auto block w-full max-w-[460px] select-none" role="img" aria-label="윷판">
            <defs>
              <radialGradient id="yp-hanji" cx="50%" cy="45%" r="75%">
                <stop offset="0%" stopColor="#f7ead0" />
                <stop offset="100%" stopColor="#e2c896" />
              </radialGradient>
            </defs>
            <rect x={1} y={1} width={98} height={98} rx={6} fill="url(#yp-hanji)" stroke="#7c4a1e" strokeWidth={1.2} />
            <g stroke="#6b3d16" strokeWidth={0.7} fill="none" opacity={0.75}>
              <rect x={PAD} y={PAD} width={100 - 2 * PAD} height={100 - 2 * PAD} />
              <line x1={pt(5).x} y1={pt(5).y} x2={pt(15).x} y2={pt(15).y} />
              <line x1={pt(10).x} y1={pt(10).y} x2={pt(0).x} y2={pt(0).y} />
            </g>
            {/* chosen move's path */}
            {selected && (
              <polyline
                points={[selected.unit >= 0 ? selected.unit : -1, ...selected.path].filter((n) => n >= 0).map((n) => `${pt(n).x},${pt(n).y}`).join(" ")}
                fill="none"
                stroke="#f59e0b"
                strokeWidth={1.6}
                strokeDasharray="2 1.5"
                strokeLinecap="round"
              />
            )}
            {NODE_XY.map((_, n) => {
              const { x, y } = pt(n);
              const big = BIG_NODES.has(n);
              const tile = state.tiles.find((t) => t.node === n);
              const dest = destinations.get(n);
              const isSelDest = selected && !selected.finished && selected.end === n;
              return (
                <g key={n} onClick={() => tapNode(n)} style={{ cursor: "pointer" }}>
                  {big && <circle cx={x} cy={y} r={6.2} fill="none" stroke="#6b3d16" strokeWidth={0.5} />}
                  <circle cx={x} cy={y} r={big ? 5 : 3.3} fill={tile ? `${TILE_INFO[tile.kind].color}55` : big ? "#c9a06a" : "#ead6b0"} stroke="#6b3d16" strokeWidth={0.6} />
                  {tile && (
                    <text x={x} y={y + 1.5} textAnchor="middle" fontSize={4.2} style={{ pointerEvents: "none" }}>
                      {TILE_INFO[tile.kind].emoji}
                    </text>
                  )}
                  {n === START && (
                    <text x={x} y={y + 8.1} textAnchor="middle" fontSize={2.7} fontWeight={800} fill="#6b3d16" style={{ pointerEvents: "none" }}>
                      출발·골
                    </text>
                  )}
                  {(isSelDest || (dest && !selected)) && (
                    <circle cx={x} cy={y} r={big ? 6.6 : 4.8} fill="none" stroke={isSelDest ? "#f59e0b" : "#fde047"} strokeWidth={isSelDest ? 1.4 : 0.8} strokeDasharray={isSelDest ? undefined : "1.5 1"} style={{ animation: "yp-pulse 1s ease-in-out infinite" }} />
                  )}
                  {isSelDest && selected.captureIds.length > 0 && (
                    <text x={x} y={y - 6} textAnchor="middle" fontSize={4.5}>
                      💥
                    </text>
                  )}
                </g>
              );
            })}
            {/* pieces on the board */}
            {[...stacks.entries()].map(([node, st]) => {
              if (anim && anim.e.side === st.side && anim.e.end === node) {
                // the stack that is still walking — show only what was already waiting there
                const waiting = st.count - (anim.e.count ?? 0);
                if (waiting <= 0) return null;
                const { x, y } = pt(node);
                return <Token key={`s${node}`} side={st.side} count={waiting} x={x} y={y} label={`${sideLabel(st.side)} 말 ${waiting}개`} />;
              }
              const { x, y } = pt(node);
              const can = myTurn && state.phase === "move" && st.side === mySide && movableUnits.has(node);
              const hinted = hintKey === `${value}:${node}`;
              return (
                <Token
                  key={`s${node}`}
                  side={st.side}
                  count={st.count}
                  x={x}
                  y={y}
                  shield={st.shield}
                  ring={can && (selUnit === null || selUnit === node || hinted)}
                  dim={myTurn && state.phase === "move" && st.side === mySide && !can}
                  onClick={st.side === mySide ? () => tapUnit(node) : () => setInfo(`${sideLabel(st.side)}의 말 ${st.count}개${st.shield ? " · 🛡️ 방패(이 칸에는 멈출 수 없어요)" : ""} — 정확히 이 칸에 멈추면 잡을 수 있어요!`)}
                  label={`${sideLabel(st.side)} 말 ${st.count}개 · ${nodeName(node)}`}
                />
              );
            })}
            {/* captured pieces stay visible until the attacker arrives */}
            {anim && anim.e.captured && anim.e.capturedSide !== undefined && anim.e.end! >= 0 && (
              <Token side={anim.e.capturedSide} count={anim.e.captured} x={pt(anim.e.end!).x} y={pt(anim.e.end!).y} dim label="잡히기 직전의 말" />
            )}
            {/* the walking stack */}
            {anim && anim.at !== undefined && anim.at >= 0 && (
              <Token side={anim.e.side!} count={anim.e.count ?? 1} x={pt(anim.at).x} y={pt(anim.at).y - 1.5} r={4.8} label="이동 중인 말" />
            )}
          </svg>
          {/* home trays */}
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {Array.from({ length: sideCount(state) }, (_, side) => {
              const home = state.pieces.filter((p) => p.side === side && p.pos === HOME).length;
              const done = state.pieces.filter((p) => p.side === side && p.pos === DONE).length;
              const can = myTurn && state.phase === "move" && side === mySide && movableUnits.has(HOME);
              return (
                <button
                  key={side}
                  onClick={() => (side === mySide ? tapUnit(HOME) : undefined)}
                  className={`flex items-center justify-between gap-1 rounded-xl border px-2 py-1 text-left text-[11px] ${can ? "border-amber-300 bg-amber-300/15" : "border-white/10 bg-black/25"} ${selUnit === HOME && side === mySide ? "ring-2 ring-amber-300" : ""}`}
                  aria-label={`${sideLabel(side)} 대기 ${home}개, 골인 ${done}개`}
                >
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate font-bold" style={{ color: SIDE_COLORS[side] }}>
                      {SIDE_SHAPES[side]} <SeatName>{sideLabel(side)}</SeatName>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span title="출발 대기">
                      {Array.from({ length: home }, () => SIDE_SHAPES[side]).join("") || "–"}
                    </span>
                    <span className="font-black text-amber-200">🏁{done}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* controls */}
        <div className="flex flex-col gap-2.5 lg:w-72">
          <div className={PANEL}>
            <div className={H}>
              <span>🥢 {myTurn ? "내 차례!" : `${nameOf(state.turn)} 차례`}</span>
              {state.throwsOwed > 1 && <span className="font-normal text-amber-200">던질 기회 {state.throwsOwed}번</span>}
            </div>
            <div className="relative flex min-h-24 flex-col items-center justify-center gap-1 rounded-xl bg-black/30 py-2">
              <Sticks sticks={showThrow ? lt!.sticks : null} seq={lt?.seq ?? 0} big />
              {showThrow && lt && (
                <span key={lt.seq} className="text-2xl font-black drop-shadow" style={{ color: YUT_INFO[lt.value].color, animation: "yp-pop .5s .45s both" }}>
                  {yutName(lt.value)}! <span className="text-base">{YUT_INFO[lt.value].animal}</span>
                </span>
              )}
            </div>
            {canThrow && (
              <button onClick={() => onAction({ type: "throw", seat: viewerSeat, step })} className="mt-2 w-full rounded-xl bg-amber-400 py-3 text-base font-black text-black shadow-lg transition hover:bg-amber-300 active:scale-95">
                🥢 윷 던지기
              </button>
            )}
            {state.pool.length > 0 && (
              <div className="mt-2">
                <div className="mb-1 text-[11px] font-bold text-white/65">{myTurn && state.phase === "move" ? "쓸 결과 고르기" : "남은 결과"}</div>
                <div className="flex flex-wrap gap-1.5">
                  {state.pool.map((v, i) => (
                    <YutChip
                      key={i}
                      v={v}
                      selected={myTurn && state.phase === "move" && v === value && state.pool.indexOf(v) === i}
                      disabled={!myTurn || state.phase !== "move" || !legalValues.includes(v)}
                      onClick={
                        myTurn && state.phase === "move"
                          ? () => {
                              sound().play("ui");
                              setSelValue(v);
                              setSelUnit(null);
                              setHintKey(null);
                            }
                          : undefined
                      }
                    />
                  ))}
                </div>
              </div>
            )}
            <p className={`mt-2 rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${myTurn ? "bg-amber-300/15 text-amber-50" : "bg-white/5 text-white/70"}`}>{guide}</p>

            {myTurn && state.phase === "move" && (
              <div className="mt-2 flex flex-col gap-1">
                {options.map((m) => {
                  const key = `${m.value}:${m.unit}`;
                  const t = tags(m);
                  return (
                    <button
                      key={key}
                      onClick={() => doMove(m)}
                      onMouseEnter={() => setSelUnit(m.unit)}
                      className={`flex flex-col items-start rounded-xl border px-2 py-1.5 text-left text-[12px] transition ${hintKey === key ? "border-sky-300 bg-sky-400/20" : selUnit === m.unit ? "border-amber-300 bg-amber-300/15" : "border-white/15 bg-white/5 hover:border-white/40"}`}
                    >
                      <span className="font-bold">
                        {hintKey === key && "💡 "}
                        {describe(m)}
                      </span>
                      {t.length > 0 && <span className="text-[10px] text-amber-200">{t.join(" · ")}</span>}
                    </button>
                  );
                })}
                <button onClick={hint} className="mt-1 rounded-xl border border-sky-300/40 bg-sky-400/15 py-1.5 text-xs font-bold text-sky-50 hover:bg-sky-400/25" title="이번 차례에 남은 결과까지 따져서 가장 좋아 보이는 수">
                  💡 추천 수 보기
                </button>
              </div>
            )}
            <p className="mt-1.5 min-h-8 rounded-lg bg-black/30 px-2 py-1 text-[11px] text-white/75">{info ?? "👆 판의 칸이나 말을 누르면 설명이 나와요."}</p>
          </div>

          {state.options.chaos && (
            <div className={PANEL}>
              <div className={H}>🎪 대소동 칸 — 정확히 멈추면 발동</div>
              <div className="grid grid-cols-2 gap-1 text-[10px] text-white/75">
                {(Object.keys(TILE_INFO) as (keyof typeof TILE_INFO)[]).map((k) => (
                  <span key={k} className="rounded-lg bg-black/25 px-1.5 py-1">
                    {TILE_INFO[k].emoji} <b>{TILE_INFO[k].name}</b> {TILE_INFO[k].desc.split("(")[0]}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className={PANEL}>
            <div className={H}>📜 기록</div>
            <ul className="flex flex-col gap-0.5 text-[11px] text-white/70">
              {recentLog.map(({ e, text }) => (
                <li key={e.seq}>{text}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <p className="text-center text-[10px] text-white/40">
        말 {state.options.pieces}개 · 빽도 {state.options.backdo ? "있음" : "없음"} · 참먹이 {state.options.finish === "pass" ? "지나가야 골인" : "밟으면 골인"} · 진행 {Math.round((sideStanding(state, mySide).progress / (FULL_LAP * state.options.pieces)) * 100)}%
      </p>
    </div>
  );
}

function FinalPanel({ state, nameOf, sideLabel, viewerSeat, onGameEnd }: { state: YutState; nameOf: (s: SeatIndex) => string; sideLabel: (side: number) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  const sides = [...new Map(ranks.map((r) => [r.side, r])).values()];
  const mySide = sideOf(state, viewerSeat);
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>🏆 한 판 끝 — 최종 결과</div>
      <div className="flex flex-col gap-2">
        {sides.map((r) => {
          const members = ranks.filter((x) => x.side === r.side).map((x) => nameOf(x.seat));
          const pieces = state.pieces.filter((p) => p.side === r.side);
          return (
            <div key={r.side} className={`flex flex-col gap-1 rounded-xl px-2 py-2 ${r.side === mySide ? "bg-amber-300/15" : "bg-black/25"}`}>
              <div className="flex items-center justify-between text-sm font-bold">
                <span className="truncate">
                  {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`}{" "}
                  <span style={{ color: SIDE_COLORS[r.side] }}>{SIDE_SHAPES[r.side]}</span> {state.options.team ? `${sideLabel(r.side)} (${members.join(", ")})` : members[0]}
                </span>
                <span className="tabular-nums">🏁 {r.done}/{state.options.pieces}</span>
              </div>
              <div className="flex gap-1">
                {pieces.map((p) => (
                  <span key={p.id} className="h-2 flex-1 overflow-hidden rounded-full bg-white/10" title={`${Math.round((pieceProgress(p) / FULL_LAP) * 100)}%`}>
                    <span className="block h-full rounded-full" style={{ width: `${(pieceProgress(p) / FULL_LAP) * 100}%`, background: SIDE_COLORS[r.side] }} />
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <button onClick={onGameEnd} className="mt-3 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
