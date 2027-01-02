"use client";

import dynamic from "next/dynamic";
import SeatName from "@/games/shared/bot/SeatName";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useWideFullscreen } from "@/components/common/useWideFullscreen";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { Frame3D, Loading3D, useLowDetail, useBoardView, ViewToggle } from "@/games/shared/three/viewPref";
import type { PersonMood } from "@/games/shared/three/SeatedPerson";
import {
  CAMEL_IDS,
  CAMELS,
  camelLabel,
  computeRankings,
  FINAL_PAYOUTS,
  LEG_SECOND,
  locate,
  PILES,
  raceOrder,
  rollReward,
  TILE_SIDES,
  tileSpaces,
  TRACK,
  turnMs,
  WEATHERS,
  type CamelId,
  type DerbyState,
  type ActionBody,
  type EngineAction,
  type LogEntry,
  type Pile,
  type SeatIndex,
  type TileSide,
} from "./engine";
import { legOdds, raceOdds } from "./odds";
import { hintFor, legBetEv } from "./bot";
import { derbyIntensity, derbySoundCues, getCamelDerbySound } from "./camelDerbySound";

const DerbyTrack3D = dynamic(() => import("./three/DerbyTrack3D"), { ssr: false, loading: () => <Loading3D /> });

export interface CamelDerbyBoardProps {
  state: DerbyState;
  viewerSeat: SeatIndex;
  names: Record<SeatIndex, string>;
  connectedSeats: Set<SeatIndex>;
  isHost: boolean;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-[#2a1a12]/85 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/85";
export const SEAT_COLORS = ["#f472b6", "#38bdf8", "#facc15", "#4ade80", "#c084fc", "#fb923c", "#f87171", "#2dd4bf"];
const COACH_KEY = "camel-derby-coach-v1";
const pct = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

type Mode = "none" | "tile" | "final";

/** Ms left in this turn by this client's own clock (negative once overdue). */
function useTurnClock(step: number, total: number): number {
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

function CamelChip({ camel, size = "md", dim = false }: { camel: CamelId; size?: "sm" | "md"; dim?: boolean }) {
  const c = CAMELS[camel];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-md font-black leading-none ${size === "sm" ? "px-1 py-0.5 text-[10px]" : "px-1.5 py-1 text-[11px]"} ${dim ? "opacity-40" : ""}`}
      style={{ background: c.color, color: c.ink, boxShadow: `inset 0 -2px 0 ${c.dark}` }}
    >
      🐫{size === "md" && <span>{c.name}</span>}
    </span>
  );
}

/** What a log entry says, for the ticker and the 3D speech bubbles. */
function logText(e: LogEntry, nameOf: (s: SeatIndex) => string): string | null {
  const who = e.seat >= 0 ? nameOf(e.seat) : "";
  switch (e.kind) {
    case "leg":
      return `🐫 ${e.n}구간 시작 — ${WEATHERS[e.weather!].emoji} ${WEATHERS[e.weather!].name}: ${WEATHERS[e.weather!].short}`;
    case "roll":
      return `${who} 🎲 ${camelLabel(e.camel!)} ${e.n} → +${e.m ?? 1}코인`;
    case "legBet":
      return `${who} 🎫 ${camelLabel(e.camel!)} ${e.n}코인 표`;
    case "tile":
      return `${who} ${TILE_SIDES[e.side!].emoji} ${TILE_SIDES[e.side!].name} → ${e.n}칸`;
    case "tileHit":
      return `${who}의 ${TILE_SIDES[e.side!].emoji} ${e.n}칸 밟힘! +${e.m ?? 1}코인`;
    case "finalBet":
      return `${who} ${PILES[e.pile!].emoji} ${PILES[e.pile!].name} 더미에 카드 1장 (비공개)`;
    case "legScore":
      return `🏁 ${e.n}구간 정산 — 1등 ${camelLabel(e.camel!)}`;
    case "finish":
      return `🏆 ${camelLabel(e.camel!)} 결승선 통과! 경주 끝`;
    case "timeout":
      return `${who} ⏰ 시간 초과 — 자동으로 주사위를 뽑았어요`;
    default:
      return null;
  }
}

function bubbleText(e: LogEntry): string | null {
  switch (e.kind) {
    case "roll":
      return `🎲 ${CAMELS[e.camel!].name} ${e.n}!`;
    case "legBet":
      return `🎫 ${CAMELS[e.camel!].name}에 ${e.n}!`;
    case "tile":
      return `${TILE_SIDES[e.side!].emoji} ${e.n}칸에!`;
    case "finalBet":
      return `${PILES[e.pile!].emoji} 비밀 베팅!`;
    case "tileHit":
      return `밟았다! +${e.m ?? 1}`;
    default:
      return null;
  }
}

export default function CamelDerbyBoard({ state, viewerSeat, names, connectedSeats, isHost, onAction, onGameEnd, onRulebook }: CamelDerbyBoardProps) {
  const sound = getCamelDerbySound;
  useSoundCues(state, sound, (a, b) => derbySoundCues(a, b, viewerSeat));
  useSuiteBgm(sound, state.phase !== "gameOver", derbyIntensity(state));

  const board3d = useBoardView("camel-derby-view");
  const lowDetail = useLowDetail();
  const wide = useWideFullscreen();
  const nameOf = (seat: SeatIndex) => names[seat] ?? `${seat + 1}번`;
  const me = state.players[viewerSeat];
  const isMyTurn = state.phase === "play" && state.current === viewerSeat;
  const step = state.step;

  // ── per-turn local UI (reset on every new step) ──
  const [mode, setMode] = useState<Mode>("none");
  const [tileSide, setTileSide] = useState<TileSide>("oasis");
  const [pile, setPile] = useState<Pile>("win");
  const [hint, setHint] = useState<string | null>(null);
  const [seenStep, setSeenStep] = useState(step);
  if (seenStep !== step) {
    setSeenStep(step);
    setMode("none");
    setHint(null);
  }

  // ── leg result popup (not on mount / reconnect) ──
  const [legSeen, setLegSeen] = useState(state.lastLeg?.leg ?? 0);
  const showLeg = state.phase === "play" && !!state.lastLeg && state.lastLeg.leg > legSeen;
  useEffect(() => {
    if (!showLeg || !state.lastLeg) return;
    const leg = state.lastLeg.leg;
    const id = window.setTimeout(() => setLegSeen(leg), 8000);
    return () => window.clearTimeout(id);
  }, [showLeg, state.lastLeg]);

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

  // ── odds board (public information only) ──
  const odds = useMemo(() => legOdds(state), [state]);
  const race = useMemo(() => raceOdds(state, 500), [state]);
  const order = useMemo(() => raceOrder(state.spaces), [state.spaces]);

  // ── clock: my own turn times itself out; the host covers a silent seat after a grace ──
  const total = turnMs(state);
  const remaining = useTurnClock(step, total);
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!isMyTurn || seconds > 5 || seconds <= 0 || tickRef.current === seconds) return;
    tickRef.current = seconds;
    sound().play("tick");
  }, [isMyTurn, seconds, sound]);
  const timedOutRef = useRef("");
  const playing = state.phase === "play";
  const currentSeat = state.current;
  useEffect(() => {
    if (!playing || remaining > 0) return;
    const seat = currentSeat;
    if (!(seat === viewerSeat || (isHost && remaining <= -6000))) return;
    const key = `|${step}:${seat}|`;
    if (timedOutRef.current.includes(key)) return;
    timedOutRef.current += key;
    onAction({ type: "timeout", seat, step });
  }, [remaining, playing, currentSeat, viewerSeat, isHost, step, onAction]);

  // ── actions ──
  const send = (a: ActionBody) => {
    if (!isMyTurn) return;
    onAction({ ...a, seat: viewerSeat, step } as EngineAction);
  };
  const roll = () => send({ type: "roll" });
  const legBet = (camel: CamelId) => {
    if (!state.tickets[camel].length) return sound().play("invalid");
    send({ type: "legBet", camel });
  };
  const targets = useMemo(() => (isMyTurn && mode === "tile" ? tileSpaces(state, viewerSeat).filter((sp) => !(me.tile && me.tile.space === sp && me.tile.side === tileSide)) : []), [isMyTurn, mode, state, viewerSeat, me.tile, tileSide]);
  const placeTile = (space: number) => {
    if (!targets.includes(space)) return sound().play("invalid");
    send({ type: "tile", space, side: tileSide });
  };
  const finalBet = (camel: CamelId) => {
    if (me.finalUsed.includes(camel)) return sound().play("invalid");
    send({ type: "finalBet", camel, pile });
  };
  const showHint = () => {
    const h = hintFor(state, viewerSeat);
    if (!h) return;
    sound().play("hint");
    const m = h.move;
    const what =
      m.type === "roll"
        ? "🎲 주사위 뽑기"
        : m.type === "legBet"
          ? `🎫 ${camelLabel(m.camel)} 구간 베팅`
          : m.type === "tile"
            ? `${TILE_SIDES[m.side].emoji} ${TILE_SIDES[m.side].name}를 ${m.space}칸에`
            : m.type === "finalBet"
              ? `${PILES[m.pile].emoji} ${camelLabel(m.camel)} ${PILES[m.pile].name} 베팅`
              : "";
    setHint(`💡 추천: ${what} — ${h.why}`);
    if (m.type === "tile") {
      setTileSide(m.side);
      setMode("tile");
    } else if (m.type === "finalBet") {
      setPile(m.pile);
      setMode("final");
    }
  };

  // ── 3D seat moods + bubbles ──
  const lastAct = [...state.log].reverse().find((e) => e.seat >= 0 && bubbleText(e));
  const legFresh = (() => {
    const tail = [...state.log].reverse().find((e) => e.kind !== "leg");
    return tail?.kind === "legScore" || tail?.kind === "end";
  })();
  const legDelta = (seat: SeatIndex) => (legFresh && state.lastLeg ? state.lastLeg.lines.filter((l) => l.seat === seat).reduce((a, l) => a + l.delta, 0) : 0) + (state.final ? state.final.lines.filter((l) => l.seat === seat).reduce((a, l) => a + l.delta, 0) : 0);
  const winners = state.phase === "gameOver" ? new Set(computeRankings(state).filter((r) => r.rank === 1).map((r) => r.seat)) : null;
  const moodOf = (seat: SeatIndex): PersonMood | undefined => {
    if (winners) return winners.has(seat) ? "cheer" : "clap";
    const d = legDelta(seat);
    if (legFresh && d > 0) return d >= 5 ? "rake" : "cheer";
    if (legFresh && d < 0) return "sad";
    if (state.current === seat) return "think";
    return undefined;
  };

  const sign =
    state.phase === "gameOver"
      ? `🏆 ${camelLabel(state.final?.order[0] ?? order[0])} 우승!`
      : `${state.leg}구간 ${WEATHERS[state.weather].emoji} · ${isMyTurn ? "내 차례!" : `${nameOf(state.current)} 차례`}`;

  const view3d = board3d.view === "3d" && (
    <Frame3D fill={wide} tall hint={isMyTurn ? (mode === "tile" ? "빛나는 칸을 눌러 타일을 놓아요" : "항아리 = 주사위 뽑기 · 표 = 구간 베팅") : "드래그로 둘러보기"}>
      <DerbyTrack3D
        playerCount={state.playerCount}
        viewerSeat={viewerSeat}
        seats={state.players.map((p, seat) => ({
          seat,
          name: nameOf(seat),
          color: SEAT_COLORS[seat % SEAT_COLORS.length],
          coins: p.coins,
          tickets: p.legBets.length,
          away: !connectedSeats.has(seat),
          mood: moodOf(seat),
          bubble: lastAct && lastAct.seat === seat ? { text: bubbleText(lastAct)!, key: String(lastAct.seq) } : null,
        }))}
        spaces={state.spaces}
        tiles={state.players.flatMap((p, seat) => (p.tile ? [{ space: p.tile.space, side: p.tile.side, color: SEAT_COLORS[seat % SEAT_COLORS.length] }] : []))}
        jarCount={state.jar.length}
        rolled={state.rolled}
        topTickets={Object.fromEntries(CAMEL_IDS.map((c) => [c, state.tickets[c][0] ?? null])) as Record<CamelId, number | null>}
        weather={state.weather}
        winPile={state.winPile.length}
        losePile={state.losePile.length}
        activeSeat={state.phase === "play" ? state.current : null}
        lastMove={state.lastMove}
        sign={sign}
        onRoll={isMyTurn ? roll : null}
        onTicket={isMyTurn ? legBet : null}
        tileTargets={isMyTurn && mode === "tile" ? targets : null}
        tileSide={tileSide}
        onSpace={isMyTurn && mode === "tile" ? placeTile : null}
        overview={state.phase === "gameOver"}
        lowDetail={lowDetail}
      />
    </Frame3D>
  );

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
        <span className="text-xl">🐫</span>
        낙타 경주 도박장
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">{state.leg}구간</span>
        <span className="rounded-full bg-indigo-500/30 px-2 py-0.5 text-[11px] font-semibold text-indigo-100" title={WEATHERS[state.weather].rule}>
          {WEATHERS[state.weather].emoji} {WEATHERS[state.weather].name}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        {state.phase === "play" && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${seconds <= 5 && isMyTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {seconds}s</span>}
        <ViewToggle board={board3d} />
        <SuiteSoundHud suite={sound} icon="🐫" label="Desert Derby Gallop" preview="legEnd" />
        <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
          📖 룰북
        </button>
      </div>
    </div>
  );

  const controls: ReactNode[] = [];

  if (coach && state.phase === "play") {
    controls.push(
      <div key="coach" className="rounded-2xl border border-amber-300/50 bg-amber-300/15 p-3 text-xs leading-relaxed">
        <div className="mb-1 flex items-center justify-between text-sm font-black text-amber-100">
          <span>👋 처음이신가요? 30초 설명</span>
          <button onClick={closeCoach} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold">
            알겠어요 ✕
          </button>
        </div>
        <ol className="list-decimal space-y-0.5 pl-4 text-amber-50/90">
          <li>
            낙타는 아무도 내 것이 아니에요. 우리는 <b>관중석의 도박꾼</b> — 코인을 가장 많이 모으면 우승!
          </li>
          <li>
            내 차례엔 딱 하나: <b>🎲 주사위 뽑기</b>(+1코인) · <b>🎫 구간 베팅</b> · <b>🌴 사막 타일</b> · <b>🏁 최종 베팅</b>.
          </li>
          <li>
            낙타는 <b>등에 탄 낙타를 태우고</b> 같이 달려요. 같은 칸에 도착하면 <b>맨 위</b>에 올라타요. 맨 위가 더 앞선 순위!
          </li>
          <li>
            주사위 5개가 다 나오면 <b>구간 정산</b>: 1등 낙타 표는 표에 적힌 코인, 2등은 +1, 나머지는 −1. 📊 배당판의 확률을 참고하세요. 💡 추천도 있어요.
          </li>
        </ol>
      </div>,
    );
  }

  if (state.phase === "play") {
    controls.push(
      <div key="turn" className={`${PANEL} ${isMyTurn ? "border-amber-300/60 bg-amber-300/10" : ""}`}>
        <div className={H}>
          <span>{isMyTurn ? "🫵 내 차례 — 하나를 골라요" : `⏳ ${nameOf(state.current)} 님이 고르는 중…`}</span>
          {isMyTurn && (
            <button onClick={showHint} className="rounded-full border border-amber-300/50 px-2 py-0.5 text-[11px] text-amber-100 hover:bg-amber-300/20">
              💡 추천
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <ActionButton disabled={!isMyTurn} onClick={roll} icon="🎲" title="주사위 뽑기" sub={`+${rollReward(state.weather)}코인 · 남은 ${state.jar.length}개`} />
          <ActionButton disabled={!isMyTurn} active={false} onClick={() => document.getElementById("derby-odds")?.scrollIntoView({ behavior: "smooth", block: "center" })} icon="🎫" title="구간 베팅" sub="배당판에서 고르기" />
          <ActionButton disabled={!isMyTurn} active={mode === "tile"} onClick={() => setMode(mode === "tile" ? "none" : "tile")} icon={me.tile ? "↔️" : "🌴"} title={me.tile ? "타일 옮기기" : "사막 타일"} sub={me.tile ? `지금 ${me.tile.space}칸` : "밟히면 낙타 수만큼 +코인"} />
          <ActionButton disabled={!isMyTurn || me.finalUsed.length >= CAMEL_IDS.length} active={mode === "final"} onClick={() => setMode(mode === "final" ? "none" : "final")} icon="🏁" title="최종 베팅" sub={`카드 ${CAMEL_IDS.length - me.finalUsed.length}장 남음`} />
        </div>
        {hint && <p className="mt-2 rounded-lg bg-amber-300/15 px-2 py-1.5 text-[11px] text-amber-50">{hint}</p>}
        {isMyTurn && mode === "tile" && (
          <div className="mt-2 flex flex-col gap-1.5 rounded-xl bg-black/25 p-2 text-[11px]">
            <div className="flex gap-1.5">
              {(["oasis", "mirage"] as const).map((sd) => (
                <button key={sd} onClick={() => setTileSide(sd)} className={`flex-1 rounded-lg border px-2 py-1.5 font-bold ${tileSide === sd ? "border-amber-300 bg-amber-300/20" : "border-white/15 text-white/70"}`}>
                  {TILE_SIDES[sd].emoji} {TILE_SIDES[sd].name} <span className="font-normal text-white/60">{TILE_SIDES[sd].short}</span>
                </button>
              ))}
            </div>
            <p className="text-white/70">
              트랙에서 빛나는 칸을 누르거나 아래 숫자를 눌러요. 낙타가 있는 칸·1칸·다른 사람 타일 바로 옆은 안 돼요. 숫자 옆 = 이번 구간에 그 칸에 도착할 낙타 수 기대값.
            </p>
            <div className="flex flex-wrap gap-1">
              {targets.length === 0 && <span className="text-white/50">놓을 수 있는 칸이 없어요.</span>}
              {targets.map((sp) => (
                <button key={sp} onClick={() => placeTile(sp)} className="rounded-md bg-white/10 px-2 py-1 font-bold tabular-nums hover:bg-amber-300/30">
                  {sp}칸 <span className="text-[10px] font-normal text-amber-200">≈{odds.landings[sp].toFixed(1)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {isMyTurn && mode === "final" && (
          <div className="mt-2 flex flex-col gap-1.5 rounded-xl bg-black/25 p-2 text-[11px]">
            <div className="flex gap-1.5">
              {(["win", "lose"] as const).map((pl) => {
                const size = pl === "win" ? state.winPile.length : state.losePile.length;
                return (
                  <button key={pl} onClick={() => setPile(pl)} className={`flex-1 rounded-lg border px-2 py-1.5 font-bold ${pile === pl ? "border-amber-300 bg-amber-300/20" : "border-white/15 text-white/70"}`}>
                    {PILES[pl].emoji} {PILES[pl].name} <span className="font-normal text-white/60">({size}장 깔림)</span>
                  </button>
                );
              })}
            </div>
            <p className="text-white/70">
              카드는 뒷면으로 깔려 아무도 색을 몰라요. 경주가 끝나면 <b>먼저 깐 순서대로</b> 맞힌 사람이 {FINAL_PAYOUTS.join(" · ")}코인, 틀리면 −1. 색마다 카드는 한 게임에 한 장뿐!
            </p>
            <div className="grid grid-cols-5 gap-1">
              {CAMEL_IDS.map((c) => {
                const used = me.finalUsed.includes(c);
                const i = CAMEL_IDS.indexOf(c);
                const p = pile === "win" ? race.win[i] : race.lose[i];
                return (
                  <button key={c} disabled={used} onClick={() => finalBet(c)} className={`flex flex-col items-center gap-0.5 rounded-lg border px-1 py-1.5 ${used ? "border-white/5 opacity-35" : "border-white/15 hover:border-amber-300"}`}>
                    <CamelChip camel={c} size="sm" />
                    <span className="text-[10px] font-bold">{CAMELS[c].name}</span>
                    <span className="text-[10px] text-amber-200 tabular-nums">{used ? "사용함" : pct(p)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>,
    );
  }

  controls.push(
    <div key="odds" id="derby-odds" className={PANEL}>
      <div className={H}>
        <span>📊 배당판 — 이번 구간 / 전체 경주</span>
        <span className="font-normal text-white/50">순위 순</span>
      </div>
      <div className="flex flex-col gap-1">
        {order.map((c, rank) => {
          const i = CAMEL_IDS.indexOf(c);
          const top = state.tickets[c][0];
          const ev = top !== undefined ? legBetEv(odds, c, top, state.weather === "festival") : null;
          const pos = locate(state.spaces, c).space;
          return (
            <div key={c} className="flex items-center gap-1.5 rounded-lg bg-black/25 px-1.5 py-1 text-[11px]">
              <span className="w-4 text-center font-black text-white/60">{rank + 1}</span>
              <CamelChip camel={c} />
              <span className="w-8 shrink-0 text-[10px] text-white/50 tabular-nums">{pos > TRACK ? "🏁" : `${pos}칸`}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="relative h-2.5 overflow-hidden rounded-full bg-white/10" title="이번 구간 1등 확률">
                  <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: pct(odds.first[i]), background: CAMELS[c].color }} />
                </div>
                <div className="flex justify-between text-[9.5px] text-white/60 tabular-nums">
                  <span>
                    1등 <b className="text-white">{pct(odds.first[i])}</b> · 2등 {pct(odds.second[i])}
                  </span>
                  <span>
                    🏆{pct(race.win[i])} 💀{pct(race.lose[i])}
                  </span>
                </div>
              </div>
              <button
                disabled={!isMyTurn || top === undefined}
                onClick={() => legBet(c)}
                className={`flex w-[58px] shrink-0 flex-col items-center rounded-lg border px-1 py-0.5 leading-tight ${isMyTurn && top !== undefined ? "border-amber-300/70 bg-amber-300/15 hover:bg-amber-300/30" : "border-white/10 opacity-60"}`}
                title={top === undefined ? "이번 구간 표 매진" : `1등이면 ${top}, 2등이면 +${LEG_SECOND}, 아니면 −1`}
              >
                <span className="text-xs font-black">{top === undefined ? "매진" : `🎫${top}`}</span>
                {ev !== null && <span className={`text-[9px] tabular-nums ${ev >= 0 ? "text-emerald-300" : "text-rose-300"}`}>기대 {ev >= 0 ? "+" : ""}{ev.toFixed(1)}</span>}
              </button>
            </div>
          );
        })}
      </div>
      <p className="mt-1 text-[10px] text-white/45">
        막대 = 이번 구간 1등 확률(남은 주사위 경우의 수를 전부 계산) · 🏆/💀 = 전체 경주 우승/꼴찌 확률(모의 경주 500번). 🎫 버튼 = 맨 위 표 사기.
      </p>
    </div>,
  );

  if (board3d.view === "2d" || !wide) {
    controls.push(
      <div key="leg" className={PANEL}>
        <div className={H}>
          <span>
            🏺 {state.leg}구간 주사위 — 남은 {state.jar.length}개
          </span>
          <span className="font-normal text-indigo-200">
            {WEATHERS[state.weather].emoji} {WEATHERS[state.weather].rule}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {state.rolled.length === 0 && <span className="text-white/50">아직 아무 주사위도 안 나왔어요.</span>}
          {state.rolled.map((r, i) => (
            <span key={i} className="flex items-center gap-1 rounded-lg bg-black/30 px-1.5 py-1">
              <CamelChip camel={r.camel} size="sm" />
              <b className="text-sm">{r.face}</b>
            </span>
          ))}
          {state.jar.length > 0 && <span className="ml-auto text-white/50">항아리 속: {state.jar.map((c) => CAMELS[c].dot).join(" ")}</span>}
        </div>
      </div>,
    );
  }

  controls.push(
    <div key="players" className={PANEL}>
      <div className={H}>
        <span>💰 도박꾼들</span>
        <span className="font-normal text-white/50">🎫 이번 구간 표 · 🌴 타일 · 🏁 남은 최종 카드</span>
      </div>
      <div className="flex flex-col gap-1">
        {state.players.map((p, seat) => (
          <div key={seat} className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-[11px] ${seat === state.current && state.phase === "play" ? "bg-amber-300/15 ring-1 ring-amber-300/50" : "bg-black/25"}`}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }} />
            <span className={`w-20 truncate font-bold sm:w-28 ${seat === viewerSeat ? "text-amber-200" : ""}`}>
              <SeatName>{nameOf(seat)}</SeatName>
              {!connectedSeats.has(seat) && " 📴"}
            </span>
            <span className="w-10 shrink-0 font-black tabular-nums text-amber-200">💰{p.coins}</span>
            <div className="flex min-w-0 flex-1 flex-wrap gap-0.5">
              {p.legBets.map((b, i) => (
                <span key={i} className="rounded px-1 text-[10px] font-black" style={{ background: CAMELS[b.camel].color, color: CAMELS[b.camel].ink }}>
                  {b.value}
                </span>
              ))}
              {p.tile && (
                <span className="rounded bg-white/10 px-1 text-[10px]">
                  {TILE_SIDES[p.tile.side].emoji}
                  {p.tile.space}
                </span>
              )}
            </div>
            <span className="shrink-0 text-[10px] text-white/50">🏁{CAMEL_IDS.length - p.finalUsed.length}</span>
          </div>
        ))}
      </div>
      {me.finalUsed.length > 0 && <p className="mt-1 text-[10px] text-white/45">내가 쓴 최종 카드(나만 보여요): {me.finalUsed.map((c) => CAMELS[c].dot).join(" ")}</p>}
    </div>,
  );

  const fresh = [...state.log].reverse().slice(0, 8);
  controls.push(
    <div key="log" className={PANEL}>
      <div className={H}>📜 진행 기록</div>
      <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
        {fresh.map((e) => {
          const t = logText(e, nameOf);
          return t ? <li key={e.seq}>{t}</li> : null;
        })}
      </ul>
    </div>,
  );

  if (state.phase === "gameOver") {
    return (
      <div className="relative flex flex-col gap-2.5 rounded-3xl bg-gradient-to-b from-[#3b1d0e] via-[#24120a] to-[#120905] p-2 text-white sm:p-3">
        {header}
        {view3d}
        {board3d.view === "2d" && <Track2D state={state} targets={[]} onSpace={null} />}
        <FinalPanel state={state} nameOf={nameOf} viewerSeat={viewerSeat} onGameEnd={onGameEnd} />
      </div>
    );
  }

  const track = board3d.view === "3d" ? view3d : <Track2D state={state} targets={targets} onSpace={isMyTurn && mode === "tile" ? placeTile : null} />;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#3b1d0e] via-[#24120a] to-[#120905] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={isMyTurn} />
      {header}
      {wide && board3d.view === "3d" ? (
        <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)] gap-2.5">
          <div className="flex min-h-[420px] flex-col">{track}</div>
          <div className="flex max-h-[calc(100svh-140px)] flex-col gap-2.5 overflow-y-auto pr-1">{controls}</div>
        </div>
      ) : (
        <>
          {track}
          {controls}
        </>
      )}
      {showLeg && state.lastLeg && <LegResult state={state} nameOf={nameOf} viewerSeat={viewerSeat} onClose={() => setLegSeen(state.lastLeg!.leg)} />}
    </div>
  );
}

function ActionButton({ icon, title, sub, onClick, disabled, active = false }: { icon: string; title: string; sub: string; onClick: () => void; disabled: boolean; active?: boolean }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`flex flex-col items-center gap-0.5 rounded-xl border px-1.5 py-2 text-center transition ${
        disabled ? "border-white/5 bg-white/[0.03] opacity-45" : active ? "border-amber-300 bg-amber-300/25" : "border-amber-300/40 bg-amber-300/10 hover:bg-amber-300/25"
      }`}
    >
      <span className="text-xl leading-none">{icon}</span>
      <span className="text-xs font-black">{title}</span>
      <span className="text-[10px] leading-tight text-white/60">{sub}</span>
    </button>
  );
}

/**
 * The 2D track: a snake of 2 × 8 spaces — 1-8 left→right on top, 9-16
 * right→left below, the finish pen at the bottom-left. Each space shows its
 * camel stack (top of the stack drawn on top) and any desert tile.
 */
function Track2D({ state, targets, onSpace }: { state: DerbyState; targets: number[]; onSpace: ((sp: number) => void) | null }) {
  const tiles = new Map(state.players.flatMap((p, seat) => (p.tile ? [[p.tile.space, { side: p.tile.side, seat }] as const] : [])));
  const moved = new Set(state.lastMove?.group ?? []);
  // past the line, leader first
  const finished = raceOrder(state.spaces).filter((c) => locate(state.spaces, c).space > TRACK);
  const cell = (sp: number) => {
    const stack = state.spaces[sp];
    const tile = tiles.get(sp);
    const can = targets.includes(sp);
    return (
      <button
        key={sp}
        disabled={!can || !onSpace}
        onClick={() => onSpace?.(sp)}
        className={`relative flex min-h-[78px] flex-col items-center justify-end gap-px rounded-lg border px-0.5 pb-1 pt-3.5 ${can ? "animate-pulse border-amber-300 bg-amber-300/20" : sp % 2 ? "border-amber-900/50 bg-[#e3b878]/25" : "border-amber-900/50 bg-[#d6a462]/20"}`}
        aria-label={`${sp}칸`}
      >
        <span className="absolute left-1 top-0.5 text-[9px] font-black text-amber-100/70">{sp}</span>
        {tile && (
          <span className="absolute right-0.5 top-0 text-sm" title={`${TILE_SIDES[tile.side].name} (${tile.seat + 1}번)`} style={{ textShadow: `0 0 6px ${SEAT_COLORS[tile.seat % SEAT_COLORS.length]}` }}>
            {TILE_SIDES[tile.side].emoji}
          </span>
        )}
        {[...stack].reverse().map((c) => (
          <span key={c} className={`w-full rounded-[4px] text-center text-[9px] font-black leading-[12px] ${moved.has(c) ? "ring-1 ring-white" : ""}`} style={{ background: CAMELS[c].color, color: CAMELS[c].ink, boxShadow: `inset 0 -2px 0 ${CAMELS[c].dark}` }}>
            {CAMELS[c].name.slice(0, 2)}
          </span>
        ))}
      </button>
    );
  };
  return (
    <div className="rounded-2xl border border-amber-900/60 bg-gradient-to-b from-[#7c4a24] to-[#4a2a12] p-1.5">
      <div className="grid grid-cols-9 gap-1">
        <div className="flex items-center justify-center rounded-lg bg-black/25 text-center text-[10px] font-black leading-tight text-amber-100/80">
          출발
          <br />▶
        </div>
        {Array.from({ length: 8 }, (_, i) => cell(i + 1))}
        <div className="flex min-h-[78px] flex-col items-center justify-end gap-px rounded-lg border border-dashed border-amber-200/60 bg-black/30 px-0.5 pb-1 pt-3.5">
          <span className="mb-auto text-[9px] font-black text-amber-100">🏁결승</span>
          {finished.map((c) => (
            <span key={c} className="w-full rounded-[4px] text-center text-[9px] font-black leading-[12px]" style={{ background: CAMELS[c].color, color: CAMELS[c].ink }}>
              {CAMELS[c].name.slice(0, 2)}
            </span>
          ))}
        </div>
        {Array.from({ length: 8 }, (_, i) => cell(TRACK - i))}
      </div>
      <p className="mt-1 text-center text-[10px] text-amber-100/60">윗줄 1→8, 아랫줄 9→16(오른쪽에서 왼쪽) · 같은 칸에선 위에 그려진 낙타가 앞선 순위</p>
    </div>
  );
}

function LegResult({ state, nameOf, viewerSeat, onClose }: { state: DerbyState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onClose: () => void }) {
  const leg = state.lastLeg!;
  return (
    <div className="absolute inset-x-2 top-14 z-30 rounded-2xl border border-amber-300/60 bg-[#2a160a]/95 p-3 shadow-2xl backdrop-blur sm:inset-x-8">
      <div className="mb-2 flex items-center justify-between text-sm font-black text-amber-100">
        <span>
          🏁 {leg.leg}구간 정산 {WEATHERS[leg.weather].emoji}
        </span>
        <button onClick={onClose} className="rounded-full bg-black/40 px-2 py-0.5 text-[11px]">
          닫기 ✕
        </button>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-1 text-[11px]">
        {leg.order.map((c, i) => (
          <span key={c} className="flex items-center gap-0.5">
            <b className="text-white/60">{i + 1}</b>
            <CamelChip camel={c} size={i < 2 ? "md" : "sm"} />
          </span>
        ))}
      </div>
      <div className="flex flex-col gap-0.5 text-[11px]">
        {state.players.map((_, seat) => {
          const lines = leg.lines.filter((l) => l.seat === seat);
          const sum = lines.reduce((a, l) => a + l.delta, 0);
          return (
            <div key={seat} className={`flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 ${seat === viewerSeat ? "bg-amber-300/15" : "bg-black/25"}`}>
              <span className="w-20 truncate font-bold"><SeatName>{nameOf(seat)}</SeatName></span>
              <div className="flex min-w-0 flex-1 flex-wrap gap-0.5">
                {lines.length === 0 && <span className="text-white/40">표 없음</span>}
                {lines.map((l, i) => (
                  <span key={i} className="rounded px-1 text-[10px] font-bold" style={{ background: CAMELS[l.camel].color, color: CAMELS[l.camel].ink }}>
                    {l.value}→{signed(l.delta)}
                  </span>
                ))}
              </div>
              <span className={`w-10 text-right font-black tabular-nums ${sum > 0 ? "text-emerald-300" : sum < 0 ? "text-rose-300" : "text-white/50"}`}>{signed(sum)}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-1.5 text-[10px] text-white/50">표·타일은 모두 돌아오고, 다음 구간 날씨: {WEATHERS[state.weather].emoji} {WEATHERS[state.weather].name}</p>
    </div>
  );
}

function FinalPanel({ state, nameOf, viewerSeat, onGameEnd }: { state: DerbyState; nameOf: (s: SeatIndex) => string; viewerSeat: SeatIndex; onGameEnd: () => void }) {
  const ranks = computeRankings(state);
  const fin = state.final!;
  const winner = fin.order[0];
  const loser = fin.order[fin.order.length - 1];
  const pileRows = (kind: Pile) => fin.lines.filter((l) => l.pile === kind);
  return (
    <div className={`${PANEL} border-amber-300/50`}>
      <div className={H}>🏆 경주 끝 — 최종 결과</div>
      <div className="mb-2 flex flex-wrap items-center gap-1 text-[11px]">
        {fin.order.map((c, i) => (
          <span key={c} className="flex items-center gap-0.5">
            <b className="text-white/60">{i === 0 ? "🥇" : i === fin.order.length - 1 ? "💀" : i + 1}</b>
            <CamelChip camel={c} />
          </span>
        ))}
      </div>
      {state.lastLeg && (
        <p className="mb-1 text-[11px] text-white/70">
          마지막 {state.lastLeg.leg}구간 정산: {state.players.map((_, seat) => {
            const s = state.lastLeg!.lines.filter((l) => l.seat === seat).reduce((a, l) => a + l.delta, 0);
            return s ? `${nameOf(seat)} ${signed(s)}` : null;
          }).filter(Boolean).join(" · ") || "표 없음"}
        </p>
      )}
      <div className="mb-2 grid gap-1.5 sm:grid-cols-2">
        {(["win", "lose"] as const).map((kind) => (
          <div key={kind} className="rounded-xl bg-black/25 p-1.5 text-[11px]">
            <div className="mb-1 font-bold">
              {PILES[kind].emoji} {PILES[kind].name} 더미 공개 — 정답 <CamelChip camel={kind === "win" ? winner : loser} />
            </div>
            {pileRows(kind).length === 0 && <span className="text-white/40">아무도 걸지 않았어요</span>}
            {pileRows(kind).map((l, i) => (
              <div key={i} className="flex items-center gap-1">
                <span className="w-4 text-white/50">{l.value}.</span>
                <span className="w-20 truncate"><SeatName>{nameOf(l.seat)}</SeatName></span>
                <CamelChip camel={l.camel} size="sm" />
                <span className={`ml-auto font-black ${l.delta > 0 ? "text-emerald-300" : "text-rose-300"}`}>{signed(l.delta)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        {ranks.map((r) => (
          <div key={r.seat} className={`flex items-center justify-between rounded-xl px-2 py-1.5 text-sm font-bold ${r.seat === viewerSeat ? "bg-amber-300/20" : "bg-black/25"}`}>
            <span className="truncate">
              {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} {nameOf(r.seat)}
            </span>
            <span className="tabular-nums text-amber-200">💰 {r.coins}</span>
          </div>
        ))}
      </div>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
