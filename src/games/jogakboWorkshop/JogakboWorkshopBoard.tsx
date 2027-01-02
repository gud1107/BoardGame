"use client";

import MyTurnOverlay, { SIMULTANEOUS_LABEL } from "@/components/common/MyTurnOverlay";
import { useEffect, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  canHold,
  COLORS,
  COMMISSIONS,
  commissionProgress,
  completeRows,
  computeRankings,
  FLOOR_PENALTY,
  legalCols,
  lineCap,
  pendingSeats,
  planStep,
  ROUND_CAP,
  sewPoints,
  SIZE,
  stepMs,
  takeCount,
  type Color,
  type EngineAction,
  type JogakboState,
  type LogEntry,
  type PlayerState,
  type SeatIndex,
} from "./engine";
import { getJogakboWorkshopSound, jogakboIntensity, jogakboSoundCues } from "./jogakboWorkshopSound";

export interface JogakboWorkshopBoardProps {
  state: JogakboState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#2a1a1f]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-rose-100/85";
const SEAT_SHAPES = ["●", "▲", "■", "◆"];
const SEAT_COLORS = ["#f472b6", "#38bdf8", "#facc15", "#4ade80"];
const COACH_KEY = "jogakbo-workshop-coach-v1";

type Pick = { source: number; color: Color } | null;

/** Ms left in this turn by this client's own clock (negative once overdue). */
function useTurnClock(turnNo: number, total: number): number {
  const [left, setLeft] = useState({ turnNo, ms: total });
  useEffect(() => {
    const at = Date.now();
    let lastSec = Math.ceil(total / 1000);
    const tick = () => {
      const ms = total - (Date.now() - at);
      const sec = Math.ceil(ms / 1000);
      if (sec !== lastSec || ms <= 0) {
        lastSec = sec;
        setLeft({ turnNo, ms });
      }
    };
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [turnNo, total]);
  return left.turnNo === turnNo ? left.ms : total;
}

const colorWord = (c?: Color) => (c === undefined ? "" : `${COLORS[c].shape}${COLORS[c].name}`);
const sourceWord = (source?: number) => (source === -1 ? "자투리 상자" : `바구니 ${(source ?? 0) + 1}`);

function logText(e: LogEntry, nameOf: (s: SeatIndex) => string): string | null {
  const who = e.seat >= 0 ? nameOf(e.seat) : "";
  switch (e.kind) {
    case "round":
      return `🧺 ${e.round}라운드 — 바구니를 새로 채웠어요`;
    case "take":
      return `✋ ${who} ${sourceWord(e.source)}에서 ${colorWord(e.color)} ${e.n}장 → ${e.line === -1 ? "바닥" : `${(e.line ?? 0) + 1}번 줄`}`;
    case "thread":
      return `🧵 ${who} 실타래 (−1, 다음 라운드 첫 차례)`;
    case "sew":
      return `✂️ ${who} ${colorWord(e.color)} 꿰맴 +${e.points}`;
    case "bonus":
      return `🎉 ${who} ${e.what === "row" ? "가로줄 완성" : e.what === "col" ? "세로줄 완성" : `${colorWord(e.color)} 다섯 장`} +${e.points}`;
    case "floor":
      return `🍂 ${who} 바닥 ${e.n}장 ${e.points}`;
    case "stuck":
      return `🪡 ${who} ${(e.line ?? 0) + 1}번 줄은 들어갈 칸이 없어 풀었어요`;
    case "commission":
      return `📜 ${who} 의뢰 ${e.what ? COMMISSIONS[e.what as keyof typeof COMMISSIONS]?.name : ""} +${e.points}`;
    case "timeout":
      return `${who} ⏰ 시간 초과 — 추천대로 자동 진행했어요`;
    case "end":
      return "🏁 조각보 완성! 게임 종료";
    default:
      return null;
  }
}

export default function JogakboWorkshopBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: JogakboWorkshopBoardProps) {
  const sound = getJogakboWorkshopSound;
  useSoundCues(state, sound, (p, n) => jogakboSoundCues(p, n, viewerSeat));
  useSuiteBgm(sound, state.phase !== "gameOver", jogakboIntensity(state));

  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(state);
  const myTurn = pending.includes(viewerSeat);
  const step = state.step;
  const me = state.players[viewerSeat];
  const sewing = myTurn ? state.sewing : null;

  // ── local selection (reset every step) ──
  const [pick, setPick] = useState<Pick>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [sewCol, setSewCol] = useState<number | null>(null);
  const [hinted, setHinted] = useState(false);
  const [localStep, setLocalStep] = useState(step);
  if (localStep !== step) {
    setLocalStep(step);
    setPick(null);
    setTarget(null);
    setSewCol(null);
    setHinted(false);
  }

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
      /* ignore */
    }
  };

  // ── clock: own seat times itself out; the host covers a silent seat after a grace ──
  const total = stepMs(state);
  const remaining = useTurnClock(state.turnNo, total);
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || seconds > 5 || seconds <= 0 || tickRef.current === seconds) return;
    tickRef.current = seconds;
    sound().play("tick");
  }, [myTurn, seconds, sound]);
  const timedOutRef = useRef("");
  useEffect(() => {
    if (state.phase === "gameOver" || remaining > 0) return;
    if (!myTurn && !(isHost && remaining <= -6000)) return;
    const key = `|${state.turnNo}|`;
    if (timedOutRef.current.includes(key)) return;
    timedOutRef.current += key;
    onAction({ type: "timeout", seat: state.turn, step });
  }, [remaining, myTurn, isHost, state.phase, state.turnNo, state.turn, step, onAction]);

  const pickCount = pick ? takeCount(state, pick.source, pick.color) : 0;
  const lineOk = (line: number) => !!pick && myTurn && !sewing && (line === -1 || canHold(me, line, pick.color));
  const sewCols = sewing ? legalCols(me.quilt, sewing.line, sewing.color) : [];

  function choosePieces(source: number, color: Color) {
    if (!myTurn || sewing) return;
    sound().play("select");
    setPick({ source, color });
    setTarget(null);
    setHinted(false);
  }
  function chooseLine(line: number) {
    if (!lineOk(line) || !pick) return;
    if (target === line) {
      onAction({ type: "take", seat: viewerSeat, step, source: pick.source, color: pick.color, line });
      return;
    }
    sound().play("select");
    setTarget(line);
    setHinted(false);
  }
  function chooseCell(col: number) {
    if (!sewing || !sewCols.includes(col)) return;
    if (sewCol === col) {
      onAction({ type: "sew", seat: viewerSeat, step, col });
      return;
    }
    sound().play("select");
    setSewCol(col);
    setHinted(false);
  }
  function confirm() {
    if (sewing && sewCol !== null) onAction({ type: "sew", seat: viewerSeat, step, col: sewCol });
    else if (pick && target !== null && lineOk(target)) onAction({ type: "take", seat: viewerSeat, step, source: pick.source, color: pick.color, line: target });
  }
  function hint() {
    if (!myTurn) return;
    sound().play("hint");
    const plan = planStep(state, viewerSeat);
    setHinted(true);
    if (plan.type === "sew") setSewCol(plan.col);
    else {
      setPick({ source: plan.source, color: plan.color });
      setTarget(plan.line);
    }
  }

  const recentLog = useMemo(
    () =>
      state.log
        .map((e) => ({ e, text: logText(e, nameOf) }))
        .filter((x) => x.text)
        .slice(-8)
        .reverse(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.log, names],
  );

  if (state.phase === "gameOver") {
    return (
      <div className="flex flex-col gap-2.5 rounded-3xl bg-gradient-to-b from-[#4a1f2a] via-[#24141a] to-[#120a0d] p-2 text-white sm:p-3">
        <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
      </div>
    );
  }

  // what the take/sew would do, for the guide line and the preview
  const preview = (() => {
    if (sewing && sewCol !== null) return { kind: "sew" as const, points: sewPoints(me.quilt, sewing.line, sewCol, sewing.color).points };
    if (!pick || target === null || !lineOk(target)) return null;
    if (target === -1) return { kind: "take" as const, put: 0, over: pickCount };
    const l = me.lines[target];
    const put = Math.min(pickCount, lineCap(target) - l.n);
    return { kind: "take" as const, put, over: pickCount - put, fills: l.n + put >= lineCap(target) };
  })();
  const guide = !myTurn
    ? `${nameOf(state.turn)}의 차례… 바구니에 뭐가 남을지 보세요`
    : sewing
      ? sewCol === null
        ? `✂️ ${sewing.line + 1}번 가로줄에서 ${colorWord(sewing.color)}을 꿰맬 칸을 골라요 (밝은 칸)`
        : `② ✂️ 여기 꿰매면 +${preview?.kind === "sew" ? preview.points : 0}점 — 한 번 더 누르거나 확정`
      : !pick
        ? "① 바구니나 자투리 상자에서 천을 눌러 한 색을 골라요"
        : target === null
          ? `${colorWord(pick.color)} ${pickCount}장 — ② 올릴 바느질 줄(초록)이나 바닥을 눌러요`
          : preview?.kind === "take"
            ? `③ ${target === -1 ? "바닥에" : `${target + 1}번 줄에 ${preview.put}장`}${preview.over ? ` · 바닥 ${preview.over}장` : ""}${"fills" in preview && preview.fills ? " · 줄이 차서 꿰매요!" : ""} — 한 번 더 누르거나 확정`
            : "그 줄엔 못 올려요";
  const canConfirm = myTurn && (sewing ? sewCol !== null : !!pick && target !== null && lineOk(target));
  const threadHolder = state.threadInCenter ? null : state.nextFirst;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#4a1f2a] via-[#24141a] to-[#120a0d] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn} sound={false} label={pending.length > 1 ? SIMULTANEOUS_LABEL : undefined} />
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🧵</span>
          조각보 공방
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-rose-100">{state.round}라운드</span>
          {state.lastRound && <span className="animate-pulse rounded-full bg-rose-500/70 px-2 py-0.5 text-[11px] font-black">마지막 라운드!</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>
          <SuiteSoundHud suite={sound} icon="🧵" label="Silk & Needle" preview="sew" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {coach && (
        <div className="rounded-2xl border border-rose-300/50 bg-rose-300/15 p-3 text-xs leading-relaxed">
          <div className="mb-1 flex items-center justify-between text-sm font-black text-rose-100">
            <span>👋 처음이신가요? 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
              알겠어요 ✕
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-rose-50/90">
            <li>
              바구니 하나에서 <b>한 가지 색을 전부</b> 가져와요. 남은 천은 가운데 자투리 상자로.
            </li>
            <li>
              <b>바느질 줄</b>(1~5칸)에 올려서 꽉 채우면, 그 줄의 조각보 가로줄에 <b>한 칸 꿰매고</b> 점수! 이웃 칸이 많을수록 점수가 커요.
            </li>
            <li>
              조각보 가로·세로줄마다 <b>같은 색은 한 번만</b>. 넘친 천은 <b>바닥</b>으로 떨어져 감점.
            </li>
            <li>
              누가 가로줄 하나를 다 채우면 그 라운드 끝에 종료. 막히면 <b>💡 추천</b>.
            </li>
          </ol>
        </div>
      )}

      {/* players */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {state.players.map((p, seat) => {
          const isTurn = state.turn === seat;
          return (
            <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${isTurn ? "border-rose-300 bg-rose-300/15" : seat === viewerSeat ? "border-amber-300/40 bg-amber-300/10" : "border-white/10 bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <SeatTag seat={seat} name={seat === viewerSeat ? `${nameOf(seat)} (나)` : nameOf(seat)} />
                <span className="flex shrink-0 items-center gap-0.5">
                  {seat === state.firstSeat && <span title="이번 라운드 첫 차례">🎬</span>}
                  {threadHolder === seat && <span title="실타래 — 다음 라운드 첫 차례">🧵</span>}
                  {!connectedSeats.has(seat) && <span className="text-white/55">📡</span>}
                  {isTurn && <span className="animate-pulse">👉</span>}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 tabular-nums">
                <span className="font-black text-rose-200">{p.score}점</span>
                <span className="text-white/60">
                  가로 {completeRows(p.quilt)}/{SIZE} · 🍂{p.floor.length}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* market */}
      <div className={`${PANEL} ${myTurn && !sewing ? "border-rose-300/50" : ""}`}>
        <div className={H}>
          <span>🧺 바구니 · 자투리 상자</span>
          <span className="font-normal text-white/60">주머니 {state.bag.length}장</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
          {state.baskets.map((b, i) => (
            <div key={i} className={`flex min-h-[64px] flex-wrap content-center items-center justify-center gap-1 rounded-full border p-1.5 ${b.length ? "border-amber-200/30 bg-amber-900/30" : "border-dashed border-white/10 bg-black/20"}`} aria-label={`바구니 ${i + 1}`}>
              {b.map((c, k) => (
                <PieceButton key={k} color={c} size={24} picked={pick?.source === i && pick.color === c} enabled={myTurn && !sewing} onClick={() => choosePieces(i, c)} label={`바구니 ${i + 1}의 ${COLORS[c].full} ${b.filter((x) => x === c).length}장 가져오기`} />
              ))}
            </div>
          ))}
        </div>
        <div className="mt-2 rounded-xl border border-white/10 bg-black/25 p-1.5">
          <div className="mb-1 flex items-center justify-between text-[11px] text-white/60">
            <span className="shrink-0 whitespace-nowrap">📦 자투리 상자</span>
            {state.threadInCenter ? <span className="text-right font-bold text-amber-200">🧵 실타래 — 먼저 가져가면 −1 · 다음 라운드 첫 차례</span> : <span>🧵 {threadHolder !== null ? nameOf(threadHolder) : ""}</span>}
          </div>
          <div className="flex min-h-[28px] flex-wrap gap-1">
            {state.center.length === 0 && <span className="text-[11px] text-white/40">비어 있어요</span>}
            {state.center.map((c, k) => (
              <PieceButton key={k} color={c} size={22} picked={pick?.source === -1 && pick.color === c} enabled={myTurn && !sewing} onClick={() => choosePieces(-1, c)} label={`자투리 상자의 ${COLORS[c].full} ${state.center.filter((x) => x === c).length}장 가져오기`} />
            ))}
          </div>
        </div>
      </div>

      {/* my board */}
      <div className={`${PANEL} ${myTurn ? "border-rose-300/50" : ""}`}>
        <div className={H}>
          <span className="shrink-0 whitespace-nowrap">🪡 내 바느질판 · {me.score}점</span>
          <span className="text-right font-normal text-white/60">줄이 차면 같은 번호 가로줄에 꿰매요</span>
        </div>
        <div className="flex items-start justify-center gap-2">
          {/* sewing lines */}
          <div className="flex flex-col gap-1">
            {me.lines.map((l, i) => {
              const ok = lineOk(i);
              const chosen = target === i;
              const ghost = chosen && preview?.kind === "take" ? preview.put : 0;
              return (
                <button key={i} onClick={() => chooseLine(i)} disabled={!ok} aria-pressed={chosen} aria-label={`${i + 1}번 바느질 줄 (${lineCap(i)}칸, ${l.n}장${l.color !== null ? ` ${COLORS[l.color].full}` : ""})${me.sewn[i] ? " — 이번 라운드에 꿰맴" : ""}`} className={`flex h-[24px] items-center justify-end gap-0.5 rounded-md px-0.5 transition ${chosen ? "bg-amber-300/30 ring-2 ring-amber-300" : ok ? "bg-emerald-400/15 ring-1 ring-emerald-300/70 hover:bg-emerald-400/25" : ""}`}>
                  {me.sewn[i] && <span className="mr-0.5 text-[10px]" title="이번 라운드엔 이미 꿰맨 줄">🔒</span>}
                  {Array.from({ length: lineCap(i) }, (_, k) => {
                    const slotFromRight = lineCap(i) - 1 - k;
                    const has = slotFromRight < l.n;
                    const isGhost = !has && slotFromRight < l.n + ghost;
                    return has && l.color !== null ? <Piece key={k} color={l.color} size={20} /> : isGhost && pick ? <Piece key={k} color={pick.color} size={20} ghost /> : <span key={k} className="h-5 w-5 rounded-[4px] border border-dashed border-white/20 bg-black/20" />;
                  })}
                </button>
              );
            })}
          </div>
          {/* quilt */}
          <QuiltGrid quilt={me.quilt} size={22} sewRow={sewing?.line} sewColor={sewing?.color} sewCols={sewCols} chosenCol={sewCol} onCell={chooseCell} />
        </div>
        {/* floor */}
        <button onClick={() => chooseLine(-1)} disabled={!lineOk(-1)} aria-pressed={target === -1} aria-label={`바닥에 내려놓기 (지금 ${me.floor.length}장)`} className={`mt-2 flex w-full flex-wrap items-center gap-1 rounded-lg px-1.5 py-1 text-[10px] transition ${target === -1 ? "bg-amber-300/30 ring-2 ring-amber-300" : lineOk(-1) ? "bg-orange-500/10 ring-1 ring-orange-300/50 hover:bg-orange-500/20" : "bg-black/20"}`}>
          <span className="mr-1 font-bold text-orange-200">🍂 바닥</span>
          {FLOOR_PENALTY.map((pen, k) => {
            const c = me.floor[k];
            const ghostOver = preview?.kind === "take" && k >= me.floor.length && k < me.floor.length + preview.over;
            return (
              <span key={k} className="flex flex-col items-center leading-none">
                {c !== undefined ? <Piece color={c} size={16} /> : ghostOver && pick ? <Piece color={pick.color} size={16} ghost /> : <span className="h-4 w-4 rounded-[3px] border border-dashed border-white/20" />}
                <span className="mt-0.5 text-[8px] text-orange-200/80">−{pen}</span>
              </span>
            );
          })}
          {me.floor.length > FLOOR_PENALTY.length && <span className="text-white/50">+{me.floor.length - FLOOR_PENALTY.length}</span>}
        </button>
      </div>

      {/* controls */}
      <div className={PANEL}>
        <p className={`rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${myTurn ? "bg-rose-300/15 text-rose-50" : "bg-white/5 text-white/70"}`}>{guide}</p>
        {myTurn && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button onClick={hint} className="rounded-xl border border-sky-300/40 bg-sky-400/15 py-2.5 text-xs font-bold text-sky-50 hover:bg-sky-400/25" title="다음에 할 일을 골라줘요">
              💡 추천{hinted ? " ✓" : ""}
            </button>
            <button onClick={confirm} disabled={!canConfirm} className="rounded-xl bg-rose-300 py-2.5 text-xs font-black text-black hover:bg-rose-200 disabled:bg-white/15 disabled:text-white/45">
              {sewing ? "✂️ 꿰매기 확정" : "✋ 가져오기 확정"}
            </button>
          </div>
        )}
      </div>

      {/* commissions */}
      <div className={PANEL}>
        <div className={H}>
          <span>📜 이번 판 의뢰서 (끝날 때 보너스)</span>
        </div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {state.commissions.map((id) => {
            const [d, n] = commissionProgress(me.quilt, id);
            return (
              <div key={id} className={`rounded-xl border px-2 py-1.5 text-[11px] ${d >= n ? "border-emerald-300/60 bg-emerald-400/10" : "border-white/10 bg-black/25"}`}>
                <div className="flex items-center justify-between gap-1 font-black">
                  <span>
                    {COMMISSIONS[id].emoji} {COMMISSIONS[id].name}
                  </span>
                  <span className="rounded-full bg-rose-300 px-1.5 text-black">+{COMMISSIONS[id].points}</span>
                </div>
                <div className="text-white/65">{COMMISSIONS[id].desc}</div>
                <div className="mt-0.5 font-bold tabular-nums text-rose-100">
                  내 진행 {d}/{n}
                  {d >= n ? " ✔" : ""}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* other players */}
      <div className={PANEL}>
        <div className={H}>👀 다른 공방</div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {state.players.map((p, seat) =>
            seat === viewerSeat ? null : <MiniBoard key={seat} p={p} name={nameOf(seat)} seat={seat} isTurn={state.turn === seat} sewingLine={state.turn === seat ? state.sewing?.line : undefined} />,
          )}
        </div>
      </div>

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/70">
          {recentLog.map(({ e, text }) => (
            <li key={e.seq}>{text}</li>
          ))}
        </ul>
        {state.round >= ROUND_CAP - 1 && <p className="mt-1 text-[10px] text-white/45">{ROUND_CAP}라운드가 끝나면 무조건 종료돼요.</p>}
      </div>
    </div>
  );
}

function SeatTag({ seat, name }: { seat: SeatIndex; name: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1 font-bold">
      <span style={{ color: SEAT_COLORS[seat] }} aria-hidden>
        {SEAT_SHAPES[seat]}
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
}

/** One fabric scrap: colour fill + its shape symbol (readable without colour). */
function Piece({ color, size, ghost }: { color: Color; size: number; ghost?: boolean }) {
  const c = COLORS[color];
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-[4px] border font-black leading-none shadow-sm ${ghost ? "opacity-45" : ""}`}
      style={{ width: size, height: size, background: c.fill, color: c.ink, borderColor: color === 4 ? "#9ca3af" : "rgba(0,0,0,0.35)", fontSize: Math.round(size * 0.5) }}
      aria-hidden
    >
      {c.shape}
    </span>
  );
}

function PieceButton({ color, size, picked, enabled, onClick, label }: { color: Color; size: number; picked: boolean; enabled: boolean; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} disabled={!enabled} aria-pressed={picked} aria-label={label} className={`rounded-[5px] transition ${picked ? "-translate-y-0.5 ring-2 ring-amber-300 ring-offset-1 ring-offset-black/50" : enabled ? "hover:-translate-y-0.5" : ""}`}>
      <Piece color={color} size={size} />
    </button>
  );
}

function QuiltGrid({ quilt, size, sewRow, sewColor, sewCols, chosenCol, onCell }: { quilt: (Color | null)[][]; size: number; sewRow?: number; sewColor?: Color; sewCols?: number[]; chosenCol?: number | null; onCell?: (col: number) => void }) {
  return (
    <div className="grid gap-0.5 rounded-lg border border-amber-200/25 bg-[#f5ecd7]/10 p-1" style={{ gridTemplateColumns: `repeat(${SIZE}, ${size}px)` }}>
      {quilt.map((row, r) =>
        row.map((v, c) => {
          const legal = sewRow === r && sewCols?.includes(c);
          const chosen = legal && chosenCol === c;
          if (v !== null) return <Piece key={`${r}-${c}`} color={v} size={size} />;
          if (legal && sewColor !== undefined && onCell)
            return (
              <button key={`${r}-${c}`} onClick={() => onCell(c)} aria-pressed={chosen} aria-label={`${r + 1}번 가로줄 ${c + 1}번 칸에 꿰매기 (+${sewPoints(quilt, r, c, sewColor).points}점)`} className={`relative flex items-center justify-center rounded-[4px] text-[9px] font-black ${chosen ? "ring-2 ring-amber-300" : "animate-pulse ring-1 ring-emerald-300"}`} style={{ width: size, height: size, background: chosen ? COLORS[sewColor].fill : "rgba(52,211,153,0.25)", color: chosen ? COLORS[sewColor].ink : "#d1fae5" }}>
                {chosen ? COLORS[sewColor].shape : `+${sewPoints(quilt, r, c, sewColor).points}`}
              </button>
            );
          return <span key={`${r}-${c}`} className={`rounded-[4px] border ${sewRow === r ? "border-white/25 bg-white/5" : "border-white/10 bg-black/25"}`} style={{ width: size, height: size }} />;
        }),
      )}
    </div>
  );
}

function MiniBoard({ p, name, seat, isTurn, sewingLine }: { p: PlayerState; name: string; seat: SeatIndex; isTurn: boolean; sewingLine?: number }) {
  return (
    <div className={`rounded-xl border p-1.5 ${isTurn ? "border-rose-300/70 bg-rose-300/10" : "border-white/10 bg-black/25"}`}>
      <div className="mb-1 flex items-center justify-between gap-1 text-[11px]">
        <SeatTag seat={seat} name={name} />
        <span className="shrink-0 font-black tabular-nums text-rose-200">{p.score}점</span>
      </div>
      <div className="flex items-start justify-center gap-1">
        <div className="flex flex-col gap-[2px]">
          {p.lines.map((l, i) => (
            <div key={i} className={`flex h-[12px] justify-end gap-[2px] ${sewingLine === i ? "rounded-sm ring-1 ring-amber-300" : ""}`}>
              {Array.from({ length: lineCap(i) }, (_, k) => {
                const has = lineCap(i) - 1 - k < l.n;
                return has && l.color !== null ? <Piece key={k} color={l.color} size={11} /> : <span key={k} className={`h-[11px] w-[11px] rounded-[2px] border ${p.sewn[i] ? "border-white/5 bg-white/5" : "border-white/15"}`} />;
              })}
            </div>
          ))}
        </div>
        <QuiltGrid quilt={p.quilt} size={11} />
      </div>
      <div className="mt-1 text-center text-[10px] text-white/55">🍂 바닥 {p.floor.length}장</div>
    </div>
  );
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: JogakboState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  return (
    <div className={`${PANEL} border-rose-300/40`}>
      <div className={H}>🏆 조각보 완성 — 최종 결과</div>
      <div className="flex flex-col gap-2">
        {ranks.map((r) => {
          const t = state.statTally[r.seat] ?? {};
          return (
            <div key={r.seat} className={`flex items-center gap-2 rounded-xl px-2 py-2 text-sm font-bold ${r.seat === viewerSeat ? "bg-rose-300/15" : "bg-black/25"}`}>
              <QuiltGrid quilt={state.players[r.seat].quilt} size={12} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1">
                    {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatTag seat={r.seat} name={nameOf(r.seat)} />
                  </span>
                  <span className="shrink-0 tabular-nums">{r.score}점</span>
                </div>
                <div className="text-[11px] font-semibold text-white/60">
                  ✂️ {t.sews ?? 0}칸 · 가로 {r.rows} · 세로 {t.colsDone ?? 0} · 다섯 색 {t.colorsDone ?? 0} · 📜 의뢰 {t.commissions ?? 0} · 🍂 −{t.floorPenalty ?? 0}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-center text-[10px] text-white/50">동점이면 완성한 가로줄이 많은 사람이 앞서요.</p>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-rose-300 py-2.5 text-sm font-bold text-black hover:bg-rose-200">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
