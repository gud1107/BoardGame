"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  autoBuild,
  buildableCells,
  buildError,
  BUILDING_IDS,
  BUILDINGS,
  CELLS,
  computeRankings,
  explainCell,
  finalScore,
  GOALS,
  pendingSeats,
  PICKS,
  permitsNeeded,
  ROUNDS,
  roundMs,
  scoreCity,
  SIZE,
  TUNING,
  WILD,
  type Building,
  type CityState,
  type EngineAction,
  type Face,
  type Grid,
  type LogEntry,
  type Pick,
  type SeatIndex,
} from "./engine";
import { citySoundCues, cityIntensity, getDiceCitySound } from "./diceCitySound";

export interface DiceCityBoardProps {
  state: CityState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#1d1a2e]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/85";
const SEAT_SHAPES = ["●", "▲", "■", "◆", "★", "✚", "⬟", "⬢"];
const SEAT_COLORS = ["#f472b6", "#38bdf8", "#facc15", "#4ade80", "#c084fc", "#fb923c", "#f87171", "#2dd4bf"];
const COACH_KEY = "dice-city-coach-v1";

const faceEmoji = (f: Face) => (f === "wild" ? WILD.emoji : BUILDINGS[f].emoji);
const faceName = (f: Face) => (f === "wild" ? WILD.name : BUILDINGS[f].name);

/** Ms left in this step by this client's own clock (negative once overdue). */
function useStepClock(step: number, total: number): number {
  const [left, setLeft] = useState({ step, ms: total });
  useEffect(() => {
    const at = Date.now();
    let lastSec = Math.ceil(total / 1000);
    const tick = () => {
      const ms = total - (Date.now() - at);
      // re-render only when the shown second changes (or once overdue, for the timeout grace)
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

function applyPicks(grid: Grid, picks: readonly Pick[]): Grid {
  const g = [...grid];
  for (const p of picks) g[p.cell] = p.as;
  return g;
}

function logText(e: LogEntry, nameOf: (s: SeatIndex) => string): string | null {
  const who = e.seat >= 0 ? nameOf(e.seat) : "";
  switch (e.kind) {
    case "round":
      return `🎲 ${e.round}라운드 — 주사위를 굴렸어요`;
    case "goal":
      return `${who} ${GOALS[e.goal!].emoji} ${GOALS[e.goal!].name} 달성! +${e.n}${e.n === TUNING.goalFirst ? " (1등)" : ""}`;
    case "permit":
      return `${who} 🔧 특례 허가 사용`;
    case "timeout":
      return `${who} ⏰ 시간 초과 — 자동으로 지었어요`;
    case "end":
      return "🏁 도시 완성! 게임 끝";
    default:
      return null;
  }
}

export default function DiceCityBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: DiceCityBoardProps) {
  const sound = getDiceCitySound;
  useSoundCues(state, sound, citySoundCues);
  useSuiteBgm(sound, state.phase !== "gameOver", cityIntensity(state));

  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const me = state.players[viewerSeat];
  const pending = pendingSeats(state);
  const myPending = pending.includes(viewerSeat);
  const step = state.step;

  // ── local build-in-progress (reset on every new round) ──
  const [picks, setPicks] = useState<Pick[]>([]);
  const [selDie, setSelDie] = useState<number | null>(null);
  const [selType, setSelType] = useState<Building | null>(null);
  const [usePermit, setUsePermit] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [hinted, setHinted] = useState(false);
  const [pickStep, setPickStep] = useState(step);
  if (pickStep !== step) {
    setPickStep(step);
    setPicks([]);
    setSelDie(null);
    setSelType(null);
    setUsePermit(false);
    setInfo(null);
    setHinted(false);
  }

  // ── coach card for first-timers ──
  // the room is client-only (dynamic ssr:false), so localStorage is there on first render
  const [coach, setCoach] = useState(() => {
    try {
      return typeof window !== "undefined" && !window.localStorage.getItem(COACH_KEY);
    } catch {
      return false; // private mode
    }
  });
  const closeCoach = () => {
    setCoach(false);
    try {
      window.localStorage.setItem(COACH_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  // ── clock: own seat times itself out; the host covers silent seats after a grace ──
  const total = roundMs(state.round);
  const remaining = useStepClock(step, total);
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || seconds > 5 || seconds <= 0 || tickRef.current === seconds) return;
    tickRef.current = seconds;
    sound().play("tick");
  }, [myPending, seconds, sound]);
  const timedOutRef = useRef("");
  useEffect(() => {
    if (state.phase === "gameOver" || remaining > 0) return;
    const seats = myPending ? [viewerSeat] : [];
    if (isHost && remaining <= -6000) for (const s of pending) if (s !== viewerSeat) seats.push(s);
    for (const seat of seats) {
      const key = `${step}:${seat}`;
      if (timedOutRef.current.includes(`|${key}|`)) continue;
      timedOutRef.current += `|${key}|`;
      // a half-finished build still counts if it is complete; otherwise the engine auto-builds
      if (seat === viewerSeat && picks.length === PICKS && !buildError(state, seat, picks)) onAction({ type: "build", seat, step, picks });
      else onAction({ type: "timeout", seat, step });
    }
  }, [remaining, myPending, isHost, pending, state, step, viewerSeat, onAction, picks]);

  const usedDice = new Set(picks.map((p) => p.die));
  const permitsLeft = me.permits - permitsNeeded(state.dice, picks);
  const previewGrid = useMemo(() => applyPicks(me.grid, myPending ? picks : (me.submitted ?? [])), [me.grid, me.submitted, picks, myPending]);
  const nowScore = useMemo(() => scoreCity(me.grid), [me.grid]);
  const previewScore = useMemo(() => scoreCity(previewGrid), [previewGrid]);
  const fs = finalScore(state, viewerSeat);
  const typeToPlace: Building | null = selDie === null ? null : selType;
  const buildable = useMemo(() => (myPending && typeToPlace && picks.length < PICKS ? new Set(buildableCells(previewGrid)) : new Set<number>()), [myPending, typeToPlace, picks.length, previewGrid]);
  // points each buildable cell would add right now
  const gains = useMemo(() => {
    const out = new Map<number, number>();
    if (!typeToPlace) return out;
    const base = previewScore.total;
    for (const c of buildable) {
      const g = [...previewGrid];
      g[c] = typeToPlace;
      out.set(c, scoreCity(g).total - base);
    }
    return out;
  }, [buildable, typeToPlace, previewGrid, previewScore.total]);

  function selectDie(i: number) {
    if (!myPending || usedDice.has(i) || picks.length >= PICKS) return;
    sound().play("pick");
    setSelDie(i);
    setUsePermit(false);
    setSelType(state.dice[i] === "wild" ? null : (state.dice[i] as Building));
    setInfo(null);
  }

  function chooseType(t: Building) {
    if (selDie === null) return;
    const face = state.dice[selDie];
    sound().play("ui");
    setSelType(t);
    if (face !== "wild") setUsePermit(t !== face);
  }

  function tapCell(c: number) {
    if (typeToPlace && selDie !== null && buildable.has(c)) {
      const next = [...picks, { die: selDie, cell: c, as: typeToPlace }];
      setPicks(next);
      sound().play("place", BUILDING_IDS.indexOf(typeToPlace));
      if (usePermit) sound().play("permit");
      setSelDie(null);
      setSelType(null);
      setUsePermit(false);
      setInfo(null);
      return;
    }
    if (typeToPlace && previewGrid[c] === null) {
      sound().play("invalid");
      setInfo("여기는 아직 지을 수 없어요 — 이미 지은 건물 바로 옆(상하좌우) 빈칸에만 지을 수 있어요.");
      return;
    }
    setInfo(previewGrid[c] ? explainCell(previewGrid, c) : "빈 땅이에요. 위에서 주사위를 먼저 고르면 지을 수 있는 칸이 빛나요.");
  }

  function undo() {
    if (!picks.length) return;
    sound().play("undo");
    setPicks(picks.slice(0, -1));
    setSelDie(null);
    setSelType(null);
    setUsePermit(false);
    setHinted(false);
  }

  function hint() {
    const best = autoBuild(state, viewerSeat);
    sound().play("hint");
    setPicks(best);
    setSelDie(null);
    setSelType(null);
    setUsePermit(false);
    setHinted(true);
    setInfo("💡 추천 수를 지도에 올려놨어요. 마음에 들면 🏗️ 건설 확정, 아니면 ↩️ 되돌리기.");
  }

  function confirm() {
    if (picks.length !== PICKS) return;
    const err = buildError(state, viewerSeat, picks);
    if (err) {
      sound().play("invalid");
      setInfo(err);
      return;
    }
    sound().play("confirm");
    onAction({ type: "build", seat: viewerSeat, step, picks });
  }

  const guide = !myPending
    ? "✔ 건설 완료! 다른 시장들을 기다리는 중…"
    : picks.length >= PICKS
      ? "③ 두 채 모두 놓았어요. 🏗️ 건설 확정을 누르세요 (↩️로 다시 고를 수 있어요)"
      : selDie === null
        ? `① 아래 주사위 ${PICKS - picks.length}개를 더 골라요 (${picks.length}/${PICKS})`
        : !typeToPlace
          ? "⭐ 자유! 지을 건물을 골라요"
          : `② 빛나는 칸을 눌러 ${BUILDINGS[typeToPlace].emoji} ${BUILDINGS[typeToPlace].name}을(를) 지어요 — 칸의 +숫자는 지금 바로 늘어나는 점수`;

  const recentLog = useMemo(
    () =>
      state.log
        .map((e) => ({ e, text: logText(e, nameOf) }))
        .filter((x) => x.text)
        .slice(-7)
        .reverse(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.log, names],
  );

  if (state.phase === "gameOver") {
    return (
      <div className="flex flex-col gap-2.5 rounded-3xl bg-gradient-to-b from-[#2a2140] via-[#1a1729] to-[#100f19] p-2 text-white sm:p-3">
        <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
      </div>
    );
  }

  const gainThisRound = previewScore.total - nowScore.total;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#2a2140] via-[#1a1729] to-[#100f19] p-2 text-white sm:p-3">
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🎲</span>
          주사위 도시계획
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
            {state.round}/{ROUNDS}라운드
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>
          <SuiteSoundHud suite={sound} icon="🎲" label="Blueprint Morning" preview="goal" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>
      <div className="flex gap-0.5" aria-label={`${ROUNDS}라운드 중 ${state.round}라운드`}>
        {Array.from({ length: ROUNDS }, (_, i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full ${i + 1 < state.round ? "bg-amber-300/70" : i + 1 === state.round ? "bg-amber-300" : "bg-white/10"}`} />
        ))}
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
            <li>매 라운드 모두가 같은 🎲 주사위 3개를 봐요. 그중 <b>2개를 골라</b> 내 지도에 지어요.</li>
            <li>
              건물은 <b>이미 지은 건물 바로 옆</b>에만 지을 수 있어요. 처음엔 가운데 🏛️ 시청 옆부터.
            </li>
            <li>건물마다 점수 내는 법이 달라요(아래 📋 점수표). 빛나는 칸의 <b>+숫자</b>가 지금 바로 얻는 점수예요.</li>
            <li>
              막히면 <b>💡 추천</b>, 칸을 누르면 그 칸의 점수 이유가 나와요. {ROUNDS}라운드 뒤 점수가 가장 높은 시장이 우승!
            </li>
          </ol>
        </div>
      )}

      {/* public goals */}
      <div className="grid grid-cols-3 gap-1.5">
        {state.goals.map((g) => {
          const def = GOALS[g];
          const claims = state.claims[g] ?? [];
          const mine = claims.find((c) => c.seat === viewerSeat);
          const prog = Math.min(def.need, def.progress(previewGrid));
          return (
            <div key={g} className={`flex flex-col gap-0.5 rounded-xl border p-1.5 text-[10px] ${mine ? "border-emerald-300/60 bg-emerald-400/15" : "border-white/10 bg-black/25"}`} title={def.desc}>
              <div className="flex items-center gap-1 text-[11px] font-black">
                <span className="text-base leading-none">{def.emoji}</span>
                <span className="truncate">{def.name}</span>
              </div>
              <div className="leading-tight text-white/65">{def.desc}</div>
              <div className="mt-auto flex items-center gap-1">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                  <span className="block h-full rounded-full bg-amber-300" style={{ width: `${(prog / def.need) * 100}%` }} />
                </span>
                <span className="tabular-nums text-white/70">
                  {mine ? "✅" : `${prog}/${def.need}`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-0.5 text-white/55">
                {claims.length === 0 ? (
                  <span>먼저 이루면 +{TUNING.goalFirst}</span>
                ) : (
                  <>
                    {claims.map((c) => (
                      <span key={c.seat} style={{ color: SEAT_COLORS[c.seat] }} title={`${nameOf(c.seat)} +${c.points}`}>
                        {SEAT_SHAPES[c.seat]}
                      </span>
                    ))}
                    {!mine && <span>· 이제 +{TUNING.goalLater}</span>}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* dice + build controls */}
      <div className={PANEL}>
        <div className={H}>
          <span>🎲 이번 라운드 주사위 — 2개를 골라요</span>
          <span className="font-normal text-white/55">
            🔧 특례 {permitsLeft}/{TUNING.permits}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {state.dice.map((f, i) => {
            const used = myPending ? usedDice.has(i) : !!me.submitted?.some((p) => p.die === i);
            const sel = selDie === i;
            const usedAs = (myPending ? picks : (me.submitted ?? [])).find((p) => p.die === i)?.as;
            return (
              <button
                key={i}
                onClick={() => selectDie(i)}
                disabled={!myPending || used || picks.length >= PICKS}
                className={`relative flex aspect-square max-h-24 flex-col items-center justify-center rounded-2xl border-2 shadow-md transition ${sel ? "scale-105 border-amber-300 bg-amber-200 text-black" : used ? "border-white/10 bg-white/5 opacity-45" : "border-white/30 bg-white text-black hover:-translate-y-0.5"}`}
                aria-label={`주사위 ${i + 1}: ${faceName(f)}${used ? " (사용함)" : ""}`}
              >
                <span key={`${state.round}-${i}`} className="animate-[dc-roll_0.5s_ease-out] text-3xl leading-none sm:text-4xl">
                  {faceEmoji(f)}
                </span>
                <span className="mt-0.5 text-[11px] font-black">{faceName(f)}</span>
                {used && usedAs && usedAs !== f && <span className="absolute right-1 top-1 text-xs">→{BUILDINGS[usedAs].emoji}</span>}
                {used && <span className="absolute left-1 top-1 text-xs">✔</span>}
              </button>
            );
          })}
        </div>
        <style>{`@keyframes dc-roll{0%{transform:rotate(-200deg) scale(.4);opacity:0}70%{transform:rotate(15deg) scale(1.15);opacity:1}100%{transform:rotate(0) scale(1)}}@keyframes dc-glow{0%,100%{box-shadow:0 0 0 2px rgba(252,211,77,.55)}50%{box-shadow:0 0 0 3px rgba(252,211,77,1),0 0 14px rgba(252,211,77,.6)}}`}</style>

        {myPending && selDie !== null && (
          <div className="mt-2 rounded-xl bg-black/30 p-2">
            {state.dice[selDie] === "wild" ? (
              <div className="mb-1 text-[11px] font-bold text-amber-100">⭐ 자유 — 지을 건물을 골라요</div>
            ) : (
              <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[11px]">
                <span className="font-bold text-amber-100">
                  {faceEmoji(state.dice[selDie])} {faceName(state.dice[selDie])}을(를) 지을 거예요
                </span>
                <span className="text-white/55">{me.permits - permitsNeeded(state.dice, picks) > 0 && !picks.some((p) => state.dice[p.die] !== "wild" && state.dice[p.die] !== p.as) ? "🔧 특례로 다른 건물로 바꿀 수 있어요" : "🔧 특례 사용 불가(라운드당 1장)"}</span>
              </div>
            )}
            <div className="grid grid-cols-5 gap-1">
              {BUILDING_IDS.map((b) => {
                const face = state.dice[selDie];
                const isFace = face === "wild" || face === b;
                const permitOk = me.permits - permitsNeeded(state.dice, picks) > 0 && !picks.some((p) => state.dice[p.die] !== "wild" && state.dice[p.die] !== p.as);
                const can = isFace || permitOk;
                return (
                  <button
                    key={b}
                    onClick={() => can && chooseType(b)}
                    disabled={!can}
                    className={`flex flex-col items-center rounded-lg border px-0.5 py-1 text-[10px] ${selType === b ? "border-amber-300 bg-amber-300/25" : "border-white/10 bg-white/5 hover:border-white/30"} disabled:opacity-30`}
                  >
                    <span className="text-lg leading-none">{BUILDINGS[b].emoji}</span>
                    <span className="font-bold">{BUILDINGS[b].name}</span>
                    {!isFace && <span className="text-[9px] text-amber-200">🔧</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <p className={`mt-2 rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${myPending ? "bg-amber-300/15 text-amber-50" : "bg-emerald-400/15 text-emerald-50"}`}>{guide}</p>
        {myPending && (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <button onClick={undo} disabled={!picks.length} className="rounded-xl border border-white/15 py-2 text-xs font-bold text-white/80 hover:border-white/40 disabled:opacity-35">
              ↩️ 되돌리기
            </button>
            <button onClick={hint} disabled={picks.length > 0 && !hinted} className="rounded-xl border border-sky-300/40 bg-sky-400/15 py-2 text-xs font-bold text-sky-50 hover:bg-sky-400/25 disabled:opacity-35" title="지금 주사위로 점수가 가장 좋아 보이는 수를 지도에 올려줘요">
              💡 추천
            </button>
            <button onClick={confirm} disabled={picks.length !== PICKS} className="rounded-xl bg-amber-300 py-2 text-xs font-black text-black hover:bg-amber-200 disabled:bg-white/15 disabled:text-white/45">
              🏗️ 건설 확정
            </button>
          </div>
        )}
      </div>

      {/* my map */}
      <div className={PANEL}>
        <div className={H}>
          <span>🗺️ 내 도시</span>
          <span className="flex items-center gap-1.5 font-normal">
            <span className="text-white/60">건물 {previewScore.total}</span>
            <span className="text-white/60">+ 목표 {me.goalPoints}</span>
            <span className="text-white/60">+ 🔧 {Math.max(0, permitsLeft) * TUNING.permitBonus}</span>
            <span className="rounded-md bg-amber-300 px-1.5 font-black text-black">= {previewScore.total + me.goalPoints + Math.max(0, permitsLeft) * TUNING.permitBonus}점</span>
          </span>
        </div>
        <CityGrid
          grid={previewGrid}
          scores={previewScore.cells}
          buildable={buildable}
          gains={gains}
          fresh={new Set((myPending ? picks : (me.submitted ?? [])).map((p) => p.cell))}
          last={new Set(me.lastCells)}
          onTap={tapCell}
        />
        {gainThisRound !== 0 && picks.length > 0 && (
          <p className="mt-1 text-center text-[11px] font-bold text-amber-200">
            이번 라운드 건물 점수 {gainThisRound > 0 ? "+" : ""}
            {gainThisRound}
          </p>
        )}
        <p className="mt-1.5 min-h-8 rounded-lg bg-black/30 px-2 py-1 text-[11px] text-white/75">{info ?? "👆 지도 칸을 누르면 그 칸이 왜 그 점수인지 알려줘요."}</p>
        <div className="mt-1.5 flex flex-wrap gap-1 text-[10px] text-white/70">
          {BUILDING_IDS.map((b) => (
            <span key={b} className="rounded-full bg-white/10 px-1.5 py-0.5">
              {BUILDINGS[b].emoji} {previewScore.byType[b]}
            </span>
          ))}
          <span className="rounded-full bg-white/10 px-1.5 py-0.5">🌳 최대 덩어리 {previewScore.biggestPark}칸</span>
        </div>
      </div>

      {/* score sheet */}
      <details className={PANEL} open>
        <summary className="cursor-pointer text-xs font-bold text-amber-100/85">📋 건물 점수표 (누르면 접혀요)</summary>
        <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {(["house", "park", "shop", "factory", "plaza", "hall"] as const).map((b) => (
            <div key={b} className="flex items-start gap-1.5 rounded-lg bg-black/25 px-2 py-1 text-[11px]">
              <span className="text-lg leading-none">{BUILDINGS[b].emoji}</span>
              <span>
                <b>{BUILDINGS[b].name}</b> <span className="text-white/70">{BUILDINGS[b].short}</span>
              </span>
            </div>
          ))}
        </div>
        <p className="mt-1 text-[10px] text-white/50">&quot;옆&quot; = 상하좌우 4칸 · ⭐ 자유 = 아무 건물 · 🔧 특례(2장) = 주사위 하나를 원하는 건물로, 안 쓰면 1장당 +1점</p>
      </details>

      {/* other players */}
      {state.playerCount > 1 && (
        <div className={PANEL}>
          <div className={H}>
            <span>👥 다른 시장들의 도시</span>
            <span className="font-normal text-white/50">지난 라운드까지</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {state.players.map((p, seat) => {
              if (seat === viewerSeat) return null;
              const f = finalScore(state, seat);
              return (
                <div key={seat} className="rounded-xl border border-white/10 bg-black/25 p-1.5">
                  <div className="mb-1 flex items-center justify-between gap-1 text-[11px]">
                    <span className="flex min-w-0 items-center gap-1 font-bold">
                      <span style={{ color: SEAT_COLORS[seat] }} aria-hidden>
                        {SEAT_SHAPES[seat]}
                      </span>
                      <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
                      {!connectedSeats.has(seat) && <span className="text-[10px] text-white/55">📡</span>}
                    </span>
                    <span className="shrink-0">{pending.includes(seat) ? "🤔" : "✔"}</span>
                  </div>
                  <MiniGrid grid={p.grid} last={new Set(p.lastCells)} />
                  <div className="mt-1 text-center text-[11px] font-black tabular-nums">{f.total}점</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/70">
          {recentLog.map(({ e, text }) => (
            <li key={e.seq}>{text}</li>
          ))}
        </ul>
      </div>
      <p className="text-center text-[10px] text-white/40">지금 점수: 건물 {nowScore.total} + 목표 {fs.goals} + 🔧 {fs.permits} = {fs.total}점</p>
    </div>
  );
}

function CityGrid({
  grid,
  scores,
  buildable,
  gains,
  fresh,
  last,
  onTap,
}: {
  grid: Grid;
  scores: number[];
  buildable: Set<number>;
  gains: Map<number, number>;
  fresh: Set<number>;
  last: Set<number>;
  onTap: (c: number) => void;
}) {
  return (
    <div className="mx-auto grid w-full max-w-[340px] gap-1" style={{ gridTemplateColumns: `repeat(${SIZE}, minmax(0, 1fr))` }}>
      {Array.from({ length: CELLS }, (_, c) => {
        const k = grid[c];
        const can = buildable.has(c);
        const g = gains.get(c);
        const edge = c < SIZE || c >= CELLS - SIZE || c % SIZE === 0 || c % SIZE === SIZE - 1;
        return (
          <button
            key={c}
            onClick={() => onTap(c)}
            className={`relative flex aspect-square items-center justify-center rounded-lg border text-2xl transition sm:text-3xl ${
              k ? "border-white/15" : can ? "border-amber-300 bg-amber-300/15" : edge ? "border-dashed border-white/15 bg-white/[0.03]" : "border-white/10 bg-white/[0.06]"
            } ${fresh.has(c) ? "ring-2 ring-amber-300" : last.has(c) ? "ring-1 ring-white/40" : ""}`}
            style={k ? { background: `${BUILDINGS[k].color}33` } : can ? { animation: "dc-glow 1.4s ease-in-out infinite" } : undefined}
            aria-label={k ? `${BUILDINGS[k].name} ${scores[c]}점` : can ? `빈칸 — 지으면 ${g ?? 0}점` : "빈칸"}
          >
            {k ? <span className="leading-none">{BUILDINGS[k].emoji}</span> : can && g !== undefined ? <span className={`text-sm font-black ${g > 0 ? "text-amber-200" : g < 0 ? "text-rose-300" : "text-white/60"}`}>{g > 0 ? `+${g}` : g}</span> : null}
            {k && k !== "hall" && (
              <span className={`absolute bottom-0.5 right-0.5 rounded px-1 text-[10px] font-black leading-tight ${scores[c] > 0 ? "bg-black/70 text-white" : scores[c] < 0 ? "bg-rose-600 text-white" : "bg-black/50 text-white/60"}`}>{scores[c]}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function MiniGrid({ grid, last }: { grid: Grid; last?: Set<number> }) {
  return (
    <div className="grid gap-px" style={{ gridTemplateColumns: `repeat(${SIZE}, minmax(0, 1fr))` }}>
      {Array.from({ length: CELLS }, (_, c) => {
        const k = grid[c];
        return (
          <span key={c} className={`flex aspect-square items-center justify-center rounded-sm text-[11px] leading-none sm:text-xs ${last?.has(c) ? "ring-1 ring-amber-300" : ""}`} style={{ background: k ? `${BUILDINGS[k].color}40` : "rgba(255,255,255,0.05)" }}>
            {k ? BUILDINGS[k].emoji : ""}
          </span>
        );
      })}
    </div>
  );
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: CityState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>🏆 도시 완성 — 최종 결과</div>
      <div className="flex flex-col gap-2">
        {ranks.map((r) => {
          const f = finalScore(state, r.seat);
          const p = state.players[r.seat];
          return (
            <div key={r.seat} className={`flex gap-2 rounded-xl px-2 py-2 ${r.seat === viewerSeat ? "bg-amber-300/15" : "bg-black/25"}`}>
              <div className="w-24 shrink-0 sm:w-28">
                <MiniGrid grid={p.grid} />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-center justify-between text-sm font-bold">
                  <span className="truncate">
                    {state.playerCount > 1 ? (r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`) : "🏙️"} {nameOf(r.seat)}
                  </span>
                  <span className="tabular-nums">{f.total}점</span>
                </div>
                <div className="flex flex-wrap gap-1 text-[10px] text-white/75">
                  {BUILDING_IDS.map((b) => (
                    <span key={b} className="rounded-full bg-white/10 px-1.5">
                      {BUILDINGS[b].emoji} {f.city.byType[b]}
                    </span>
                  ))}
                  <span className="rounded-full bg-amber-300/20 px-1.5">🎯 목표 {f.goals}</span>
                  <span className="rounded-full bg-white/10 px-1.5">🔧 {f.permits}</span>
                </div>
                <div className="text-[10px] text-white/50">
                  {state.goals
                    .map((g) => {
                      const c = (state.claims[g] ?? []).find((x) => x.seat === r.seat);
                      return c ? `${GOALS[g].emoji}+${c.points}` : null;
                    })
                    .filter(Boolean)
                    .join(" ") || "공공 목표 없음"}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {state.playerCount === 1 && <p className="mt-2 text-center text-xs text-white/60">혼자 플레이 — 봇 평균은 약 75점이에요. 80점을 넘으면 훌륭한 시장!</p>}
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

