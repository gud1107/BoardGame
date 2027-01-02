"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { Frame3D, Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import {
  ADJ,
  canUndo,
  cellName,
  climbBlocked,
  computeRankings,
  getValidMoves,
  GOD_INFO,
  godOf,
  hermesReach,
  moveOptions,
  sideCount,
  sideOf,
  stepMs,
  SUPPLY_START,
  TIMER_INFO,
  workerAt,
  workersOf,
  type EngineAction,
  type GodId,
  type LogEntry,
  type SantoriniState,
  type SeatIndex,
} from "./engine";
import { hintPlan } from "./bot";
import { getSantoriniSound, santoriniIntensity, santoriniSoundCues } from "./santoriniSound";
import type { BuildTarget3D, MoveTarget3D } from "./three/Santorini3D";

const Santorini3D = dynamic(() => import("./three/Santorini3D"), { ssr: false, loading: () => <Loading3D label="🏝️ 섬을 띄우는 중…" /> });

export interface SantoriniBoardProps {
  state: SantoriniState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#0d2a40]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-sky-100/90";
export const SIDE_COLORS = ["#ef4444", "#a855f7", "#f59e0b"];
export const SIDE_SHAPES = ["●", "▲", "■"];
const TEAM_NAMES = ["붉은 팀", "보라 팀"];
const COACH_KEY = "santorini-coach-v1";
const LEVEL_NAME = ["땅", "1층", "2층", "3층", "돔"];
/** camera turn and 2D rotation (quarter turns) per side, so my side is always nearest */
const VIEW_ANGLE = [0, Math.PI, Math.PI / 2];
const VIEW_QUARTERS = [0, 2, 1];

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

/** Level-3 cells (no dome, free) next to a worker on level 2 that may climb — a win is one step away. */
function threatCells(s: SantoriniState): { cell: number; side: number }[] {
  const out: { cell: number; side: number }[] = [];
  if (s.phase !== "play") return out;
  for (const w of s.workers) {
    if (w.cell === null || s.heights[w.cell] !== 2 || climbBlocked(s, w.side)) continue;
    for (const n of ADJ[w.cell]) if (s.heights[n] === 3 && !s.domes[n] && !workerAt(s, n) && !out.some((o) => o.cell === n && o.side === w.side)) out.push({ cell: n, side: w.side });
  }
  return out;
}

export default function SantoriniBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: SantoriniBoardProps) {
  const sound = getSantoriniSound;
  useSoundCues(state, sound, santoriniSoundCues);
  useSuiteBgm(sound, state.phase !== "gameOver", santoriniIntensity(state));

  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const team = state.playerCount === 4;
  const sideLabel = (side: number) => (team ? TEAM_NAMES[side] : nameOf(side));
  const mySide = sideOf(state, viewerSeat);
  const myGod = godOf(state, mySide);
  const myTurn = state.phase !== "gameOver" && state.turn === viewerSeat;
  const step = state.step;
  const ts = state.ts;
  const valid = useMemo(() => (myTurn ? getValidMoves(state, viewerSeat) : []), [myTurn, state, viewerSeat]);

  // ── local selection, reset every step ──
  const [selCell, setSelCell] = useState<number | null>(null);
  const [atlasDome, setAtlasDome] = useState(false);
  const [promBuild, setPromBuild] = useState(false);
  const [hermesOn, setHermesOn] = useState(false);
  const [hermesTo, setHermesTo] = useState<Record<number, number>>({});
  const [info, setInfo] = useState<string | null>(null);
  const [hint, setHint] = useState<{ step: number; plan: EngineAction[] } | null>(null);
  const [selStep, setSelStep] = useState(step);
  if (selStep !== step) {
    setSelStep(step);
    setSelCell(null);
    setPromBuild(false);
    setInfo(null);
    if (ts.stage !== "move") {
      setHermesOn(false);
      setHermesTo({});
    }
  }

  // ── view ──
  const board = useBoardView("santorini-view");
  const quality: "high" | "low" = useLowDetail() ? "low" : "high";

  // ── coach card ──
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

  // ── clock ──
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
  const turnKey = `${state.phase}:${state.turnCount}:${state.turn}`;
  const chimedRef = useRef("");
  useEffect(() => {
    if (!myTurn || chimedRef.current === turnKey) return;
    chimedRef.current = turnKey;
    sound().play("myTurn");
  }, [myTurn, turnKey, sound]);

  // ── what can I do right now ──
  const moves = valid.filter((a): a is Extract<EngineAction, { type: "move" }> => a.type === "move");
  const builds = valid.filter((a): a is Extract<EngineAction, { type: "build" }> => a.type === "build");
  const places = valid.filter((a): a is Extract<EngineAction, { type: "place" }> => a.type === "place");
  const hermesAll = valid.filter((a): a is Extract<EngineAction, { type: "hermes" }> => a.type === "hermes");
  const canSkipNow = valid.some((a) => a.type === "skip");
  const moveStage = state.phase === "play" && (ts.stage === "move" || ts.stage === "move2");
  const buildStage = state.phase === "play" && (ts.stage === "build" || ts.stage === "build2");
  const preBuilds = moveStage && ts.stage === "move" ? builds : [];
  const promAvail = myTurn && myGod === "prometheus" && preBuilds.length > 0;
  const hermesAvail = myTurn && myGod === "hermes" && ts.stage === "move" && hermesAll.length > 0;
  const atlasAvail = myTurn && myGod === "atlas" && ts.stage === "build" && builds.some((b) => b.dome && state.heights[b.cell] < 3);

  const moverIds = [...new Set(moves.map((m) => m.worker))];
  const selectedWorker = (() => {
    if (!myTurn || !moveStage || hermesOn) return null;
    const w = selCell !== null ? workerAt(state, selCell) : null;
    if (w && (moverIds.includes(w.id) || (promBuild && preBuilds.some((b) => b.worker === w.id)))) return w.id;
    if (moverIds.length === 1 && !promBuild) return moverIds[0];
    if (promBuild) {
      const pb = [...new Set(preBuilds.map((b) => b.worker))];
      if (pb.length === 1) return pb[0];
    }
    return null;
  })();

  // hermes walk
  const hermesWorkers = hermesAvail ? workersOf(state, mySide) : [];
  const hermesSel = hermesOn && selCell !== null ? hermesWorkers.find((w) => w.cell === selCell || hermesTo[w.id] === selCell) ?? null : null;
  const hermesPlan: [number, number] | null = hermesWorkers.length === 2 ? [hermesTo[hermesWorkers[0].id] ?? hermesWorkers[0].cell!, hermesTo[hermesWorkers[1].id] ?? hermesWorkers[1].cell!] : null;
  const hermesOk = !!hermesPlan && hermesAll.some((a) => a.to[0] === hermesPlan[0] && a.to[1] === hermesPlan[1]);

  const moveTargets: MoveTarget3D[] = [];
  if (hermesOn && hermesSel) {
    for (const c of hermesReach(state, hermesSel.id)) if (c !== hermesSel.cell) moveTargets.push({ cell: c, kind: "hermes" });
  } else if (selectedWorker !== null && !promBuild) {
    const opts = moveOptions(state, selectedWorker);
    for (const m of moves.filter((x) => x.worker === selectedWorker)) {
      const o = opts.find((x) => x.to === m.to);
      moveTargets.push({ cell: m.to, kind: o?.swap !== undefined ? "swap" : o?.push ? "push" : "move" });
    }
  }

  /** Build choices shown now: one per cell (Atlas' dome toggle decides between block and dome). */
  const shownBuilds = (() => {
    if (!myTurn) return [] as Extract<EngineAction, { type: "build" }>[];
    const pool = buildStage ? builds : promBuild ? preBuilds.filter((b) => selectedWorker === null || b.worker === selectedWorker) : [];
    const byCell = new Map<number, Extract<EngineAction, { type: "build" }>>();
    for (const b of pool) {
      const prev = byCell.get(b.cell);
      const wantDome = atlasDome || state.heights[b.cell] >= 3;
      if (!prev || (b.dome === wantDome && prev.dome !== wantDome)) byCell.set(b.cell, b);
    }
    return [...byCell.values()];
  })();
  const buildTargets: BuildTarget3D[] = shownBuilds.map((b) => ({ cell: b.cell, level: b.dome ? 4 : state.heights[b.cell] + 1 }));

  const selectable = myTurn && moveStage && !promBuild ? (hermesOn ? hermesWorkers.map((w) => hermesTo[w.id] ?? w.cell!) : moverIds.map((id) => state.workers[id].cell!)) : promBuild ? [...new Set(preBuilds.map((b) => state.workers[b.worker].cell!))] : [];
  const threats = useMemo(() => threatCells(state), [state]);

  const hintNow = hint && hint.step === step ? hint.plan : null;
  const hintView = (() => {
    if (!hintNow) return null;
    const mv = hintNow.find((a) => a.type === "move") as Extract<EngineAction, { type: "move" }> | undefined;
    const bd = hintNow.filter((a) => a.type === "build") as Extract<EngineAction, { type: "build" }>[];
    const hm = hintNow.find((a) => a.type === "hermes") as Extract<EngineAction, { type: "hermes" }> | undefined;
    const from = mv ? state.workers[mv.worker].cell : null;
    return { from, to: mv ? mv.to : (hm?.to[0] ?? null), build: bd.at(-1)?.cell ?? null, text: describePlan(hintNow) };
  })();

  function describePlan(plan: EngineAction[]): string {
    const parts: string[] = [];
    for (const a of plan) {
      if (a.type === "move") parts.push(`${cellName(state.workers[a.worker].cell!)}→${cellName(a.to)} 이동`);
      else if (a.type === "build") parts.push(`${cellName(a.cell)}에 ${a.dome ? "돔" : "건설"}`);
      else if (a.type === "hermes") parts.push(`헤르메스 걷기 ${a.to.map(cellName).join("·")}`);
      else if (a.type === "skip") parts.push("멈춤");
    }
    return parts.join(" → ");
  }

  // ── input ──
  function send(a: EngineAction) {
    onAction(a);
  }
  function describeCell(c: number): string {
    const h = state.heights[c];
    const w = workerAt(state, c);
    const base = `${cellName(c)} · ${state.domes[c] ? `${LEVEL_NAME[h]} + 돔(완성된 탑 — 아무도 못 가요)` : LEVEL_NAME[h]}`;
    if (w) return `${base} · ${sideLabel(w.side)}의 일꾼${w.side === mySide ? " (내 일꾼)" : ""}`;
    if (threats.some((t) => t.cell === c)) return `${base} · ⚠️ 2층 일꾼이 바로 옆 — 여기로 오르면 승리! 돔으로 막을 수 있어요`;
    return base;
  }
  function onCell(c: number) {
    if (!myTurn) {
      setInfo(describeCell(c));
      return;
    }
    if (state.phase === "place") {
      const a = places.find((p) => p.cell === c);
      if (a) send(a);
      else setInfo(`${cellName(c)} — 이미 일꾼이 있어요. 빈 칸을 골라요.`);
      return;
    }
    if (state.phase !== "play") return;
    if (hermesOn) {
      const own = hermesWorkers.find((w) => (hermesTo[w.id] ?? w.cell) === c);
      if (own) {
        sound().play("ui");
        setSelCell(own.cell);
        return;
      }
      if (hermesSel && hermesReach(state, hermesSel.id).includes(c)) {
        sound().play("ui");
        setHermesTo({ ...hermesTo, [hermesSel.id]: c });
        setSelCell(null);
        return;
      }
      setInfo("🪽 같은 높이로 이어진 빈 칸만 갈 수 있어요. 일꾼을 먼저 누르세요.");
      return;
    }
    // build (incl. Prometheus' first build)
    const b = shownBuilds.find((x) => x.cell === c);
    if (b && (buildStage || promBuild)) {
      send(b);
      return;
    }
    if (moveStage) {
      const w = workerAt(state, c);
      if (w && w.side === mySide && (moverIds.includes(w.id) || promBuild)) {
        sound().play("ui");
        setSelCell(selCell === c ? null : c);
        return;
      }
      if (selectedWorker !== null) {
        const m = moves.find((x) => x.worker === selectedWorker && x.to === c);
        if (m) {
          send(m);
          return;
        }
      }
    }
    setInfo(describeCell(c));
  }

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
      case "pick":
        return `🃏 ${who} — ${GOD_INFO[e.god!].emoji} ${GOD_INFO[e.god!].name} 선택`;
      case "place":
        return `📍 ${who} 일꾼 → ${cellName(e.cell!)}`;
      case "move": {
        const extra = e.swapped !== undefined ? " ☀️ 자리 바꾸기" : e.pushed ? ` 🐂 ${cellName(e.pushed[1])}로 밀기` : "";
        return `🚶 ${who} ${cellName(e.from!)}→${cellName(e.to!)}${e.up ? " ⬆️" : ""}${extra}`;
      }
      case "hermes":
        return `🪽 ${who} 헤르메스 걷기 ${e.walks!.map(([a, b]) => (a === b ? cellName(a) : `${cellName(a)}→${cellName(b)}`)).join(" · ")}`;
      case "build":
        return `🧱 ${who} ${cellName(e.cell!)} ${e.dome ? (e.level === 4 && e.god === "atlas" ? "🌍 돔(아틀라스)" : "돔으로 탑 완성") : `${e.level}층`}${e.blocked ? " 🛡️ 막기!" : ""}`;
      case "skip":
        return `⏭️ ${who} 능력 그만 쓰기`;
      case "undo":
        return `↩ ${who} 되돌리기`;
      case "timeout":
        return `⏰ ${who} 시간 초과 — 자동 진행`;
      case "out":
        return `💀 ${sideLabel(e.side!)} — 더 둘 수 없어 탈락`;
      case "win":
        return `🏆 ${sideLabel(e.side!)} 승리! ${e.reason === "climb" ? "3층 정복" : e.reason === "pan" ? "🐐 판의 뛰어내리기" : "마지막 생존"}`;
      default:
        return null;
    }
  }

  const winnerCell = state.phase === "gameOver" && (state.winReason === "climb" || state.winReason === "pan") ? (state.last.move?.to ?? null) : null;
  const workers3d = state.workers.flatMap((w) => (w.cell === null ? [] : [{ id: w.id, side: w.side, cell: w.cell }]));
  const placeTargets = myTurn && state.phase === "place" ? places.map((p) => p.cell) : [];
  const shownMoveTargets = myTurn ? moveTargets : [];

  const guide = (() => {
    if (state.phase === "gameOver") return "🏁 게임 끝";
    if (state.phase === "draft") return myTurn ? "🃏 이번 판에 쓸 신을 하나 고르세요" : `${nameOf(state.turn)} 신을 고르는 중…`;
    if (state.phase === "place") return myTurn ? `📍 일꾼을 놓을 빈 칸을 누르세요 (${2 - workersOf(state, mySide).filter((w) => w.cell !== null).length}개 남음) · 가운데가 유리해요` : `${nameOf(state.turn)} 일꾼을 놓는 중…`;
    if (!myTurn) return `${nameOf(state.turn)} ${moveStage ? "이동을 고르는 중…" : "지을 곳을 고르는 중…"}`;
    if (hermesOn) return hermesSel ? "🪽 같은 높이의 도착 칸을 누르세요 (하늘색) — 다 정했으면 ‘걷기 확정’" : "🪽 걸을 일꾼을 누르세요. 두 일꾼 모두 옮길 수 있어요";
    if (promBuild) return "🔥 먼저 지을 칸을 누르세요 (흰 미리보기) — 그 일꾼은 이번에 위로 못 올라가요";
    if (ts.stage === "move2") return "🏹 한 번 더 이동할 칸을 누르거나 ‘이동 끝’";
    if (ts.stage === "build2") return myGod === "hephaestus" ? "🔨 같은 칸에 한 층 더 얹거나 ‘그만 짓기’" : "🌾 다른 칸에 한 번 더 짓거나 ‘그만 짓기’";
    if (buildStage) return "③ 지을 칸을 누르세요 — 흰 미리보기가 다음 층, 파란 건 돔";
    const danger = threats.filter((t) => t.side !== mySide);
    if (danger.length) return `⚠️ 상대가 ${danger.map((d) => cellName(d.cell)).join("·")}로 오르면 져요! 그 칸에 돔을 올리거나 막으세요`;
    const mine = threats.filter((t) => t.side === mySide);
    if (mine.length) return `🏆 ${mine.map((d) => cellName(d.cell)).join("·")}로 오르면 승리!`;
    return selectedWorker === null ? "① 움직일 일꾼(노란 고리)을 누르세요" : "② 초록 원판 칸을 눌러 이동 (오를 땐 한 층까지)";
  })();

  const view3d = board.view === "3d";
  const quarters = VIEW_QUARTERS[mySide] ?? 0;

  const boardNode = view3d ? (
    <Frame3D hint="드래그로 돌리기 · 두 손가락/휠로 확대 · 두 번 탭하면 원래대로">
      <Santorini3D
        heights={state.heights}
        domes={state.domes}
        workers={workers3d}
        colors={SIDE_COLORS}
        viewAngle={VIEW_ANGLE[mySide] ?? 0}
        selectable={selectable}
        selected={hermesOn ? (hermesSel ? (hermesTo[hermesSel.id] ?? hermesSel.cell) : null) : selectedWorker !== null ? state.workers[selectedWorker].cell : null}
        moveTargets={shownMoveTargets}
        buildTargets={buildTargets}
        placeTargets={placeTargets}
        threats={threats.map((t) => t.cell)}
        last={{ from: state.last.move?.from ?? null, to: state.last.move?.to ?? null, builds: state.last.builds }}
        hint={hintView}
        winnerCell={winnerCell}
        key={quality}
        quality={quality}
        onCell={onCell}
      />
    </Frame3D>
  ) : (
    <Board2D
      state={state}
      quarters={quarters}
      selectable={selectable}
      selected={selectedWorker !== null ? state.workers[selectedWorker].cell : hermesSel ? (hermesTo[hermesSel.id] ?? hermesSel.cell) : null}
      moveTargets={shownMoveTargets}
      buildTargets={buildTargets}
      placeTargets={placeTargets}
      threats={threats.map((t) => t.cell)}
      hint={hintView}
      hermesTo={hermesOn ? hermesTo : {}}
      onCell={onCell}
    />
  );

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#0e3a5c] via-[#0a2a44] to-[#06182a] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn} sound={false} />
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">🏛️</span>
          산토리니
          {team && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-sky-100">🤝 2:2 팀전</span>}
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-sky-100">{state.options.gods === "off" ? "📜 고전" : state.options.gods === "random" ? "🎲 신 무작위" : "🃏 신 드래프트"}</span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-sky-100">{TIMER_INFO[state.options.timer].label}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {state.phase !== "gameOver" && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>}
          <ViewToggle board={board} />
          <SuiteSoundHud suite={sound} icon="🏛️" label="에게해의 바람" preview="dome" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* players */}
      <div className={`grid gap-1.5 ${state.playerCount === 3 ? "grid-cols-3" : state.playerCount === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2"}`}>
        {Array.from({ length: state.playerCount }, (_, seat) => {
          const side = sideOf(state, seat);
          const god = godOf(state, side);
          const turn = state.turn === seat && state.phase !== "gameOver";
          const out = state.eliminated[side];
          const top = Math.max(0, ...workersOf(state, side).map((w) => (w.cell === null ? 0 : state.heights[w.cell])));
          return (
            <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${turn ? "border-sky-300 bg-sky-300/15" : "border-white/10 bg-black/25"} ${out ? "opacity-50" : ""}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <span style={{ color: SIDE_COLORS[side] }} aria-hidden>
                    {SIDE_SHAPES[side]}
                  </span>
                  <span className="truncate">
                    {nameOf(seat)}
                    {seat === viewerSeat ? " (나)" : ""}
                  </span>
                  {!connectedSeats.has(seat) && <span className="text-[10px] text-white/55">📡</span>}
                </span>
                {turn && <span className="shrink-0 animate-pulse">🏛️</span>}
                {out && <span className="shrink-0">💀</span>}
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 text-white/70">
                {god ? (
                  <button className="truncate rounded-full px-1.5 py-0.5 text-left font-semibold" style={{ background: `${GOD_INFO[god].color}33` }} onClick={() => setInfo(`${GOD_INFO[god].emoji} ${GOD_INFO[god].name}(${GOD_INFO[god].title}) — ${GOD_INFO[god].power}`)}>
                    {GOD_INFO[god].emoji} {GOD_INFO[god].name}
                  </button>
                ) : (
                  <span>{team ? TEAM_NAMES[side] : "고전 규칙"}</span>
                )}
                <span className="shrink-0 font-bold text-white/85" title="가장 높이 선 일꾼">
                  ⛰️ {LEVEL_NAME[top]}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {coach && state.phase !== "gameOver" && (
        <div className="rounded-2xl border border-sky-300/50 bg-sky-300/15 p-3 text-xs leading-relaxed">
          <div className="mb-1 flex items-center justify-between text-sm font-black text-sky-50">
            <span>👋 처음이신가요? 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
              알겠어요 ✕
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-sky-50/90">
            <li>
              내 차례: 일꾼 하나를 <b>옆 칸으로 이동</b>(대각선 OK) → 그 일꾼 옆에 <b>한 층 짓기</b>.
            </li>
            <li>
              올라갈 땐 <b>한 층씩만</b>, 내려갈 땐 몇 층이든. 돔이 덮인 칸은 못 가요.
            </li>
            <li>
              <b>3층 위로 올라서면 승리!</b> 상대가 2층에서 3층 옆에 있으면(⚠️) 그 3층에 <b>돔</b>을 올려 막으세요.
            </li>
            <li>헷갈리면 💡 추천 수. 이동했는데 마음이 바뀌면 ↩ 되돌리기(짓기 전까지).</li>
          </ol>
        </div>
      )}

      {state.phase === "draft" && state.draft && <DraftPanel state={state} myTurn={myTurn} viewerSeat={viewerSeat} sideLabel={sideLabel} onPick={(god) => send({ type: "pick", seat: viewerSeat, step, god })} />}

      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start">
        <div className="lg:min-w-0 lg:flex-1">{boardNode}</div>

        {/* controls */}
        <div className="flex flex-col gap-2.5 lg:w-72">
          {state.phase === "gameOver" ? (
            <FinalPanel state={state} nameOf={nameOf} sideLabel={sideLabel} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
          ) : (
            <div className={PANEL}>
              <div className={H}>
                <span>🏛️ {myTurn ? "내 차례!" : `${nameOf(state.turn)} 차례`}</span>
                {state.phase === "play" && <span className="font-normal text-sky-200">{ts.stage === "move" || ts.stage === "move2" ? "이동" : "건설"} 단계</span>}
              </div>
              <p className={`rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${myTurn ? "bg-sky-300/15 text-sky-50" : "bg-white/5 text-white/70"}`}>{guide}</p>

              {myTurn && state.phase === "play" && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {ts.stage === "move2" && canSkipNow && (
                    <button onClick={() => send({ type: "skip", seat: viewerSeat, step })} className="flex-1 rounded-xl bg-emerald-400 px-2 py-2 text-xs font-black text-black hover:bg-emerald-300">
                      🏹 이동 끝 → 짓기
                    </button>
                  )}
                  {ts.stage === "build2" && canSkipNow && (
                    <button onClick={() => send({ type: "skip", seat: viewerSeat, step })} className="flex-1 rounded-xl bg-emerald-400 px-2 py-2 text-xs font-black text-black hover:bg-emerald-300">
                      {myGod === "hephaestus" ? "🔨" : "🌾"} 그만 짓기
                    </button>
                  )}
                  {atlasAvail && (
                    <button onClick={() => setAtlasDome(!atlasDome)} aria-pressed={atlasDome} className={`flex-1 rounded-xl border px-2 py-2 text-xs font-bold ${atlasDome ? "border-blue-300 bg-blue-500/40" : "border-white/20 bg-white/5"}`}>
                      🌍 돔으로 짓기 {atlasDome ? "켜짐" : "꺼짐"}
                    </button>
                  )}
                  {promAvail && (
                    <button
                      onClick={() => {
                        setPromBuild(!promBuild);
                        setSelCell(null);
                      }}
                      aria-pressed={promBuild}
                      className={`flex-1 rounded-xl border px-2 py-2 text-xs font-bold ${promBuild ? "border-orange-300 bg-orange-500/40" : "border-white/20 bg-white/5"}`}
                    >
                      🔥 {promBuild ? "먼저 짓기 취소" : "이동 전에 먼저 짓기"}
                    </button>
                  )}
                  {hermesAvail && (
                    <button
                      onClick={() => {
                        setHermesOn(!hermesOn);
                        setHermesTo({});
                        setSelCell(null);
                      }}
                      aria-pressed={hermesOn}
                      className={`flex-1 rounded-xl border px-2 py-2 text-xs font-bold ${hermesOn ? "border-violet-300 bg-violet-500/40" : "border-white/20 bg-white/5"}`}
                    >
                      🪽 {hermesOn ? "보통 이동으로" : "헤르메스 걷기"}
                    </button>
                  )}
                  {hermesOn && (
                    <button disabled={!hermesOk} onClick={() => hermesPlan && send({ type: "hermes", seat: viewerSeat, step, to: hermesPlan })} className="flex-1 rounded-xl bg-violet-400 px-2 py-2 text-xs font-black text-black hover:bg-violet-300 disabled:opacity-40">
                      🪽 걷기 확정
                    </button>
                  )}
                  {canUndo(state) && (
                    <button onClick={() => send({ type: "undo", seat: viewerSeat, step })} className="rounded-xl border border-white/20 bg-white/5 px-2 py-2 text-xs font-bold hover:bg-white/15">
                      ↩ 되돌리기
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const plan = hintPlan(state);
                      if (plan) {
                        setHint({ step, plan });
                        setInfo(`💡 ${describePlan(plan)}`);
                      }
                    }}
                    className="rounded-xl border border-sky-300/40 bg-sky-400/15 px-2 py-2 text-xs font-bold text-sky-50 hover:bg-sky-400/25"
                    title="Lv.8 봇이라면 이렇게 둬요 (이동 + 건설)"
                  >
                    💡 추천 수
                  </button>
                </div>
              )}
              <p className="mt-2 min-h-8 rounded-lg bg-black/30 px-2 py-1 text-[11px] text-white/75">{info ?? (hintView ? `💡 ${hintView.text}` : "👆 칸이나 일꾼을 누르면 설명이 나와요.")}</p>
            </div>
          )}

          {state.phase !== "gameOver" && myGod && (
            <div className={PANEL}>
              <div className={H}>
                <span>
                  {GOD_INFO[myGod].emoji} 나의 신 — {GOD_INFO[myGod].name}
                </span>
                <span className="font-normal text-white/60">{GOD_INFO[myGod].when}</span>
              </div>
              <p className="text-[11px] leading-relaxed text-white/80">{GOD_INFO[myGod].power}</p>
            </div>
          )}

          <div className={PANEL}>
            <div className={H}>
              <span>🧱 남은 블록</span>
              {state.athena !== null && <span className="font-normal text-slate-200">🦉 아테나: {sideLabel(state.athena)} 말고는 못 올라가요</span>}
            </div>
            <div className="grid grid-cols-4 gap-1 text-center text-[11px]">
              {(
                [
                  ["1층", state.supply.l1, SUPPLY_START.l1],
                  ["2층", state.supply.l2, SUPPLY_START.l2],
                  ["3층", state.supply.l3, SUPPLY_START.l3],
                  ["🔵 돔", state.supply.dome, SUPPLY_START.dome],
                ] as const
              ).map(([label, left, max]) => (
                <span key={label} className={`rounded-lg px-1 py-1 ${left === 0 ? "bg-rose-500/30" : "bg-black/25"}`}>
                  <b>{label}</b>
                  <br />
                  <span className="tabular-nums text-white/75">
                    {left}/{max}
                  </span>
                </span>
              ))}
            </div>
          </div>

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
        {sideCount(state)}편 · 지금까지 {state.turnCount}차례 · 3층 위로 올라서면 승리
      </p>
    </div>
  );
}

/* ── 2D board ── */

function Board2D({
  state,
  quarters,
  selectable,
  selected,
  moveTargets,
  buildTargets,
  placeTargets,
  threats,
  hint,
  hermesTo,
  onCell,
}: {
  state: SantoriniState;
  quarters: number;
  selectable: number[];
  selected: number | null;
  moveTargets: MoveTarget3D[];
  buildTargets: BuildTarget3D[];
  placeTargets: number[];
  threats: number[];
  hint: { from: number | null; to: number | null; build: number | null } | null;
  hermesTo: Record<number, number>;
  onCell: (c: number) => void;
}) {
  const P = 4;
  const S = (100 - 2 * P) / 5;
  /** display position of a cell after turning the island so my side is at the bottom */
  const pos = (cell: number) => {
    const r = Math.floor(cell / 5);
    const c = cell % 5;
    const [dr, dc] = quarters === 2 ? [4 - r, 4 - c] : quarters === 1 ? [c, 4 - r] : [r, c];
    return { x: P + dc * S, y: P + dr * S };
  };
  const center = (cell: number) => {
    const p = pos(cell);
    return { x: p.x + S / 2, y: p.y + S / 2 };
  };
  const kindColor: Record<MoveTarget3D["kind"], string> = { move: "#4ade80", swap: "#c084fc", push: "#fb923c", hermes: "#22d3ee" };
  const sel = new Set(selectable);
  const ghosts = new Map(buildTargets.map((b) => [b.cell, b.level]));
  const marks = new Map(moveTargets.map((m) => [m.cell, m.kind]));
  const placeSet = new Set(placeTargets);
  const threatSet = new Set(threats);
  const last = state.last;
  // hermes: show planned positions
  const shownWorkers = state.workers.flatMap((w) => (w.cell === null ? [] : [{ ...w, cell: hermesTo[w.id] ?? w.cell }]));
  return (
    <div className={PANEL}>
      <svg viewBox="0 0 100 100" className="mx-auto block w-full max-w-[520px] select-none" role="img" aria-label="산토리니 섬 (위에서 본 모습)">
        <rect x={0} y={0} width={100} height={100} rx={5} fill="#1c6fa6" />
        <rect x={P - 1.5} y={P - 1.5} width={100 - 2 * P + 3} height={100 - 2 * P + 3} rx={3} fill="#e7d4a6" />
        {Array.from({ length: 25 }, (_, cell) => {
          const { x, y } = pos(cell);
          const h = state.heights[cell];
          const isLast = last.move && (last.move.from === cell || last.move.to === cell);
          return (
            <g key={cell} onClick={() => onCell(cell)} style={{ cursor: "pointer" }}>
              <rect x={x + 0.4} y={y + 0.4} width={S - 0.8} height={S - 0.8} rx={1.2} fill={(Math.floor(cell / 5) + (cell % 5)) % 2 ? "#86b45a" : "#76a34b"} />
              {isLast && <rect x={x + 0.4} y={y + 0.4} width={S - 0.8} height={S - 0.8} rx={1.2} fill="#facc15" opacity={0.3} />}
              {[1, 2, 3].map((lv) =>
                lv <= h ? <rect key={lv} x={x + 0.4 + lv * 1.9} y={y + 0.4 + lv * 1.9} width={S - 0.8 - lv * 3.8} height={S - 0.8 - lv * 3.8} rx={0.8} fill={lv === 3 ? "#ffffff" : lv === 2 ? "#f1ece0" : "#e4dccb"} stroke="#9c8f78" strokeWidth={0.35} /> : null,
              )}
              {last.builds.includes(cell) && <rect x={x + 0.8} y={y + 0.8} width={S - 1.6} height={S - 1.6} rx={1} fill="none" stroke="#fff" strokeWidth={0.6} strokeDasharray="1.2 0.8" />}
              {state.domes[cell] && <circle cx={x + S / 2} cy={y + S / 2} r={S * 0.3} fill="#1d5fd6" stroke="#e0ecff" strokeWidth={0.6} />}
              <text x={x + 1.4} y={y + 3.4} fontSize={2.4} fill="rgba(0,0,0,.45)" fontWeight={700} style={{ pointerEvents: "none" }}>
                {cellName(cell)}
              </text>
              {h > 0 && !state.domes[cell] && (
                <text x={x + S - 1.4} y={y + S - 1.4} textAnchor="end" fontSize={3.4} fill="#3b3326" fontWeight={900} style={{ pointerEvents: "none" }}>
                  {h}
                </text>
              )}
              {threatSet.has(cell) && <rect x={x + 0.6} y={y + 0.6} width={S - 1.2} height={S - 1.2} rx={1.2} fill="none" stroke="#ef4444" strokeWidth={1} style={{ animation: "st-pulse 0.9s ease-in-out infinite" }} />}
              {ghosts.has(cell) && (
                <g style={{ pointerEvents: "none" }}>
                  <rect x={x + 2.4} y={y + 2.4} width={S - 4.8} height={S - 4.8} rx={1.4} fill={ghosts.get(cell) === 4 ? "rgba(96,165,250,.55)" : "rgba(255,255,255,.55)"} stroke="#fff" strokeWidth={0.6} strokeDasharray="1.4 0.9" style={{ animation: "st-pulse 1.1s ease-in-out infinite" }} />
                  <text x={x + S / 2} y={y + S / 2 + 1.6} textAnchor="middle" fontSize={4} fontWeight={900} fill="#0b2235">
                    {ghosts.get(cell) === 4 ? "돔" : `+${ghosts.get(cell)}`}
                  </text>
                </g>
              )}
              {(marks.has(cell) || placeSet.has(cell)) && <circle cx={x + S / 2} cy={y + S / 2} r={S * 0.22} fill={kindColor[marks.get(cell) ?? "move"]} opacity={0.75} style={{ pointerEvents: "none", animation: "st-pulse 1s ease-in-out infinite" }} />}
            </g>
          );
        })}
        {hint?.from != null && hint.to != null && (
          <line x1={center(hint.from).x} y1={center(hint.from).y} x2={center(hint.to).x} y2={center(hint.to).y} stroke="#38bdf8" strokeWidth={1.2} strokeDasharray="2 1.2" markerEnd="url(#st-arrow)" style={{ pointerEvents: "none" }} />
        )}
        {hint?.build != null && <circle cx={center(hint.build).x} cy={center(hint.build).y} r={S * 0.42} fill="none" stroke="#38bdf8" strokeWidth={1} style={{ pointerEvents: "none" }} />}
        <defs>
          <marker id="st-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#38bdf8" />
          </marker>
        </defs>
        {shownWorkers.map((w) => {
          const c = center(w.cell);
          const isSel = selected === w.cell;
          return (
            <g key={w.id} transform={`translate(${c.x} ${c.y})`} onClick={() => onCell(w.cell)} style={{ cursor: "pointer", transition: "transform .35s" }}>
              {(sel.has(w.cell) || isSel) && <circle r={6.2} fill="none" stroke="#fde047" strokeWidth={isSel ? 1.3 : 0.8} style={{ animation: isSel ? undefined : "st-pulse 1s ease-in-out infinite" }} />}
              <circle r={4.6} fill={SIDE_COLORS[w.side]} stroke="#0b1b2b" strokeWidth={0.8} />
              <text y={1.7} textAnchor="middle" fontSize={4.6} fontWeight={900} fill="#fff" style={{ pointerEvents: "none" }}>
                {SIDE_SHAPES[w.side]}
              </text>
            </g>
          );
        })}
      </svg>
      <style>{`@keyframes st-pulse{0%,100%{opacity:.45}50%{opacity:1}}`}</style>
      <p className="mt-1 text-center text-[10px] text-white/55">숫자 = 높이 · 파란 원 = 돔 · 초록 = 이동 · 흰 점선 = 지을 곳(+층) · 붉은 테두리 = 3층 위협</p>
    </div>
  );
}

/* ── draft ── */

function DraftPanel({ state, myTurn, viewerSeat, sideLabel, onPick }: { state: SantoriniState; myTurn: boolean; viewerSeat: SeatIndex; sideLabel: (side: number) => string; onPick: (god: GodId) => void }) {
  const d = state.draft!;
  const picked = state.gods.map((g, side) => (g ? { side, g } : null)).filter((x): x is { side: number; g: GodId } => !!x);
  return (
    <div className={`${PANEL} border-sky-300/40`}>
      <div className={H}>
        <span>🃏 신 드래프트 — 늦게 두는 사람부터 고르기</span>
        <span className="font-normal text-white/60">{myTurn ? "내가 고를 차례!" : "기다리는 중…"}</span>
      </div>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
        {d.offer.map((g) => (
          <button key={g} disabled={!myTurn} onClick={() => onPick(g)} className="flex flex-col items-start gap-0.5 rounded-xl border-2 px-2 py-2 text-left transition enabled:hover:scale-[1.02] disabled:opacity-70" style={{ borderColor: GOD_INFO[g].color, background: `${GOD_INFO[g].color}22` }}>
            <span className="text-sm font-black">
              {GOD_INFO[g].emoji} {GOD_INFO[g].name} <span className="text-[10px] font-semibold text-white/60">{GOD_INFO[g].title}</span>
            </span>
            <span className="text-[11px] leading-snug text-white/85">{GOD_INFO[g].power}</span>
          </button>
        ))}
      </div>
      {picked.length > 0 && (
        <p className="mt-1.5 text-[11px] text-white/70">
          고른 신: {picked.map((p) => `${sideLabel(p.side)} ${GOD_INFO[p.g].emoji}${GOD_INFO[p.g].name}`).join(" · ")}
          {sideOf(state, viewerSeat) === d.order.at(-1) && " — 나는 마지막에 남은 신 중에서 골라요"}
        </p>
      )}
    </div>
  );
}

/* ── final ── */

function FinalPanel({ state, nameOf, sideLabel, viewerSeat, onGameEnd }: { state: SantoriniState; nameOf: (s: SeatIndex) => string; sideLabel: (side: number) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  const sides = [...new Map(ranks.map((r) => [r.side, r])).values()];
  const mySide = sideOf(state, viewerSeat);
  const reason = state.winReason === "climb" ? "🏛️ 3층 정복!" : state.winReason === "pan" ? "🐐 판의 뛰어내리기!" : state.winReason === "lastStanding" ? "💀 상대가 더 둘 수 없어 승리" : "⏳ 차례 한도";
  return (
    <div className={`${PANEL} border-sky-300/40`}>
      <div className={H}>
        <span>🏆 한 판 끝 — {reason}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {sides.map((r) => {
          const members = ranks.filter((x) => x.side === r.side).map((x) => nameOf(x.seat));
          const god = state.gods[r.side];
          return (
            <div key={r.side} className={`flex items-center justify-between gap-2 rounded-xl px-2 py-2 text-sm font-bold ${r.side === mySide ? "bg-sky-300/15" : "bg-black/25"}`}>
              <span className="truncate">
                {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <span style={{ color: SIDE_COLORS[r.side] }}>{SIDE_SHAPES[r.side]}</span> {state.playerCount === 4 ? `${sideLabel(r.side)} (${members.join(", ")})` : members[0]}
              </span>
              <span className="shrink-0 text-[11px] text-white/70">
                {god ? `${GOD_INFO[god].emoji}${GOD_INFO[god].name} · ` : ""}
                {state.eliminated[r.side] ? "탈락" : `⛰️ ${LEVEL_NAME[r.height]}`}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-white/60">총 {state.turnCount}차례 · 지은 블록 {SUPPLY_START.l1 - state.supply.l1 + SUPPLY_START.l2 - state.supply.l2 + SUPPLY_START.l3 - state.supply.l3}개 · 돔 {SUPPLY_START.dome - state.supply.dome}개</p>
      <button onClick={onGameEnd} className="mt-3 w-full rounded-xl bg-sky-400 py-2.5 text-sm font-bold text-black hover:bg-sky-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
