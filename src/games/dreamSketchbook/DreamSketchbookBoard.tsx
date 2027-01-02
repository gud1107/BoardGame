"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import CardArt from "./CardArt";
import { CLUE_MAX, cardTitle, clueKnownToBots, clueProblem, normalizeClue } from "./cards";
import {
  ALL_OR_NONE_POINTS,
  DECOY_VOTE_POINTS,
  FINDER_POINTS,
  TELLER_POINTS,
  computeRankings,
  othersOf,
  pendingSeats,
  picksPerPlayer,
  type EngineAction,
  type GameState,
  type RoundResult,
  type Seat,
} from "./engine";
import { dreamIntensity, dreamSoundCues, getDreamSketchbookSound } from "./dreamSketchbookSound";

export interface DreamSketchbookBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  /** seats a bot plays (to tell the teller whether bot players know the words) */
  botSeats: ReadonlySet<Seat>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number on every chip, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#BBBBBB"];

const PANEL = "rounded-2xl border border-white/10 bg-[#141233]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-indigo-100/80";
const BTN = "h-11 rounded-xl px-3 text-sm font-black transition active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100";

/** reveal pacing (all inside the engine's reveal window) */
const FLIP_START_MS = 450;
const FLIP_GAP_MS = 300;
const VOTE_GAP_MS = 200;

const OUTCOME_TEXT: Record<RoundResult["outcome"], { icon: string; title: string; line: string }> = {
  split: { icon: "✨", title: "몇 명만 찾았어요!", line: `이야기꾼 +${TELLER_POINTS} · 찾은 사람 +${FINDER_POINTS}` },
  all: { icon: "🙈", title: "모두 찾았어요 — 너무 쉬웠나 봐요", line: `이야기꾼 0 · 나머지 모두 +${ALL_OR_NONE_POINTS}` },
  none: { icon: "🌫", title: "아무도 못 찾았어요 — 너무 어려웠나 봐요", line: `이야기꾼 0 · 나머지 모두 +${ALL_OR_NONE_POINTS}` },
  novote: { icon: "💤", title: "아무도 투표하지 않았어요", line: "이번 라운드는 점수 없음" },
};

function SeatDot({ seat, size = 5 }: { seat: Seat; size?: 4 | 5 | 6 }) {
  const cls = size === 6 ? "h-6 w-6 text-xs" : size === 4 ? "h-4 w-4 text-[9px]" : "h-5 w-5 text-[11px]";
  return (
    <b className={`inline-flex shrink-0 items-center justify-center rounded-full font-black text-slate-900 ${cls}`} style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

// ───────────────────────── card tile ─────────────────────────

interface TileProps {
  id: number;
  /** table number badge (1-based) */
  num?: number;
  selected?: boolean;
  disabled?: boolean;
  /** text badge top-left: "내 카드" / "🌙 이야기꾼" / owner */
  badge?: ReactNode;
  glow?: boolean;
  dim?: boolean;
  /** vote dots under the card (seats) */
  voters?: Seat[];
  onPick?: () => void;
  onZoom: () => void;
  label: string;
}

function CardTile({ id, num, selected, disabled, badge, glow, dim, voters, onPick, onZoom, label }: TileProps) {
  return (
    <div className={`relative transition ${dim ? "opacity-45" : ""}`}>
      <button
        type="button"
        onClick={onPick}
        disabled={disabled || !onPick}
        aria-pressed={onPick ? !!selected : undefined}
        aria-label={label}
        className={`block w-full overflow-hidden rounded-xl border-2 bg-black/40 shadow-md transition ${
          selected ? "-translate-y-1 border-amber-300 ring-2 ring-amber-300/70" : glow ? "border-amber-200 ds-glow" : "border-white/15"
        } ${onPick && !disabled ? "cursor-pointer hover:border-white/50" : "cursor-default"}`}
      >
        <CardArt id={id} />
      </button>
      {num !== undefined && (
        <span className="pointer-events-none absolute left-1 top-1 rounded-full bg-black/75 px-2 text-sm font-black tabular-nums text-white ring-1 ring-white/40">{num}</span>
      )}
      {badge && <span className="pointer-events-none absolute bottom-1 left-1 max-w-[75%] truncate rounded-md bg-black/80 px-1 py-0.5 text-[10px] font-bold text-white ds-pop">{badge}</span>}
      {selected && <span className="pointer-events-none absolute bottom-1 right-1 rounded-full bg-amber-300 px-1.5 text-xs font-black text-slate-900">✓</span>}
      <button
        type="button"
        onClick={onZoom}
        aria-label={`${label} 크게 보기`}
        className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1 text-base"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 ring-1 ring-white/30">🔍</span>
      </button>
      {voters && voters.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-7 flex flex-wrap justify-center gap-0.5" aria-label={`표 ${voters.length}개`}>
          {voters.map((s, i) => (
            <span key={s} className="ds-drop" style={{ animationDelay: `${i * 60}ms` }}>
              <SeatDot seat={s} size={5} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function ZoomOverlay({ id, onClose }: { id: number; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="카드 크게 보기" onClick={onClose}>
      <div className="flex max-h-full w-full max-w-sm flex-col items-center gap-2" onClick={(e) => e.stopPropagation()}>
        <div className="w-full overflow-hidden rounded-2xl border-2 border-white/30 shadow-2xl ds-zoom" style={{ maxWidth: "min(24rem, calc((100vh - 8rem) * 0.75))" }}>
          <CardArt id={id} grain />
        </div>
        <p className="rounded-full bg-black/60 px-3 py-1 text-center text-xs text-white/75">🏷 {cardTitle(id)}</p>
        <button type="button" onClick={onClose} className={`${BTN} w-40 bg-white/15 text-white hover:bg-white/25`}>
          닫기
        </button>
      </div>
    </div>
  );
}

// ───────────────────────── board ─────────────────────────

export default function DreamSketchbookBoard({ state: v, viewerSeat: me, names, botSeats, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: DreamSketchbookBoardProps) {
  const sound = getDreamSketchbookSound;
  useSoundCues(v, sound, dreamSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", dreamIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const short = (seat: Seat) => (seat === me ? "나" : nameOf(seat));
  const ended = v.phase === "ended";
  const isTeller = v.teller === me;
  const pending = pendingSeats(v);
  const myTurn = !ended && v.phase !== "reveal" && pending.includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const myHand = v.hands[me] ?? [];
  const k = picksPerPlayer(v.seatCount);

  // my-turn chime + last-5-s tick
  const turnRef = useRef(-1);
  useEffect(() => {
    if (myTurn && turnRef.current !== v.step) {
      turnRef.current = v.step;
      sound().play("myTurn");
    }
  }, [myTurn, v.step, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound]);

  // victory / defeat for this viewer
  const endRef = useRef(false);
  useEffect(() => {
    if (!ended || endRef.current) return;
    endRef.current = true;
    const rank = computeRankings(v).find((r) => r.seat === me)?.rank ?? 99;
    sound().play(rank === 1 ? "victory" : "defeat");
  }, [ended, v, me, sound]);

  // ── selection (cards in hand or on the table), reset every phase ──
  const [sel, setSel] = useState<{ step: number; cards: number[] }>({ step: -1, cards: [] });
  const picked = sel.step === v.step ? sel.cards : [];
  const setPicked = (cards: number[]) => setSel({ step: v.step, cards });
  const [zoom, setZoom] = useState<number | null>(null);
  const openZoom = (id: number) => {
    sound().play("zoom");
    setZoom(id);
  };

  function toggleHand(card: number, max: number) {
    if (picked.includes(card)) {
      sound().play("deselect");
      setPicked(picked.filter((c) => c !== card));
      return;
    }
    sound().play("select");
    setPicked(max === 1 ? [card] : [...picked, card].slice(-max));
  }

  const canSwap = (v.swapsLeft[me] ?? 0) > 0 && ((v.phase === "story" && isTeller) || (v.phase === "pick" && !isTeller && v.submissions[me] === null));
  function swap() {
    const card = picked[picked.length - 1];
    if (!canSwap || card === undefined) {
      sound().play("invalid");
      return;
    }
    sound().play("swap");
    setPicked(picked.filter((c) => c !== card));
    onAction({ type: "SWAP", seat: me, step: v.step, card });
  }

  // ── reveal timeline: owners flip one by one → votes land → teller card glows → outcome ──
  const reveal = v.phase === "reveal" && v.last ? v.last : null;
  const revealKey = reveal ? reveal.round : -1;
  // a reveal already on screen when this board mounted (refresh / rejoin) shows in full at once
  const [mountReveal] = useState(revealKey);
  const [shown, setShown] = useState<{ key: number; step: number }>({ key: revealKey, step: 999 });
  if (shown.key !== revealKey) setShown({ key: revealKey, step: revealKey >= 0 ? 0 : 999 });
  useEffect(() => {
    if (revealKey < 0 || revealKey === mountReveal || !v.last) return;
    const r = v.last;
    const n = r.table.length;
    const ids: number[] = [];
    const at = (ms: number, fn: () => void) => ids.push(window.setTimeout(fn, ms));
    for (let i = 0; i < n; i++) {
      at(FLIP_START_MS + i * FLIP_GAP_MS, () => {
        setShown({ key: revealKey, step: 1 + i });
        sound().play("flip", i);
      });
    }
    const votedCards = r.table.filter((t) => r.votes.some((x) => x === t.card));
    let t = FLIP_START_MS + n * FLIP_GAP_MS + 250;
    at(t, () => setShown({ key: revealKey, step: 100 }));
    votedCards.forEach((tc, i) => {
      const count = r.votes.filter((x) => x === tc.card).length;
      at(t + i * VOTE_GAP_MS, () => {
        sound().play("voteLand", count);
        if (tc.owner !== r.teller && tc.owner >= 0) window.setTimeout(() => sound().play("decoyHit"), 120);
      });
    });
    t += votedCards.length * VOTE_GAP_MS + 300;
    at(t, () => {
      setShown({ key: revealKey, step: 200 });
      sound().play("tellerGlow");
    });
    t += 750;
    at(t, () => {
      setShown({ key: revealKey, step: 300 });
      sound().play(r.outcome === "split" ? "split" : r.outcome === "novote" ? "timeout" : "allNone");
    });
    t += 550;
    at(t, () => {
      setShown({ key: revealKey, step: 999 });
      const mine = me >= 0 ? (r.gained[me] ?? 0) : 0;
      sound().play("points", mine);
    });
    return () => ids.forEach((id) => window.clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timeline per revealed round
  }, [revealKey]);
  const rstep = shown.key === revealKey ? shown.step : 999;

  // ── what the table shows ──
  const tableCards = reveal ? reveal.table.map((t) => t.card) : v.table;
  const ownerOf = (card: number): Seat | null => (reveal ? (reveal.table.find((t) => t.card === card)?.owner ?? null) : null);
  const mySubmitted = v.submissions[me] ?? null;
  const myVote = v.votes[me] ?? null;
  const canVote = v.phase === "vote" && !isTeller && myVote === null;

  function submitPick() {
    if (picked.length !== k) {
      sound().play("invalid");
      return;
    }
    sound().play("submit");
    onAction({ type: "PICK", seat: me, step: v.step, cards: picked });
  }
  function submitVote() {
    const card = picked[0];
    if (!canVote || card === undefined || (mySubmitted ?? []).includes(card)) {
      sound().play("invalid");
      return;
    }
    sound().play("vote");
    onAction({ type: "VOTE", seat: me, step: v.step, card });
  }

  const others = othersOf(v);
  const doneCount = v.phase === "pick" ? others.filter((s) => v.submissions[s] !== null).length : v.phase === "vote" ? others.filter((s) => v.votes[s] !== null).length : 0;

  return (
    <div className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#1d1a4a] via-[#120f2e] to-[#07061a] p-2 text-white sm:p-3">
      <MyTurnOverlay
        isMyTurn={myTurn}
        sound={false}
        label={v.phase === "story" ? "🌙 이야기꾼 차례!" : v.phase === "pick" ? "🖌 덧칠할 카드를 내요!" : "🔎 이야기꾼 카드를 찾아요!"}
      />
      <style>{`
        @keyframes ds-pop{0%{transform:scale(.4);opacity:0}60%{transform:scale(1.15)}100%{transform:scale(1);opacity:1}}
        @keyframes ds-drop{0%{transform:translateY(-26px);opacity:0}70%{transform:translateY(2px);opacity:1}100%{transform:translateY(0)}}
        @keyframes ds-glow{0%,100%{box-shadow:0 0 10px 2px rgba(253,230,138,.55)}50%{box-shadow:0 0 26px 8px rgba(253,230,138,.95)}}
        @keyframes ds-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
        @keyframes ds-zoom{0%{transform:scale(.8);opacity:0}100%{transform:scale(1);opacity:1}}
        @keyframes ds-twinkle{0%,100%{opacity:.25}50%{opacity:.9}}
        @keyframes ds-float{0%{transform:translateY(8px) scale(.6);opacity:0}30%{transform:translateY(0) scale(1.2);opacity:1}100%{transform:translateY(-14px) scale(1);opacity:0}}
        .ds-pop{animation:ds-pop .35s ease-out both}
        .ds-drop{display:inline-flex;animation:ds-drop .4s ease-out both}
        .ds-glow{animation:ds-glow 1.4s ease-in-out infinite}
        .ds-in{animation:ds-in .35s ease-out both}
        .ds-zoom{animation:ds-zoom .22s ease-out both}
        .ds-twinkle{animation:ds-twinkle 3s ease-in-out infinite}
        .ds-float{animation:ds-float 1.6s ease-out both}
        html[data-reduce-motion] :is(.ds-pop,.ds-drop,.ds-glow,.ds-in,.ds-zoom,.ds-twinkle,.ds-float){animation:none!important}
        @media (prefers-reduced-motion: reduce){:is(.ds-pop,.ds-drop,.ds-glow,.ds-in,.ds-zoom,.ds-twinkle,.ds-float){animation:none!important}}
      `}</style>
      {/* starry backdrop */}
      <div className="pointer-events-none absolute inset-0 opacity-60" aria-hidden>
        {[8, 23, 41, 57, 72, 88, 15, 64, 33, 95].map((x, i) => (
          <span key={i} className="ds-twinkle absolute h-1 w-1 rounded-full bg-white" style={{ left: `${x}%`, top: `${(i * 37) % 90 + 3}%`, animationDelay: `${i * 0.4}s` }} />
        ))}
      </div>

      {/* header */}
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🎴</span>
          꿈결 화첩
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">{ended ? "화첩을 덮었어요" : `라운드 ${v.round + 1}/${v.totalRounds}`}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && v.phase !== "reveal" && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myTurn ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="🎴" label="Moonlit Sketchbook" preview="tell" />
          <button data-bar-dup="rules" onClick={onRulebook} className="h-8 rounded-full border border-white/15 px-2.5 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* scoreboard */}
      <div className="relative flex flex-wrap gap-1" aria-label="점수판">
        {Array.from({ length: v.seatCount }, (_, seat) => {
          const role =
            ended ? "" : seat === v.teller ? "🌙" : v.phase === "pick" ? (v.submissions[seat] !== null ? "✅" : "🖌") : v.phase === "vote" ? (v.votes[seat] !== null ? "✅" : "🔎") : "";
          const gain = reveal && rstep >= 999 ? (reveal.gained[seat] ?? 0) : 0;
          return (
            <span
              key={seat}
              className={`relative flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] ${seat === me ? "border-amber-300/60 bg-amber-400/15" : "border-white/10 bg-black/30"}`}
              title={`${nameOf(seat)} · ${v.scores[seat]}점${seat === v.teller ? " · 이번 이야기꾼" : ""}`}
            >
              <SeatDot seat={seat} />
              <span className="max-w-20 truncate">{short(seat)}</span>
              <b className="tabular-nums text-amber-200">{v.scores[seat]}</b>
              {role && <span aria-label={role === "🌙" ? "이야기꾼" : role === "✅" ? "완료" : "고르는 중"}>{role}</span>}
              {!ended && (v.swapsLeft[seat] ?? 0) > 0 && <span className="text-[9px] text-white/50" title="꿈 바꾸기 남은 수">🔄{v.swapsLeft[seat]}</span>}
              {gain > 0 && <span className="ds-float absolute -top-3 right-0 text-xs font-black text-amber-300">+{gain}</span>}
            </span>
          );
        })}
      </div>

      {v.round === 0 && v.phase !== "reveal" && !ended && <CoachCard />}

      {/* story strip: teller + clue */}
      {!ended && (
        <div className={`${PANEL} relative flex flex-wrap items-center gap-2`}>
          <span className="flex items-center gap-1 text-xs text-white/70">
            <SeatDot seat={v.teller} /> 🌙 이야기꾼 <b className="text-white">{short(v.teller)}</b>
          </span>
          {v.clue !== null && v.phase !== "story" ? (
            <span className="ds-in ml-auto flex min-w-0 items-center gap-1.5 rounded-xl border border-amber-300/50 bg-amber-400/15 px-3 py-1 text-base font-black text-amber-50">
              “{v.clue}”{v.autoClue && <span className="text-[10px] font-semibold text-white/55">(자동 이야기)</span>}
            </span>
          ) : (
            <span className="ml-auto text-xs text-white/50">{isTeller ? "카드를 고르고 한 줄 이야기를 써 주세요" : "이야기를 고르는 중… 🌙"}</span>
          )}
        </div>
      )}

      {/* ── phase panels ── */}
      {!ended && v.phase === "story" && isTeller && (
        <StoryPanel
          hand={myHand}
          picked={picked[0] ?? null}
          onPick={(c) => toggleHand(c, 1)}
          onZoom={openZoom}
          swapsLeft={v.swapsLeft[me] ?? 0}
          onSwap={swap}
          hasBots={others.some((s) => botSeats.has(s))}
          onTell={(card, clue) => {
            onAction({ type: "TELL", seat: me, step: v.step, card, clue });
          }}
          onInvalid={() => sound().play("invalid")}
          onKey={() => sound().play("key")}
        />
      )}

      {!ended && v.phase === "pick" && !isTeller && mySubmitted === null && (
        <div className={`${PANEL} border-amber-300/30`}>
          <div className={H}>
            <span>🖌 이야기에 어울리는 내 카드 {k}장을 골라 내세요</span>
            <span className="tabular-nums text-amber-200">
              {picked.length}/{k}
            </span>
          </div>
          <HandGrid hand={myHand} picked={picked} onPick={(c) => toggleHand(c, k)} onZoom={openZoom} />
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={swap} disabled={!canSwap || picked.length === 0} className={`${BTN} shrink-0 border border-white/20 bg-white/5 text-xs text-white`} title="고른 카드를 버리고 새로 1장 뽑아요">
              🔄 바꾸기 ({v.swapsLeft[me] ?? 0})
            </button>
            <button type="button" onClick={submitPick} disabled={picked.length !== k} className={`${BTN} flex-1 bg-amber-400 text-slate-900 hover:bg-amber-300`}>
              🖌 {k === 2 ? "2장 " : ""}덧칠해서 내기
            </button>
          </div>
        </div>
      )}

      {!ended && (v.phase === "story" || v.phase === "pick") && (isTeller ? v.phase === "pick" : v.phase === "story" || mySubmitted !== null) && (
        <div className={`${PANEL} text-center text-sm text-white/75`}>
          {v.phase === "story" ? (
            <>
              <SeatDot seat={v.teller} /> <b>{nameOf(v.teller)}</b>이(가) 카드를 고르고 이야기를 쓰는 중… ✍️
            </>
          ) : isTeller ? (
            <>
              🌙 다른 사람들이 덧칠할 카드를 고르는 중… <b className="tabular-nums text-amber-200">({doneCount}/{others.length})</b>
            </>
          ) : (
            <>
              ✅ 냈어요 — 다른 사람을 기다리는 중 <b className="tabular-nums text-amber-200">({doneCount}/{others.length})</b>
            </>
          )}
          {isTeller && v.tellerCard !== null && (
            <div className="mx-auto mt-2 w-24">
              <CardTile id={v.tellerCard} badge="🌙 내 이야기" onZoom={() => openZoom(v.tellerCard!)} label="내가 고른 이야기 카드" />
            </div>
          )}
          {!isTeller && mySubmitted && mySubmitted.length > 0 && (
            <div className="mx-auto mt-2 flex justify-center gap-2">
              {mySubmitted.map((c) => (
                <div key={c} className="w-24">
                  <CardTile id={c} badge="내 카드" onZoom={() => openZoom(c)} label="내가 낸 카드" />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* the table (vote + reveal) */}
      {!ended && (v.phase === "vote" || reveal) && tableCards.length > 0 && (
        <div className={`${PANEL} ${canVote ? "border-amber-300/40" : ""}`}>
          <div className={H}>
            <span>
              {reveal
                ? rstep < 100
                  ? "✨ 카드 주인을 펼치는 중…"
                  : rstep < 200
                    ? "🗳 표가 내려앉아요…"
                    : "🌙 이야기꾼의 카드!"
                : canVote
                  ? "🔎 이야기꾼의 카드라고 생각하는 1장을 고르세요"
                  : isTeller
                    ? `🌙 모두 내 카드를 찾는 중… (${doneCount}/${others.length})`
                    : `✅ 투표했어요 — 기다리는 중 (${doneCount}/${others.length})`}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {tableCards.map((card, i) => {
              const mine = isTeller ? card === v.tellerCard : (mySubmitted ?? []).includes(card);
              const owner = ownerOf(card);
              const flipped = reveal && owner !== null && rstep >= 1 + i;
              const isTellerCard = reveal ? card === reveal.tellerCard : false;
              const voters = reveal && rstep >= 100 ? reveal.votes.map((x, s) => (x === card ? s : -1)).filter((s) => s >= 0) : undefined;
              const badge = flipped && owner! < 0 ? (
                "🌫 꿈 더미"
              ) : flipped ? (
                <span className="flex items-center gap-0.5">
                  <SeatDot seat={owner!} size={4} />
                  {owner === reveal!.teller ? "🌙" : ""} {short(owner!)}
                </span>
              ) : mine ? (
                isTeller ? "🌙 내 카드" : "내 카드"
              ) : myVote === card ? (
                "🗳 내 표"
              ) : undefined;
              return (
                <CardTile
                  key={card}
                  id={card}
                  num={i + 1}
                  badge={badge}
                  selected={canVote && picked[0] === card}
                  disabled={canVote && mine}
                  dim={(canVote && mine) || (reveal !== null && rstep >= 200 && !isTellerCard)}
                  glow={reveal !== null && rstep >= 200 && isTellerCard}
                  voters={voters}
                  onPick={
                    canVote && !mine
                      ? () => {
                          sound().play("select");
                          setPicked([card]);
                        }
                      : undefined
                  }
                  onZoom={() => openZoom(card)}
                  label={`${i + 1}번 카드${mine ? " (내 카드)" : ""}`}
                />
              );
            })}
          </div>
          {/* one fixed-height slot under the table: vote button → waiting → reveal result. The board's
              height stays put from vote to reveal, so the fullscreen fit-to-height zoom doesn't jump mid-reveal. */}
          <div className="mt-2 flex min-h-[6.5rem] flex-col justify-center">
            {canVote ? (
              <button type="button" onClick={submitVote} disabled={picked.length !== 1} className={`${BTN} w-full bg-amber-400 text-slate-900 hover:bg-amber-300`}>
                🔎 {picked.length === 1 ? `${tableCards.indexOf(picked[0]) + 1}번 카드에 투표` : "카드를 골라 주세요"}
              </button>
            ) : reveal && rstep >= 300 ? (
              <RevealPanel r={reveal} me={me} short={short} />
            ) : (
              <p className="text-center text-xs text-white/55">{reveal ? "✨ 하나씩 펼치는 중…" : isTeller ? "🌙 내 카드가 너무 쉽지도 어렵지도 않기를…" : "✅ 투표했어요 — 모두 투표하면 바로 펼쳐요"}</p>
            )}
          </div>
        </div>
      )}

      {/* my hand while waiting (story for non-tellers / vote / reveal) — read-only, to plan ahead */}
      {!ended && myHand.length > 0 && !(v.phase === "story" && isTeller) && !(v.phase === "pick" && !isTeller && mySubmitted === null) && (
        <details className={PANEL}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-xs font-bold text-indigo-100/80">
            <span>🃏 내 손패 ({myHand.length}장) 미리 보기</span>
            <span className="text-white/40">펼치기 ▾</span>
          </summary>
          <div className="mt-1.5">
            <HandGrid hand={myHand} picked={[]} onZoom={openZoom} />
          </div>
        </details>
      )}

      {ended && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} onZoom={openZoom} />}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 꿈 기록</div>
        <ul className="flex h-24 flex-col gap-0.5 overflow-y-auto text-[11px] text-white/75">
          {v.history.length === 0 && <li className="text-white/50">첫 이야기를 기다리고 있어요.</li>}
          {v.history.slice(0, 12).map((r) => {
            const o = OUTCOME_TEXT[r.outcome];
            return (
              <li key={r.round} className="flex flex-wrap items-center gap-1">
                <span className="tabular-nums text-white/45">R{r.round + 1}</span>
                <SeatDot seat={r.teller} size={4} />
                <b>{short(r.teller)}</b> “{r.clue}”{r.autoClue && <span className="text-white/45">(자동)</span>} → {o.icon} {r.outcome === "split" ? "몇 명만 찾음" : r.outcome === "all" ? "모두 찾음" : r.outcome === "none" ? "아무도 못 찾음" : "투표 없음"}
                {me >= 0 && <span className="tabular-nums text-amber-200">(나 +{r.gained[me] ?? 0})</span>}
              </li>
            );
          })}
        </ul>
      </div>

      {zoom !== null && <ZoomOverlay id={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

// ───────────────────────── panels ─────────────────────────

function HandGrid({ hand, picked, onPick, onZoom }: { hand: number[]; picked: number[]; onPick?: (c: number) => void; onZoom: (c: number) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
      {hand.map((c, i) => (
        <CardTile key={c} id={c} selected={picked.includes(c)} onPick={onPick ? () => onPick(c) : undefined} onZoom={() => onZoom(c)} label={`손패 ${i + 1}번째 카드`} />
      ))}
    </div>
  );
}

function StoryPanel({
  hand,
  picked,
  onPick,
  onZoom,
  swapsLeft,
  onSwap,
  hasBots,
  onTell,
  onInvalid,
  onKey,
}: {
  hand: number[];
  picked: number | null;
  onPick: (c: number) => void;
  onZoom: (c: number) => void;
  swapsLeft: number;
  onSwap: () => void;
  hasBots: boolean;
  onTell: (card: number, clue: string) => void;
  onInvalid: () => void;
  onKey: () => void;
}) {
  const [clue, setClue] = useState("");
  const problem = clue.trim() ? clueProblem(clue) : null;
  const known = clue.trim() && !problem ? clueKnownToBots(clue) : null;
  const ready = picked !== null && !!clue.trim() && !problem;
  const lastKey = useRef(0);
  function send() {
    if (!ready) {
      onInvalid();
      return;
    }
    onTell(picked!, normalizeClue(clue));
  }
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>
        <span>🌙 ① 이야기할 카드 1장을 고르세요</span>
        <span className="text-white/50">🔍로 크게 보기</span>
      </div>
      <HandGrid hand={hand} picked={picked === null ? [] : [picked]} onPick={onPick} onZoom={onZoom} />
      <div className={`${H} mt-2.5`}>
        <span>✍️ ② 한 줄 이야기 (1~{CLUE_MAX}자)</span>
        <span className="tabular-nums text-white/50">
          {clue.length}/{CLUE_MAX}
        </span>
      </div>
      <input
        value={clue}
        maxLength={CLUE_MAX}
        onChange={(e) => {
          setClue(e.target.value);
          const now = performance.now();
          if (now - lastKey.current > 60) {
            lastKey.current = now;
            onKey();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) send();
        }}
        placeholder="예) 잠 못 드는 밤 · 첫사랑 · 둥실둥실"
        aria-label="한 줄 이야기"
        className="h-11 w-full rounded-xl border border-white/20 bg-black/40 px-3 text-base text-white placeholder:text-white/35 focus:border-amber-300 focus:outline-none"
      />
      <p className="mt-1 min-h-4 text-[11px]" aria-live="polite">
        {problem ? (
          <span className="text-rose-300">⚠ {problem}</span>
        ) : known && hasBots ? (
          known === "exact" ? (
            <span className="text-emerald-300">🤖 봇도 아는 말이에요</span>
          ) : known === "partial" ? (
            <span className="text-sky-300">🤖 봇은 이 말을 일부만 알아요</span>
          ) : (
            <span className="text-amber-200">🤖 봇은 이 말을 몰라요 — 봇은 거의 아무 카드나 찍어요 (사람에게만 통하는 이야기)</span>
          )
        ) : (
          <span className="text-white/45">너무 뻔하면(모두 찾음) · 너무 어려우면(아무도 못 찾음) 이야기꾼은 0점!</span>
        )}
      </p>
      <div className="mt-1.5 flex gap-2">
        <button type="button" onClick={onSwap} disabled={swapsLeft <= 0 || picked === null} className={`${BTN} shrink-0 border border-white/20 bg-white/5 text-xs text-white`} title="고른 카드를 버리고 새로 1장 뽑아요">
          🔄 바꾸기 ({swapsLeft})
        </button>
        <button type="button" onClick={send} disabled={!ready} className={`${BTN} flex-1 bg-amber-400 text-slate-900 hover:bg-amber-300`}>
          📡 들려주기
        </button>
      </div>
    </div>
  );
}

function CoachCard() {
  return (
    <div className={`${PANEL} border-indigo-300/30 bg-indigo-500/10`}>
      <div className={H}>
        <span>🧭 처음이라면</span>
      </div>
      <ol className="list-decimal space-y-0.5 pl-4 text-[11px] text-white/80">
        <li>🌙 이야기꾼이 카드 1장을 몰래 고르고 한 줄 이야기를 들려줘요.</li>
        <li>🖌 나머지는 그 이야기에 어울리는 내 카드를 몰래 내요(3인전은 2장 + 덱의 🌫 꿈 더미 1장이 섞여요).</li>
        <li>🔎 섞인 카드 중 이야기꾼의 카드를 찾아 투표해요. 내 카드엔 투표 못 해요.</li>
        <li>
          ✨ 몇 명만 찾으면 이야기꾼·찾은 사람 +{TELLER_POINTS}. 모두/아무도 못 찾으면 이야기꾼 0, 나머지 +{ALL_OR_NONE_POINTS}. 내 카드가 받은 표당 +{DECOY_VOTE_POINTS}.
        </li>
      </ol>
    </div>
  );
}

function RevealPanel({ r, me, short }: { r: RoundResult; me: Seat; short: (s: Seat) => string }) {
  const o = OUTCOME_TEXT[r.outcome];
  const seats = r.gained.map((g, s) => ({ s, g })).sort((a, b) => b.g - a.g || a.s - b.s);
  const found = r.votes.map((x, s) => (x === r.tellerCard ? s : -1)).filter((s) => s >= 0);
  const mine = me >= 0 ? (r.gained[me] ?? 0) : null;
  return (
    <div className={`ds-in rounded-xl border px-2 py-1.5 ${r.outcome === "split" ? "border-amber-300/60 bg-amber-400/10" : "border-white/20 bg-black/25"}`} role="status">
      <div className="text-center">
        <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-sm font-black">
          <span className="ds-pop text-lg">{o.icon}</span>
          {o.title}
          {mine !== null && <span className="text-amber-200">· 나 +{mine}</span>}
        </div>
        <p className="text-[10px] text-white/60">
          {o.line}
          {r.autoClue && r.outcome === "split" ? " (자동 이야기라 이야기꾼은 0점)" : ""}
        </p>
      </div>
      <div className="mt-1 flex flex-wrap justify-center gap-1">
        {seats.map(({ s, g }) => (
          <span key={s} className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] ${s === me ? "bg-amber-400/20" : "bg-black/30"}`}>
            <SeatDot seat={s} size={4} />
            {short(s)}
            {s === r.teller && "🌙"}
            {found.includes(s) && <span title="찾음">🔎</span>}
            <b className="tabular-nums text-amber-200">+{g}</b>
            {r.decoyVotes[s] > 0 && <span className="text-[10px] text-white/55">(표 {r.decoyVotes[s]})</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd, onZoom }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void; onZoom: (c: number) => void }) {
  const ranks = computeRankings(v);
  const myRank = ranks.find((r) => r.seat === me)?.rank ?? 0;
  const gallery = [...v.history].reverse();
  return (
    <div className={`${PANEL} ${myRank === 1 ? "border-amber-300/60" : "border-white/20"}`}>
      <div className="text-center">
        <div className="text-4xl ds-pop">{myRank === 1 ? "🏆" : "🎴"}</div>
        <div className="mt-1 text-lg font-black">{myRank === 1 ? "오늘 밤 최고의 꿈꾼이!" : myRank > 0 ? `화첩을 덮었어요 — ${myRank}위` : "화첩을 덮었어요"}</div>
        <p className="text-xs text-white/70">{v.totalRounds}라운드를 마쳤어요. 동점이면 🔎 찾은 횟수 → 🎭 받은 표 → 🌙 이야기꾼 점수 순.</p>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        {ranks.map((r) => {
          const t = v.tally[r.seat] ?? {};
          return (
            <div key={r.seat} className={`flex items-center justify-between rounded-lg px-2 py-1 text-xs ${r.seat === me ? "bg-amber-400/15" : "bg-black/25"}`}>
              <span className="flex min-w-0 items-center gap-1 font-bold">
                <span className="w-5 text-center">{r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : r.rank}</span>
                <SeatDot seat={r.seat} /> <span className="truncate"><SeatName>{nameOf(r.seat)}</SeatName></span>
              </span>
              <span className="flex shrink-0 gap-2 tabular-nums text-white/80">
                <span title="찾은 횟수">🔎{t.finds ?? 0}</span>
                <span title="내 카드가 받은 표">🎭{t.decoyVotes ?? 0}</span>
                <span title="이야기꾼 점수">🌙{t.tellerPoints ?? 0}</span>
                <b className="text-amber-200">{r.score}점</b>
              </span>
            </div>
          );
        })}
      </div>
      {gallery.length > 0 && (
        <>
          <div className={`${H} mt-3`}>🖼 오늘 밤의 화첩</div>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {gallery.map((r) => (
              <figure key={r.round} className="flex flex-col gap-0.5">
                <CardTile id={r.tellerCard} onZoom={() => onZoom(r.tellerCard)} label={`라운드 ${r.round + 1} 이야기꾼 카드`} badge={<span className="flex items-center gap-0.5"><SeatDot seat={r.teller} size={4} />{r.outcome === "split" ? "✨" : r.outcome === "novote" ? "💤" : r.outcome === "all" ? "🙈" : "🌫"}</span>} />
                <figcaption className="truncate text-center text-[10px] text-white/70">“{r.clue}”</figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
      <button onClick={onGameEnd} className="mt-3 h-11 w-full rounded-xl bg-amber-400 text-sm font-bold text-slate-900 hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
