"use client";

import MyTurnOverlay, { SIMULTANEOUS_LABEL } from "@/components/common/MyTurnOverlay";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import {
  BANNERS,
  bannerOk,
  bannersLeft,
  bestMove,
  cellKey,
  cellMap,
  completeValue,
  computeFeatures,
  computeRankings,
  fits,
  legalSpots,
  openValue,
  payouts,
  pendingSeats,
  stepMs,
  TILES,
  type EngineAction,
  type Feature,
  type HanyangState,
  type LogEntry,
  type PlacedTile,
  type SeatIndex,
  type TileKind,
} from "./engine";
import { BannerFlag, RoofPattern, SEAT_COLORS, SEAT_SHAPES, segAnchorRotated, TileGraphic, TileSvg } from "./TileArt";
import { getHanyangWallsSound, hanyangIntensity, hanyangSoundCues } from "./hanyangWallsSound";

export interface HanyangWallsBoardProps {
  state: HanyangState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#1d2420]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-emerald-100/85";
const COACH_KEY = "hanyang-walls-coach-v1";
const CELL = 100;
const ZOOMS = [44, 56, 70, 88];

type Pick = { hand: number; x: number; y: number; rot: number; banner: number | null } | null;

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

const featName = (k: "wall" | "road") => (k === "wall" ? "성곽 마을" : "길");
const featIcon = (k: "wall" | "road") => (k === "wall" ? "🏯" : "🛤️");

function logText(e: LogEntry, nameOf: (s: SeatIndex) => string): string | null {
  const who = e.seat >= 0 ? nameOf(e.seat) : "";
  switch (e.kind) {
    case "place":
      return `🧱 ${who} 타일 놓기${e.banner ? " + 🚩 깃발" : ""}`;
    case "score":
      return `${e.feature ? featIcon(e.feature) : ""} ${who} ${e.feature ? featName(e.feature) : ""}(${e.size}칸) 완성 +${e.n}`;
    case "final":
      return `🏁 ${who} 미완성 ${e.feature ? featName(e.feature) : ""}(${e.size}칸) +${e.n}`;
    case "discard":
      return `♻️ ${who} 놓을 곳 없는 타일을 바꿨어요`;
    case "pass":
      return `⏭ ${who} 놓을 타일이 없어 넘어가요`;
    case "timeout":
      return `${who} ⏰ 시간 초과 — 추천 자리에 자동으로 놓았어요`;
    case "end":
      return "🏁 타일을 모두 놓았어요! 미완성 구역 정산";
    default:
      return null;
  }
}

/** Seat contributions as a compact "●3 ▲2" line. */
function ContribLine({ f, names }: { f: Feature; names: (s: SeatIndex) => string }) {
  const rows = f.contrib.map((c, seat) => ({ c, seat })).filter((r) => r.c > 0).sort((a, b) => b.c - a.c);
  if (!rows.length) return <span className="text-white/50">아직 기여한 사람 없음</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {rows.map(({ c, seat }) => (
        <span key={seat} className="rounded bg-black/30 px-1" title={names(seat)}>
          <span style={{ color: SEAT_COLORS[seat] }}>{SEAT_SHAPES[seat]}</span> {names(seat)} {c}
        </span>
      ))}
    </span>
  );
}

export default function HanyangWallsBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: HanyangWallsBoardProps) {
  const sound = getHanyangWallsSound;
  useSoundCues(state, sound, (p, n) => hanyangSoundCues(p, n, viewerSeat));
  useSuiteBgm(sound, state.phase !== "gameOver", hanyangIntensity(state));
  const uid = useId().replace(/:/g, "");
  const roofId = `hw-roof-${uid}`;

  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(state);
  const myTurn = pending.includes(viewerSeat);
  const step = state.step;
  const myHand = useMemo(() => state.hands[viewerSeat] ?? [], [state.hands, viewerSeat]);

  const cells = useMemo(() => cellMap(state.board), [state.board]);
  const fm = useMemo(() => computeFeatures(state.board, state.playerCount, cells), [state.board, state.playerCount, cells]);

  // ── local selection (reset every step) ──
  const [handSel, setHandSel] = useState(0);
  const [pick, setPick] = useState<Pick>(null);
  const [inspect, setInspect] = useState<number | null>(null);
  const [hinted, setHinted] = useState(false);
  const [localStep, setLocalStep] = useState(step);
  if (localStep !== step) {
    setLocalStep(step);
    setPick(null);
    setHinted(false);
    setHandSel(0);
  }
  const [zoom, setZoom] = useState(1);
  const cell = ZOOMS[zoom];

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

  // ── legal spots for the selected hand tile ──
  const selKind: TileKind | undefined = myTurn ? myHand[pick?.hand ?? handSel] : undefined;
  const spots = useMemo(() => (selKind ? legalSpots(state.board, selKind, cells) : []), [selKind, state.board, cells]);
  const spotCells = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const sp of spots) {
      const k = cellKey(sp.x, sp.y);
      m.set(k, [...(m.get(k) ?? []), sp.rot]);
    }
    return m;
  }, [spots]);

  // ── the ghost tile: what it would close, which banners it allows ──
  const ghost = useMemo(() => {
    if (!pick || !myTurn) return null;
    const kind = myHand[pick.hand];
    if (!kind || !fits(state.board, cells, kind, pick.x, pick.y, pick.rot)) return null;
    const tile: PlacedTile = { kind, rot: pick.rot, x: pick.x, y: pick.y, seat: viewerSeat, ...(pick.banner !== null ? { banner: { seat: viewerSeat, seg: pick.banner } } : {}) };
    const board = [...state.board, tile];
    const idx = board.length - 1;
    const plain = computeFeatures([...state.board, { ...tile, banner: undefined }], state.playerCount);
    const bannerSegs = TILES[kind].segs.map((_, j) => j).filter((j) => bannerOk(board, plain, idx, j, viewerSeat));
    const after = computeFeatures(board, state.playerCount);
    const segs = TILES[kind].segs.map((s, j) => {
      const f = after.features[after.of[idx][j]];
      return { j, kind: s.kind, f, value: completeValue(f), pay: f.complete ? payouts(f.contrib, completeValue(f), true) : null };
    });
    const seen = new Set<number>();
    const uniq = segs.filter((x) => (seen.has(x.f.id) ? false : (seen.add(x.f.id), true)));
    return { kind, tile, bannerSegs, segs: uniq };
  }, [pick, myTurn, myHand, state.board, state.playerCount, cells, viewerSeat]);

  function act(a: EngineAction) {
    onAction(a);
  }
  function chooseHand(i: number) {
    if (!myTurn) return;
    sound().play("select");
    setHandSel(i);
    setPick(null);
    setHinted(false);
  }
  function tapCell(x: number, y: number) {
    if (!myTurn || !selKind) return;
    const rots = spotCells.get(cellKey(x, y));
    if (!rots) return;
    const hand = pick?.hand ?? handSel;
    if (pick && pick.x === x && pick.y === y) {
      // same spot again → next legal rotation
      const i = rots.indexOf(pick.rot);
      sound().play("rotate");
      setPick({ ...pick, rot: rots[(i + 1) % rots.length], banner: null });
      return;
    }
    sound().play("select");
    setInspect(null);
    setPick({ hand, x, y, rot: rots[0], banner: null });
    setHinted(false);
  }
  function rotate() {
    if (!pick) return;
    const rots = spotCells.get(cellKey(pick.x, pick.y));
    if (!rots || rots.length < 2) return;
    sound().play("rotate");
    setPick({ ...pick, rot: rots[(rots.indexOf(pick.rot) + 1) % rots.length], banner: null });
  }
  function hint() {
    if (!myTurn) return;
    sound().play("hint");
    const m = bestMove(state, viewerSeat);
    setHinted(true);
    if (!m) return;
    setHandSel(m.hand);
    setPick({ ...m });
  }
  function confirm() {
    if (!pick || !ghost) return;
    act({ type: "place", seat: viewerSeat, step, hand: pick.hand, x: pick.x, y: pick.y, rot: pick.rot, banner: pick.banner });
  }

  // ── board bounds (one ring of room around the map) ──
  const xs = state.board.map((t) => t.x);
  const ys = state.board.map((t) => t.y);
  const minX = Math.min(...xs) - 1;
  const maxX = Math.max(...xs) + 1;
  const minY = Math.min(...ys) - 1;
  const maxY = Math.max(...ys) + 1;
  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;

  // keep the newest tile (or my pick) in view
  const scrollRef = useRef<HTMLDivElement>(null);
  const focus = pick ? { x: pick.x, y: pick.y } : state.board[state.lastPlaced] ?? state.board[0];
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !focus) return;
    const cx = (focus.x - minX + 0.5) * cell;
    const cy = (focus.y - minY + 0.5) * cell;
    const pad = cell * 1.2;
    if (cx < el.scrollLeft + pad || cx > el.scrollLeft + el.clientWidth - pad) el.scrollTo({ left: cx - el.clientWidth / 2, behavior: "smooth" });
    if (cy < el.scrollTop + pad || cy > el.scrollTop + el.clientHeight - pad) el.scrollTo({ top: cy - el.clientHeight / 2, behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.x, focus?.y, cell, minX, minY]);
  const centeredRef = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || centeredRef.current) return;
    centeredRef.current = true;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
  }, []);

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

  const tilesLeft = state.bagLeft + state.hands.reduce((a, h) => a + h.length, 0);
  const justScored = new Set(state.lastScored.flatMap((f) => f.tiles));
  const inspected = inspect !== null && state.board[inspect] ? inspect : null;

  if (state.phase === "gameOver") {
    return (
      <div className="flex flex-col gap-2.5 rounded-3xl bg-gradient-to-b from-[#24392c] via-[#18201b] to-[#0d110e] p-2 text-white sm:p-3">
        <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
        <BoardSvg state={state} fm={fm} roofId={roofId} cell={ZOOMS[0]} minX={minX} minY={minY} cols={cols} rows={rows} justScored={new Set()} />
      </div>
    );
  }

  const guide = myTurn
    ? !pick
      ? `① 손 타일을 고르고, 초록 점선 칸을 눌러 놓을 자리를 정해요${spots.length === 0 ? " (이 타일은 놓을 곳이 없어요 — 다른 타일)" : ""}`
      : `② 같은 칸을 다시 누르면 회전 · 깃발을 꽂을지 고르고 확정`
    : `${nameOf(state.turn)}의 차례… 칸을 누르면 그 구역의 기여 현황이 보여요`;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#24392c] via-[#18201b] to-[#0d110e] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn} sound={false} label={pending.length > 1 ? SIMULTANEOUS_LABEL : undefined} />
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🏯</span>
          한양 성곽 잇기
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-100">남은 타일 {tilesLeft}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>
          <SuiteSoundHud suite={sound} icon="🏯" label="Stone & Gayageum" preview="wall" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {coach && (
        <div className="rounded-2xl border border-emerald-300/50 bg-emerald-300/15 p-3 text-xs leading-relaxed">
          <div className="mb-1 flex items-center justify-between text-sm font-black text-emerald-100">
            <span>👋 처음이신가요? 30초 설명</span>
            <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
              알겠어요 ✕
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-4 text-emerald-50/90">
            <li>
              내 차례엔 손 타일 2장 중 <b>1장</b>을 골라, 맞닿는 변(성곽·길·풀밭)이 <b>모두 같도록</b> 놓아요.
            </li>
            <li>
              내가 놓은 타일 수가 그 구역의 <b>🧱 기여</b>예요. <b>🚩 깃발</b>(3개)을 꽂으면 기여 +2.
            </li>
            <li>
              구역이 <b>완성</b>되면(열린 변 없음) 기여 1등이 점수 전부, 2등이 절반! 🏯 마을은 칸당 2점 + 🏮 장터 2점, 🛤️ 길은 칸당 1점.
            </li>
            <li>막히면 <b>💡 추천</b>. 남의 구역에 끼어들어 1등을 빼앗을 수도 있어요.</li>
          </ol>
        </div>
      )}

      {/* players */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        {state.scores.map((sc, seat) => {
          const isTurn = state.turn === seat;
          const left = bannersLeft(state.board, fm, seat);
          return (
            <div key={seat} className={`rounded-xl border px-2 py-1.5 text-[11px] ${isTurn ? "border-emerald-300 bg-emerald-300/15" : seat === viewerSeat ? "border-sky-300/40 bg-sky-300/10" : "border-white/10 bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1">
                <SeatTag seat={seat} name={seat === viewerSeat ? `${nameOf(seat)} (나)` : nameOf(seat)} />
                <span className="flex shrink-0 items-center gap-0.5">
                  {seat === state.firstSeat && <span title="첫 차례">🎬</span>}
                  {!connectedSeats.has(seat) && <span className="text-white/55">📡</span>}
                  {isTurn && <span className="animate-pulse">👉</span>}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 tabular-nums">
                <span className="font-black text-amber-200">{sc}점</span>
                <span className="text-white/65" title={`깃발 ${left}/${BANNERS}`}>
                  🚩{left}
                </span>
              </div>
              {seat !== viewerSeat && (
                <div className="mt-1 flex gap-1" title="손 타일 (모두 공개)">
                  {state.hands[seat].map((k, i) => (
                    <TileSvg key={i} kind={k} size={22} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* board */}
      <div className={`${PANEL} p-1.5`}>
        <div className="mb-1 flex items-center justify-between gap-2 px-1 text-[11px] text-white/60">
          <span>🗺️ 한양 지도 — 밀어서 둘러보기 · 칸을 누르면 구역 정보</span>
          <span className="flex items-center gap-1">
            <button onClick={() => setZoom((z) => Math.max(0, z - 1))} disabled={zoom === 0} className="h-7 w-7 rounded-full border border-white/20 text-sm disabled:opacity-30" aria-label="축소">
              −
            </button>
            <button onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))} disabled={zoom === ZOOMS.length - 1} className="h-7 w-7 rounded-full border border-white/20 text-sm disabled:opacity-30" aria-label="확대">
              +
            </button>
          </span>
        </div>
        <div ref={scrollRef} className="max-h-[56vh] min-h-[220px] overflow-auto overscroll-contain rounded-xl bg-[#55663f]" style={{ touchAction: "pan-x pan-y" }}>
          <BoardSvg
            state={state}
            fm={fm}
            roofId={roofId}
            cell={cell}
            minX={minX}
            minY={minY}
            cols={cols}
            rows={rows}
            justScored={justScored}
            spotCells={myTurn ? spotCells : undefined}
            ghost={ghost ? { tile: ghost.tile, glowSegs: pick?.banner !== null && pick ? [pick.banner] : [] } : null}
            inspect={inspected}
            onCell={(x, y) => {
              const idx = cells.get(cellKey(x, y));
              if (idx !== undefined) {
                setInspect(idx === inspected ? null : idx);
                return;
              }
              tapCell(x, y);
            }}
          />
        </div>
        {inspected !== null && <InspectPanel state={state} fm={fm} idx={inspected} nameOf={nameOf} onClose={() => setInspect(null)} />}
      </div>

      {/* my hand + controls */}
      <div className={`${PANEL} ${myTurn ? "border-emerald-300/50" : ""}`}>
        <p className={`mb-2 rounded-lg px-2 py-1.5 text-center text-[12px] font-bold ${myTurn ? "bg-emerald-300/15 text-emerald-50" : "bg-white/5 text-white/70"}`}>{guide}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {myHand.map((k, i) => {
            const selected = myTurn && (pick ? pick.hand === i : handSel === i);
            const rot = pick && pick.hand === i ? pick.rot : 0;
            return (
              <button
                key={`${i}-${k}`}
                onClick={() => chooseHand(i)}
                disabled={!myTurn}
                aria-pressed={selected}
                aria-label={`손 타일 ${i + 1}${selected ? " (선택됨)" : ""}`}
                className={`rounded-xl border-2 p-1 transition ${selected ? "border-emerald-300 bg-emerald-300/15 -translate-y-1" : "border-white/15 bg-black/25"}`}
              >
                <TileSvg kind={k} rot={rot} size={76} />
              </button>
            );
          })}
          {myHand.length === 0 && <span className="text-xs text-white/50">손 타일이 없어요</span>}
        </div>

        {myTurn && ghost && (
          <div className="mt-2 flex flex-col gap-1.5 rounded-xl bg-black/25 p-2 text-[11px]">
            <div className="flex flex-wrap gap-1">
              {ghost.segs.map(({ j, kind, f, value, pay }) => (
                <span key={j} className={`rounded-md px-1.5 py-0.5 ${pay ? "bg-amber-300/25 font-bold text-amber-50" : "bg-white/10"}`}>
                  {featIcon(kind)} {featName(kind)} {f.tiles.length}칸{pay ? ` 완성! 나 +${pay[viewerSeat]}` : ` · 완성 시 ${value}점 · 열린 변 ${f.openEdges}`}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-white/60">🚩 깃발 ({bannersLeft(state.board, fm, viewerSeat)}개 남음):</span>
              <button onClick={() => pick && setPick({ ...pick, banner: null })} aria-pressed={pick?.banner === null} className={`rounded-full border px-2 py-1 ${pick?.banner === null ? "border-emerald-300 bg-emerald-300/20" : "border-white/20"}`}>
                꽂지 않기
              </button>
              {ghost.bannerSegs.map((j) => {
                const seg = TILES[ghost.kind].segs[j];
                const same = TILES[ghost.kind].segs.filter((s) => s.kind === seg.kind).length > 1;
                return (
                  <button
                    key={j}
                    onClick={() => {
                      if (!pick) return;
                      sound().play("select");
                      setPick({ ...pick, banner: j });
                    }}
                    aria-pressed={pick?.banner === j}
                    className={`rounded-full border px-2 py-1 ${pick?.banner === j ? "border-amber-300 bg-amber-300/25" : "border-white/20"}`}
                  >
                    🚩 {featName(seg.kind)}
                    {same ? ` ${TILES[ghost.kind].segs.slice(0, j + 1).filter((s) => s.kind === seg.kind).length}` : ""}에
                  </button>
                );
              })}
              {ghost.bannerSegs.length === 0 && <span className="text-white/45">여기엔 꽂을 수 없어요</span>}
            </div>
          </div>
        )}

        {myTurn && (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <button onClick={hint} className="rounded-xl border border-sky-300/40 bg-sky-400/15 py-2.5 text-xs font-bold text-sky-50 hover:bg-sky-400/25" title="추천 자리를 골라줘요">
              💡 추천{hinted ? " ✓" : ""}
            </button>
            <button onClick={rotate} disabled={!pick || (spotCells.get(cellKey(pick.x, pick.y))?.length ?? 0) < 2} className="rounded-xl border border-white/25 bg-white/10 py-2.5 text-xs font-bold hover:bg-white/20 disabled:opacity-40">
              ⟳ 회전
            </button>
            <button onClick={confirm} disabled={!ghost} className="rounded-xl bg-emerald-300 py-2.5 text-xs font-black text-black hover:bg-emerald-200 disabled:bg-white/15 disabled:text-white/45">
              🧱 놓기 확정
            </button>
          </div>
        )}
      </div>

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/70">
          {recentLog.map(({ e, text }) => (
            <li key={e.seq}>{text}</li>
          ))}
        </ul>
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

interface BoardSvgProps {
  state: HanyangState;
  fm: ReturnType<typeof computeFeatures>;
  roofId: string;
  cell: number;
  minX: number;
  minY: number;
  cols: number;
  rows: number;
  justScored: Set<number>;
  spotCells?: Map<string, number[]>;
  ghost?: { tile: PlacedTile; glowSegs: number[] } | null;
  inspect?: number | null;
  onCell?: (x: number, y: number) => void;
}

function BoardSvg({ state, fm, roofId, cell, minX, minY, cols, rows, justScored, spotCells, ghost, inspect, onCell }: BoardSvgProps) {
  const inspectFeatures = useMemo(() => {
    if (inspect === null || inspect === undefined) return new Set<number>();
    const ids = new Set(fm.of[inspect]);
    const tiles = new Set<number>();
    fm.features.forEach((f) => {
      if (ids.has(f.id)) f.tiles.forEach((t) => tiles.add(t));
    });
    return tiles;
  }, [inspect, fm]);
  const empty: [number, number][] = [];
  if (spotCells) for (const k of spotCells.keys()) empty.push(k.split(",").map(Number) as [number, number]);
  return (
    <svg
      viewBox={`${minX * CELL} ${minY * CELL} ${cols * CELL} ${rows * CELL}`}
      width={cols * cell}
      height={rows * cell}
      className="mx-auto block select-none"
      role="img"
      aria-label={`한양 지도 — 타일 ${state.board.length}장`}
    >
      <defs>
        <RoofPattern id={roofId} />
      </defs>
      {/* hit areas for every cell */}
      {onCell &&
        Array.from({ length: cols * rows }, (_, i) => {
          const x = minX + (i % cols);
          const y = minY + Math.floor(i / cols);
          return <rect key={`hit-${x},${y}`} x={x * CELL} y={y * CELL} width={CELL} height={CELL} fill="transparent" onClick={() => onCell(x, y)} style={{ cursor: "pointer" }} />;
        })}
      {state.board.map((t, i) => {
        const done = (() => {
          const ids = fm.of[i];
          return t.banner ? fm.features[ids[t.banner.seg]].complete : false;
        })();
        return (
          <g key={`t-${i}`} transform={`translate(${t.x * CELL} ${t.y * CELL})`} style={{ pointerEvents: "none" }}>
            <TileGraphic kind={t.kind} rot={t.rot} roofPattern={roofId} seat={t.seat} banner={t.banner ? { ...t.banner, dim: done } : undefined} />
            <rect x={0.5} y={0.5} width={99} height={99} fill="none" stroke="#2f3a25" strokeOpacity={0.45} strokeWidth={1} />
            {i === state.lastPlaced && state.board.length > 1 && <rect x={3} y={3} width={94} height={94} fill="none" stroke="#fde047" strokeWidth={4} rx={6} className="animate-pulse" />}
            {justScored.has(i) && <rect x={0} y={0} width={100} height={100} fill="#fde047" opacity={0.22} />}
            {inspectFeatures.has(i) && <rect x={2} y={2} width={96} height={96} fill="#38bdf8" opacity={0.2} stroke="#38bdf8" strokeWidth={3} />}
          </g>
        );
      })}
      {empty.map(([x, y]) => (
        <rect key={`sp-${x},${y}`} x={x * CELL + 5} y={y * CELL + 5} width={CELL - 10} height={CELL - 10} rx={10} fill="#bbf7d0" fillOpacity={0.18} stroke="#86efac" strokeWidth={3} strokeDasharray="10 7" style={{ pointerEvents: "none" }} />
      ))}
      {ghost && (
        <g transform={`translate(${ghost.tile.x * CELL} ${ghost.tile.y * CELL})`} style={{ pointerEvents: "none" }} opacity={0.92}>
          <TileGraphic kind={ghost.tile.kind} rot={ghost.tile.rot} roofPattern={roofId} glowSegs={ghost.glowSegs} />
          {ghost.tile.banner && <BannerFlag at={segAnchorRotated(ghost.tile.kind, ghost.tile.rot, ghost.tile.banner.seg)} seat={ghost.tile.banner.seat} />}
          <rect x={1.5} y={1.5} width={97} height={97} fill="none" stroke="#fde047" strokeWidth={4} strokeDasharray="12 6" />
        </g>
      )}
    </svg>
  );
}

function InspectPanel({ state, fm, idx, nameOf, onClose }: { state: HanyangState; fm: ReturnType<typeof computeFeatures>; idx: number; nameOf: (s: SeatIndex) => string; onClose: () => void }) {
  const t = state.board[idx];
  const ids = [...new Set(fm.of[idx])];
  return (
    <div className="mt-1.5 rounded-xl bg-black/30 p-2 text-[11px]">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-bold text-sky-100">🔎 이 타일의 구역 {t.seat >= 0 ? `(놓은 사람: ${nameOf(t.seat)})` : "(시작 타일)"}</span>
        <button onClick={onClose} className="rounded-full bg-white/10 px-2 py-0.5">
          ✕
        </button>
      </div>
      <ul className="flex flex-col gap-1">
        {ids.map((id) => {
          const f = fm.features[id];
          return (
            <li key={id} className="flex flex-col gap-0.5 rounded-lg bg-white/5 px-1.5 py-1">
              <span className="font-bold">
                {featIcon(f.kind)} {featName(f.kind)} {f.tiles.length}칸{f.markets ? ` · 🏮${f.markets}` : ""} —{" "}
                {f.complete ? "✅ 완성됨" : `완성 시 ${completeValue(f)}점 · 지금 끝나면 1등만 ${openValue(f)}점 · 열린 변 ${f.openEdges}`}
              </span>
              <ContribLine f={f} names={nameOf} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: HanyangState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  return (
    <div className={`${PANEL} border-emerald-300/40`}>
      <div className={H}>🏆 한양 완공 — 최종 결과</div>
      <div className="flex flex-col gap-2">
        {ranks.map((r) => {
          const t = state.statTally[r.seat] ?? {};
          return (
            <div key={r.seat} className={`flex flex-col gap-1 rounded-xl px-2 py-2 text-sm font-bold ${r.seat === viewerSeat ? "bg-emerald-300/15" : "bg-black/25"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1">
                  {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatTag seat={r.seat} name={nameOf(r.seat)} />
                </span>
                <span className="shrink-0 tabular-nums">{r.score}점</span>
              </div>
              <div className="text-[11px] font-semibold text-white/60">
                ✅ 완성 정산 {t.closedPoints ?? 0}점 · 🏁 미완성 {t.openPoints ?? 0}점 · 🏯 마을 1등 {t.walls ?? 0} · 🛤️ 길 1등 {t.roads ?? 0} · 🧱 {t.tiles ?? 0}장
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-center text-[10px] text-white/50">동점이면 1등으로 완성한 구역이 많은 사람이 앞서요.</p>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-emerald-300 py-2.5 text-sm font-bold text-black hover:bg-emerald-200">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
