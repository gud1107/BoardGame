"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useLowDetail, useBoardView } from "@/games/shared/three/viewPref";
import CityMap, { buildingType, cellLabel, HELI_STYLES, TOKEN_CLASS, TokenChip, unitName } from "./CityMap";
import {
  currentActor,
  currentPoliceBelief,
  heliController,
  HELI_COUNT,
  latestSearchByCell,
  legalPlacements,
  legalThiefCells,
  pointCells,
  pointNeighbors,
  MIDPOINT_ROUND,
  tokenColor,
  TOTAL_ROUNDS,
  type Cell,
  type CityChaseState,
  type EngineAction,
  type Point,
  type SeatIndex,
} from "./engine";
import { playCityEventSound } from "./cityChaseAudio";

// three.js only loads when the 3D city is actually shown (🖼️ 2D otherwise / without WebGL).
const CityMap3D = dynamic(() => import("./three/CityMap3D"), {
  ssr: false,
  loading: () => <div className="flex aspect-square w-full items-center justify-center text-xs text-white/55">3D 도시 준비 중…</div>,
});

export interface CityChaseBoardProps {
  state: CityChaseState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: ReadonlySet<SeatIndex>;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
}

export default function CityChaseBoard({ state, viewerSeat, names, connectedSeats, onAction, onGameEnd }: CityChaseBoardProps) {
  const isThief = viewerSeat === state.thiefSeat;
  const actor = currentActor(state);
  const isMyTurn = actor === viewerSeat;
  const over = state.phase === "gameOver";
  const [showHeat, setShowHeat] = useState(false);
  const { view: boardView, setView: setBoardView, canToggle } = useBoardView("city-chase-view");
  const lowDetail = useLowDetail();
  // Thief tapped a building they can't enter: a robbed one sounds its alarm, anything else just explains why.
  const [blocked, setBlocked] = useState<{ cell: Cell; key: number; text: string } | null>(null);
  useEffect(() => {
    if (!blocked) return;
    const t = window.setTimeout(() => setBlocked((b) => (b?.key === blocked.key ? null : b)), 1800);
    return () => window.clearTimeout(t);
  }, [blocked]);

  // The round's last search hands the turn to the thief at once — hold the police's 🙈 cover
  // until the 3D search show (2.6s) has played, or it blurs the result away.
  const [searchHold, setSearchHold] = useState<number | null>(null);
  const [seenSeq, setSeenSeq] = useState(state.seq);
  if (seenSeq !== state.seq) {
    setSeenSeq(state.seq);
    setSearchHold(state.lastEvent?.kind === "search" ? state.seq : null);
  }
  useEffect(() => {
    if (searchHold === null) return;
    const t = window.setTimeout(() => setSearchHold(null), 2600);
    return () => window.clearTimeout(t);
  }, [searchHold]);

  // SFX once per applied action.
  const soundSeqRef = useRef(state.seq);
  useEffect(() => {
    if (state.seq === soundSeqRef.current) return;
    soundSeqRef.current = state.seq;
    if (state.lastEvent) playCityEventSound(state.lastEvent);
  }, [state.seq, state.lastEvent]);

  const latestSearch = useMemo(() => latestSearchByCell(state), [state]);

  // The police team's deduction heat — only ever built from public info.
  const heat = useMemo(() => {
    if (!showHeat || isThief || over || state.path.length === 0) return null;
    return currentPoliceBelief(state, 2000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHeat, isThief, over, state.seq]);

  const thiefTargets = useMemo(
    () => (isThief && isMyTurn && state.phase === "thief" ? new Set(legalThiefCells(state)) : undefined),
    [isThief, isMyTurn, state],
  );
  const heliControls =
    !isThief && isMyTurn && state.phase === "police"
      ? {
          heli: state.heliTurn,
          moveTargets: pointNeighbors(state.helis[state.heliTurn]),
          searchTargets: pointCells(state.helis[state.heliTurn]),
        }
      : !isThief && isMyTurn && state.phase === "deploy"
        ? { heli: state.heliTurn, moveTargets: legalPlacements(state), searchTargets: [] as Cell[], placing: true }
        : null;

  function handleCell(cell: Cell) {
    if (thiefTargets?.has(cell)) onAction({ type: "THIEF_MOVE", seat: viewerSeat, cell });
    else if (thiefTargets) {
      const robbed = state.path.includes(cell);
      setBlocked({
        cell,
        key: Date.now(),
        text: robbed ? `🚨 ${cellLabel(cell)}은(는) 이미 턴 건물 — 다시 들어가면 경찰한테 들켜요!` : "🏃 바로 옆(상·하·좌·우) 건물로만 갈 수 있어요",
      });
    }
    else if (heliControls?.searchTargets.includes(cell)) onAction({ type: "HELI_SEARCH", seat: viewerSeat, heli: heliControls.heli, cell });
  }
  function handlePoint(p: Point) {
    if (!heliControls?.moveTargets.includes(p)) return;
    if (state.phase === "deploy") onAction({ type: "HELI_PLACE", seat: viewerSeat, heli: heliControls.heli, at: p });
    else onAction({ type: "HELI_MOVE", seat: viewerSeat, heli: heliControls.heli, to: p });
  }

  const thiefName = names[state.thiefSeat] ?? "도둑";
  const status = (() => {
    if (over) {
      if (state.endReason === "trapped") return { tone: "police", text: `🚧 도둑이 막다른 곳에 갇혔습니다! 경찰 팀 승리 (${state.round}라운드)` };
      if (state.winner === "police") {
        // name the catch spot up here, above the board — on the 3D view the spot itself is busy with the route pad and unit tags
        const at = state.path[state.path.length - 1];
        const where = at === undefined ? "" : `${cellLabel(at)} ${buildingType(at).icon} ${buildingType(at).name}에서 `;
        return { tone: "police", text: `🚨 ${where}검거 성공! 경찰 팀 승리 (${state.round}라운드)` };
      }
      return { tone: "thief", text: `🏁 ${thiefName}이(가) 11라운드를 버텨내고 도주 성공!` };
    }
    if (state.phase === "thief") {
      if (isThief) return { tone: "thief", text: state.round === 1 ? "털고 숨을 건물을 고르세요 (아무 건물이나)" : "아직 안 턴 상·하·좌·우 건물을 탭하면 도둑이 달려가요 (🚧 턴 곳은 불가)" };
      return { tone: "wait", text: "🙈 도둑이 어둠 속을 이동 중… 경찰은 눈을 감으세요" };
    }
    const heliName = unitName(state.heliTurn);
    const pilot = names[heliController(state, state.heliTurn)] ?? "경찰";
    if (state.phase === "deploy") {
      if (!isThief && isMyTurn) return { tone: "police", text: `${heliName} 배치 — 세울 교차로(＋)를 고르세요. 1라운드는 배치로 끝나요` };
      if (isThief) return { tone: "wait", text: `🚓 경찰이 ${heliName}을(를) 배치하는 중… (${pilot})` };
      return { tone: "wait", text: `${heliName} ${pilot} 배치 중…` };
    }
    if (!isThief && isMyTurn) return { tone: "police", text: `${heliName} 차례 — 교차로로 이동(↗)하거나 맞닿은 건물을 수색(🔍)하세요` };
    return { tone: "wait", text: `${heliName} — ${pilot} 생각 중…` };
  })();

  const toneClass =
    status.tone === "police"
      ? "border-sky-400/40 bg-sky-500/15 text-sky-100 light:bg-sky-50 light:text-sky-900 light:border-sky-300"
      : status.tone === "thief"
        ? "border-rose-400/40 bg-rose-500/15 text-rose-100 light:bg-rose-50 light:text-rose-900 light:border-rose-300"
        : "border-white/10 bg-white/5 text-white/70 light:bg-slate-50 light:text-slate-600 light:border-slate-200";

  return (
    <div className="flex flex-col gap-3">
      <MyTurnOverlay isMyTurn={isMyTurn && !over} />

      {/* Role + round track */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`rounded-full px-3 py-1 text-xs font-bold ${
            isThief ? "bg-rose-600 text-white" : "bg-sky-600 text-white"
          }`}
        >
          {isThief ? "🦹 나는 도둑" : "🚓 나는 경찰"}
        </span>
        <div className="flex items-center gap-1" aria-label="라운드 트랙">
          {Array.from({ length: TOTAL_ROUNDS }, (_, i) => {
            const r = i + 1;
            const done = r < state.round || (over && r <= state.round);
            const current = r === state.round && !over;
            return (
              <span
                key={r}
                title={`${r}라운드`}
                className={`flex h-5 w-5 items-center justify-center rounded-full border text-[9px] font-bold sm:h-6 sm:w-6 sm:text-[10px] ${TOKEN_CLASS[tokenColor(r)]} ${
                  done ? "opacity-35" : ""
                } ${current ? "scale-125 ring-2 ring-white shadow-[0_0_10px_rgba(255,255,255,0.6)]" : ""}`}
              >
                {r}
              </span>
            );
          })}
        </div>
      </div>

      <div className={`rounded-xl border px-3 py-2 text-center text-sm font-semibold ${toneClass}`}>{status.text}</div>

      {over && (
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-xl border border-red-500/60 bg-neutral-950/95 px-3 py-1.5 text-center shadow-[0_0_15px_rgba(239,68,68,0.35)] light:bg-white">
          <span className="shrink-0 text-xs font-bold text-red-400 light:text-red-600">🗺️ 도둑의 실제 경로:</span>
          <span className="font-mono text-xs font-black tracking-wider text-white light:text-slate-900">
            {state.path.map((c, i) => (
              <span key={i}>
                {i > 0 && " → "}
                {i + 1 === MIDPOINT_ROUND ? (
                  <span className="font-extrabold text-purple-400 underline light:text-purple-700">{cellLabel(c)}💜</span>
                ) : (
                  cellLabel(c)
                )}
              </span>
            ))}
          </span>
        </div>
      )}

      <div className="flex flex-col gap-3 md:flex-row md:items-start">
        <div className="relative md:flex-1">
          {canToggle && (
            <button
              onClick={() => setBoardView(boardView === "3d" ? "2d" : "3d")}
              className="absolute right-2 top-2 z-[60] rounded-full border border-white/20 bg-black/60 px-2.5 py-1 text-[11px] text-white/80 hover:border-white/40"
            >
              {boardView === "3d" ? "🖼️ 2D로" : "🧊 3D로"}
            </button>
          )}
          {boardView === "3d" ? (
            <CityMap3D
              state={state}
              showSecret={isThief || over}
              revealRoute={over}
              thiefTargets={thiefTargets}
              heliControls={heliControls}
              onCellClick={handleCell}
              onPointClick={handlePoint}
              heat={heat}
              latestSearch={latestSearch}
              key={lowDetail ? "low" : "high"}
              lowDetail={lowDetail}
              names={names}
              alarm={blocked && state.path.includes(blocked.cell) ? blocked : null}
            />
          ) : (
          <CityMap
            state={state}
            showSecret={isThief || over}
            revealRoute={over}
            thiefTargets={thiefTargets}
            heliControls={heliControls}
            onCellClick={handleCell}
            onPointClick={handlePoint}
            heat={heat}
            latestSearch={latestSearch}
          />
          )}
          {blocked && (
            <div className="pointer-events-none absolute inset-x-0 top-11 z-[55] flex justify-center px-3">
              <span className="rounded-xl border border-red-400/60 bg-red-950/90 px-3 py-1.5 text-center text-xs font-bold text-red-100 shadow-lg light:bg-red-50 light:text-red-800">{blocked.text}</span>
            </div>
          )}
          {!isThief && !over && state.phase === "thief" && searchHold === null && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-3xl bg-black/55 backdrop-blur-[2px]">
              <div className="text-center">
                <div className="text-4xl">🙈</div>
                <p className="mt-1 text-sm font-semibold text-white">{state.round === 1 ? "도둑이 털 건물을 고르는 중…" : "도둑이 다음 건물로 숨어드는 중…"}</p>
              </div>
            </div>
          )}
        </div>

        {/* Side panel */}
        <div className="flex flex-col gap-2 md:w-60">
          <div className="grid grid-cols-3 gap-1.5 md:grid-cols-1">
            {Array.from({ length: HELI_COUNT }, (_, h) => {
              const seat = heliController(state, h);
              const active = state.phase === "police" && state.heliTurn === h && !over;
              return (
                <div
                  key={h}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] ${
                    active ? "border-white/40 bg-white/10 light:bg-slate-100" : "border-white/10 light:border-slate-200"
                  }`}
                >
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${HELI_STYLES[h].bg} text-[11px]`} title={HELI_STYLES[h].name}>{HELI_STYLES[h].icon}</span>
                  <span className="truncate text-white/80 light:text-slate-700">
                    <span className="hidden font-semibold sm:inline">{HELI_STYLES[h].name} · </span>
                    {seat === viewerSeat ? "나" : names[seat]}
                    {!connectedSeats.has(seat) && " ⚠️"}
                  </span>
                </div>
              );
            })}
          </div>

          {!isThief && !over && (
            <button
              type="button"
              onClick={() => setShowHeat((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                showHeat
                  ? "border-rose-400/60 bg-rose-500/20 text-rose-100 light:text-rose-800 light:bg-rose-50"
                  : "border-white/15 text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600"
              }`}
            >
              🗺️ 수사 지도 {showHeat ? "끄기" : "켜기"}
            </button>
          )}

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2 light:border-slate-200 light:bg-white">
            <p className="mb-1 text-[11px] font-semibold text-white/50 light:text-slate-500">🔍 수색 기록</p>
            {state.searches.length === 0 ? (
              <p className="text-[11px] text-white/50 light:text-slate-400">아직 수색한 건물이 없어요.</p>
            ) : (
              <ul className="flex max-h-40 flex-col-reverse gap-0.5 overflow-y-auto md:max-h-72">
                {state.searches.map((s, i) => (
                  <li key={i} className="flex items-center gap-1.5 text-[11px] text-white/75 light:text-slate-700">
                    <span className="w-6 shrink-0 text-white/55 light:text-slate-400">R{s.round}</span>
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${HELI_STYLES[s.heli].bg}`} />
                    <span className="font-semibold">{cellLabel(s.cell)}</span>
                    {s.result === "caught" ? (
                      <span className="font-bold text-red-400">🔗 검거!</span>
                    ) : s.result === "trail" ? (
                      <span className="flex items-center gap-0.5 text-amber-300 light:text-amber-600">
                        흔적
                        {s.tokens.map((t, k) => (
                          <TokenChip key={k} color={t} />
                        ))}
                      </span>
                    ) : (
                      <span className="text-white/55 light:text-slate-400">빈 건물</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {isThief && !over && (
            <p className="rounded-lg bg-rose-500/10 px-2 py-1.5 text-[11px] text-rose-100/80 light:bg-rose-50 light:text-rose-800">
              💡 땅이 경찰 색(파랑·노랑·분홍)으로 칠해진 건물은 그 경찰이 지금 바로 수색할 수 있는 곳이에요. 🚧 폴리스 라인 건물은 이미 턴 곳 — 다시 못 가니 막다른 길을 조심하세요!
            </p>
          )}
        </div>
      </div>

      {over && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-center light:border-slate-200 light:bg-white">
          <button onClick={onGameEnd} className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500">
            결과 확인
          </button>
        </div>
      )}
    </div>
  );
}
