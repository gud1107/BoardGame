"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import MyTurnOverlay, { SIMULTANEOUS_LABEL } from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { COMMISSIONS, FAM_INFO, TRIGGER_INFO, WISHES, ZONE_INFO, ZONES, cardType, type WishId, type Zone } from "./cards";
import {
  allPlanted,
  canAfford,
  commissionAwards,
  commissionValue,
  COMPOST_DRAW,
  COMPOST_MAX,
  computeRankings,
  gardenSize,
  HAND_LIMIT,
  NIGHT_DRAW,
  PATH_SIZE,
  payLegal,
  pendingSeats,
  runningScore,
  seedValue,
  STROLL_TAKE,
  suggestPay,
  tuckedCount,
  wishProgress,
  wishVp,
  type EngineAction,
  type Ev,
  type GameState,
  type Planted,
  type Seat,
  type TuckPick,
} from "./engine";
import { gardenIntensity, gardenSoundCuesFor, getFireflyGardenSound } from "./fireflyGardenSound";

export interface FireflyGardenBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Okabe-Ito seat colors + a number, so seats never rely on color alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7"];

const PANEL = "rounded-2xl border border-white/10 bg-[#101a24]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-indigo-100/85";

function SeatDot({ seat }: { seat: Seat }) {
  return (
    <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-slate-900" style={{ background: SEAT_COLORS[seat] }} aria-hidden>
      {seat + 1}
    </b>
  );
}

const cardName = (id: number) => (id < 0 ? "🃏" : `${cardType(id).emoji}${cardType(id).name}`);
const gainText = (g: { vp: number; seed: number; card: number }) => [g.vp ? `+${g.vp}🌟` : "", g.seed ? `+${g.seed}🌰` : "", g.card ? `+${g.card}🃏` : ""].filter(Boolean).join(" ");

/** One garden card: emoji, name, cost, 🌟, power — zone shape + colour, never colour alone. */
function Card({
  id,
  size = "md",
  selected,
  marked,
  dim,
  glow,
  fresh,
  tucked,
  onClick,
  badge,
}: {
  id: number;
  size?: "sm" | "md" | "lg";
  selected?: boolean;
  marked?: "pay" | "tuck" | "host" | null;
  dim?: boolean;
  glow?: boolean;
  fresh?: boolean;
  tucked?: number;
  onClick?: () => void;
  badge?: string;
}) {
  if (id < 0) return <CardBack size={size} />;
  const ct = cardType(id);
  const z = ZONE_INFO[ct.zone];
  const tr = TRIGGER_INFO[ct.power.t];
  const w = size === "lg" ? "w-[5.6rem]" : size === "md" ? "w-[4.6rem]" : "w-[3.7rem]";
  const ring = selected
    ? "ring-2 ring-amber-300 -translate-y-1.5 shadow-amber-300/40"
    : marked === "pay"
      ? "ring-2 ring-orange-400/90"
      : marked === "tuck"
        ? "ring-2 ring-lime-300"
        : marked === "host"
          ? "ring-2 ring-sky-300 animate-pulse"
          : "";
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      aria-pressed={onClick ? !!selected : undefined}
      title={`${ct.name} (${z.name} · ${FAM_INFO[ct.fam].name}) — 비용 🌰${ct.cost} · 🌟${ct.vp} · 씨앗 값 ${ct.seed}\n${tr.icon} ${ct.text}`}
      className={`relative flex ${w} shrink-0 flex-col items-center rounded-xl border-2 px-1 pb-1 pt-3.5 text-center shadow-md transition ${ring} ${dim ? "opacity-40" : ""} ${glow ? "ff-glow" : ""} ${fresh ? "ff-pop" : ""} ${onClick ? "active:scale-95" : ""}`}
      style={{ background: `linear-gradient(170deg, ${z.bg}, #0b1118)`, borderColor: `${z.color}99` }}
    >
      <span className="absolute left-0.5 top-0.5 rounded-md bg-black/70 px-0.5 text-[10px] tracking-tighter sm:px-1 font-black leading-tight text-amber-200" aria-label={`비용 ${ct.cost}`}>
        🌰{ct.cost}
      </span>
      <span className="absolute right-0.5 top-0.5 rounded-md bg-black/70 px-0.5 text-[10px] tracking-tighter sm:px-1 font-black leading-tight text-yellow-200" aria-label={`점수 ${ct.vp}`}>
        🌟{ct.vp}
      </span>
      <span className={size === "sm" ? "text-xl" : "text-[1.7rem] leading-none"} aria-hidden>
        {ct.emoji}
      </span>
      <span className="mt-0.5 w-full truncate text-[10px] font-bold leading-tight">{ct.name}</span>
      <span className="flex items-center gap-0.5 text-[9px] leading-tight" style={{ color: z.color }} aria-hidden>
        {z.shape}
        {FAM_INFO[ct.fam].emoji}
        {ct.seed === 2 && <b className="text-amber-200">🌰×2</b>}
      </span>
      {size !== "sm" && <span className="mt-0.5 min-h-[2.1rem] w-full text-[8.5px] leading-[1.15] break-words sm:line-clamp-3 text-white/80">{ct.text}</span>}
      {tucked !== undefined && tucked > 0 && <span className="absolute -bottom-1.5 -right-1 rounded-full bg-lime-600 px-1 text-[9px] font-black text-white shadow">🍂{tucked}</span>}
      {badge && <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/85 px-1.5 text-[9px] font-black text-amber-200 shadow">{badge}</span>}
    </Tag>
  );
}

function CardBack({ size = "md", label, onClick, count, selected }: { size?: "sm" | "md" | "lg"; label?: string; onClick?: () => void; count?: number; selected?: number }) {
  const w = size === "lg" ? "w-[5.6rem]" : size === "md" ? "w-[4.6rem]" : "w-[3.7rem]";
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`relative flex ${w} min-h-[6.6rem] shrink-0 flex-col items-center justify-center rounded-xl border-2 border-indigo-300/40 bg-[radial-gradient(circle_at_30%_30%,#3b3f8f,#111433)] text-center shadow-md ${selected ? "ring-2 ring-amber-300" : ""} ${onClick ? "active:scale-95" : ""}`}
    >
      <span className="text-2xl" aria-hidden>
        ✨
      </span>
      {label && <span className="mt-1 text-[10px] font-bold text-indigo-100">{label}</span>}
      {count !== undefined && <span className="text-[10px] text-white/60">{count}장</span>}
      {selected ? <span className="absolute -bottom-1.5 rounded-full bg-amber-400 px-1.5 text-[10px] font-black text-black">×{selected}</span> : null}
    </Tag>
  );
}

type Mode = null | "plant" | "stroll" | "compost";

/** Floating gain popups and glows driven by new engine events. */
interface Fx {
  key: string;
  seat: Seat;
  card?: number;
  text: string;
}

function eventLine(e: Ev, nameOf: (s: Seat) => string, me: Seat): string | null {
  switch (e.k) {
    case "plant":
      return `🌱 ${nameOf(e.seat)} — ${cardName(e.card)} 심기${e.paid.length || e.seeds ? ` (🌰 카드 ${e.paid.length}장${e.seeds ? ` + 씨앗 ${e.seeds}` : ""})` : ""}`;
    case "stroll":
      return `🔦 ${nameOf(e.seat)} 산책 — ${e.took.length ? e.took.map(cardName).join(" ") : "가져올 카드가 없어요"}`;
    case "compost":
      return `🍂 ${nameOf(e.seat)} 거름 ${e.hosts.length}장 → ${[...new Set(e.hosts)].map(cardName).join(" ")}`;
    case "gain":
      if (e.why === "night") return null;
      return `${e.why === "watch" ? "👀" : e.why === "plant" ? "🌱" : e.why === "stroll" ? "🔦" : "🍂"} ${nameOf(e.seat)}의 ${cardName(e.src)}: ${gainText(e.g)}`;
    case "night": {
      const mine = e.g[me];
      return `🌙 ${e.round}번째 밤${mine ? ` — 내 정원 ${gainText(mine) || "조용"}` : ""}`;
    }
    case "wither":
      return `🥀 산책길 맨 왼쪽 ${cardName(e.card)} 시듦`;
    case "timeout":
      return `⏱ ${nameOf(e.seat)} 시간 초과 — 더미에서 자동 산책`;
    case "full":
      return e.seat === me ? `✋ 손이 가득해요 (${HAND_LIMIT}장) — 더 받지 못했어요` : null;
  }
}

export default function FireflyGardenBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: FireflyGardenBoardProps) {
  const sound = getFireflyGardenSound;
  useSoundCues(v, sound, gardenSoundCuesFor(me));
  useSuiteBgm(sound, v.phase !== "ended", gardenIntensity(v));

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(v);
  const myTurn = v.phase === "turn" && v.current === me;
  const myPending = pending.includes(me);
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;

  // my turn chime + last-5-s tick
  const turnRef = useRef(-1);
  useEffect(() => {
    if (myTurn && turnRef.current !== v.stage) {
      turnRef.current = v.stage;
      sound().play("myTurn");
    }
  }, [myTurn, v.stage, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myPending, secLeft, sound]);

  // log + FX from new events (render-time diff, like the other boards)
  const [log, setLog] = useState<{ k: string; text: string }[]>([]);
  const [seenSeq, setSeenSeq] = useState(v.evSeq);
  const [fx, setFx] = useState<Fx[]>([]);
  const [glowCards, setGlowCards] = useState<number[]>([]);
  const [freshCards, setFreshCards] = useState<number[]>([]);
  const [nightBanner, setNightBanner] = useState<{ round: number; text: string; key: number } | null>(null);
  const [shake, setShake] = useState(0);
  if (v.evSeq !== seenSeq) {
    const prevSeq = seenSeq;
    setSeenSeq(v.evSeq);
    const evs = v.events.filter((e) => e.id > prevSeq);
    const lines = evs.map((e) => ({ k: `e${e.id}`, text: eventLine(e, nameOf, me) })).filter((l): l is { k: string; text: string } => !!l.text);
    if (lines.length) setLog((p) => [...lines.reverse(), ...p].slice(0, 16));
    const nextFx: Fx[] = [];
    const glows: number[] = [];
    const fresh: number[] = [];
    for (const e of evs) {
      if (e.k === "gain") {
        nextFx.push({ key: `g${e.id}`, seat: e.seat, card: e.src, text: gainText(e.g) });
        if (e.why === "night") glows.push(e.src);
      }
      if (e.k === "plant") {
        fresh.push(e.card);
        if (e.seat === me) setShake((n) => n + 1);
      }
      if (e.k === "stroll" && e.seat === me) fresh.push(...e.took.filter((c) => c >= 0));
      if (e.k === "night") {
        const mine = e.g[me];
        setNightBanner({ round: e.round, text: mine ? gainText(mine) : "", key: e.id });
      }
    }
    if (nextFx.length) setFx((p) => [...p, ...nextFx].slice(-14));
    if (glows.length) setGlowCards(glows);
    if (fresh.length) setFreshCards(fresh);
  }
  useEffect(() => {
    if (!fx.length) return;
    const id = window.setTimeout(() => setFx([]), 1700);
    return () => window.clearTimeout(id);
  }, [fx]);
  useEffect(() => {
    if (!glowCards.length) return;
    const id = window.setTimeout(() => setGlowCards([]), 1800);
    return () => window.clearTimeout(id);
  }, [glowCards]);
  useEffect(() => {
    if (!freshCards.length) return;
    const id = window.setTimeout(() => setFreshCards([]), 900);
    return () => window.clearTimeout(id);
  }, [freshCards]);
  useEffect(() => {
    if (!nightBanner) return;
    const id = window.setTimeout(() => setNightBanner(null), 2200);
    return () => window.clearTimeout(id);
  }, [nightBanner]);

  // planting thump: a short nudge of the whole board (Web Animations, no remount)
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shake || !rootRef.current || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    rootRef.current.animate([{ transform: "translate(0,0)" }, { transform: "translate(0,3px)" }, { transform: "translate(-2px,-1px)" }, { transform: "translate(1px,1px)" }, { transform: "translate(0,0)" }], { duration: 320, easing: "ease-out" });
  }, [shake]);

  return (
    <div ref={rootRef} className="relative flex flex-col gap-2.5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#1a2147] via-[#0f1a2b] to-[#070b12] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn || (v.phase === "wish" && myPending)} sound={false} label={v.phase === "wish" ? SIMULTANEOUS_LABEL : undefined} />
      <style>{`
        @keyframes ff-pop{0%{transform:scale(1.45);filter:brightness(1.8)}60%{transform:scale(.94)}100%{transform:scale(1);filter:none}}
        .ff-pop{animation:ff-pop .55s cubic-bezier(.2,.9,.3,1.3)}
        @keyframes ff-glow{0%,100%{box-shadow:0 0 0 0 rgba(253,230,138,0)}40%{box-shadow:0 0 18px 6px rgba(253,230,138,.85)}}
        .ff-glow{animation:ff-glow 1.6s ease-in-out}
        @keyframes ff-float{0%{transform:translateY(4px);opacity:0}15%{opacity:1}100%{transform:translateY(-34px);opacity:0}}
        .ff-float{animation:ff-float 1.6s ease-out forwards}
        @keyframes ff-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
        @keyframes ff-blink{0%,100%{opacity:.15}50%{opacity:1}}
        @media (prefers-reduced-motion: reduce){.ff-pop,.ff-glow,.ff-float{animation:none}}
      `}</style>
      <Fireflies />
      {nightBanner && <NightBanner key={nightBanner.key} round={nightBanner.round} text={nightBanner.text} last={nightBanner.round >= v.options.rounds} />}

      {/* header */}
      <div className="relative z-[1] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🪲</span>
          반딧불 정원
          {v.phase !== "wish" && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">
              🌙 {Math.min(v.round, v.options.rounds)}/{v.options.rounds}번째 밤
            </span>
          )}
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white/70" title="더미 · 버림 더미">
            🃏 {v.deckCount} · 🗑 {v.discardCount}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase !== "ended" && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>
          )}
          <SuiteSoundHud suite={sound} icon="🪲" label="Firefly Night" preview="night" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {v.phase === "wish" && <WishPanel v={v} me={me} onPick={(wish) => onAction({ type: "WISH", seat: me, stage: v.stage, wish })} />}
      {v.phase !== "wish" && <GoalStrip v={v} me={me} nameOf={nameOf} />}
      {v.phase === "turn" && v.round === 1 && v.turnsThisRound < v.seatCount && <CoachCard />}

      <Players v={v} me={me} nameOf={nameOf} fx={fx} />

      {v.phase === "ended" ? (
        <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />
      ) : (
        <TurnArea v={v} me={me} myTurn={myTurn} nameOf={nameOf} onAction={onAction} glowCards={glowCards} freshCards={freshCards} fx={fx} sound={sound} />
      )}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 정원 일지</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {log.length === 0 && <li className="text-white/50">반딧불이 하나둘 깨어나요.</li>}
          {log.map((l, i) => (
            <li key={l.k} className={i === 0 ? "animate-[ff-in_0.3s_ease-out] font-semibold text-white" : ""}>
              {l.text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Drifting fireflies behind the board (decorative). */
function Fireflies() {
  const dots = useMemo(
    () => Array.from({ length: 14 }, (_, i) => ({ left: (i * 37) % 100, top: (i * 53) % 100, d: 2 + (i % 5) * 0.7, delay: (i % 7) * 0.45 })),
    [],
  );
  return (
    <div className="pointer-events-none absolute inset-0 z-0" aria-hidden>
      {dots.map((d, i) => (
        <span key={i} className="absolute h-1.5 w-1.5 rounded-full bg-yellow-200 shadow-[0_0_8px_3px_rgba(253,224,71,.55)]" style={{ left: `${d.left}%`, top: `${d.top}%`, animation: `ff-blink ${d.d}s ease-in-out ${d.delay}s infinite` }} />
      ))}
    </div>
  );
}

function NightBanner({ round, text, last }: { round: number; text: string; last: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[#050816]/55">
      <div className="ff-pop rounded-2xl border border-yellow-200/40 bg-black/75 px-6 py-4 text-center shadow-[0_0_40px_rgba(253,224,71,.35)]">
        <div className="text-3xl">🌙</div>
        <div className="text-xl font-black">{round}번째 밤</div>
        <div className="mt-1 text-sm font-bold text-yellow-100">{text ? `내 정원 ${text}` : "내 정원은 조용했어요"}</div>
        {last && <div className="mt-1 text-xs text-white/70">마지막 밤 — 점수 계산!</div>}
      </div>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="relative z-[1] rounded-2xl border border-yellow-200/40 bg-yellow-300/10 p-2.5 text-[12px] text-yellow-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🪲 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          카드 한 장은 세 가지로 써요: <b>🌱 정원에 심기</b> · <b>🌰 씨앗으로 내기(비용)</b> · <b>🍂 거름으로 끼우기(끝에 🌟1)</b>.
        </li>
        <li>
          내 차례엔 셋 중 하나: <b>🌱 심기</b> / <b>🔦 산책({STROLL_TAKE}장 가져오기)</b> / <b>🍂 거름 주기({COMPOST_MAX}장까지 → {COMPOST_DRAW}장 뽑기)</b>.
        </li>
        <li>모두 한 번씩 하면 🌙 밤 — 정원의 🌙 카드가 모두 일해요. 일찍 심은 카드일수록 많이 벌어요.</li>
        <li>💫 내 소원과 📜 의뢰 2개는 마지막에 큰 🌟 보너스예요.</li>
      </ul>
    </div>
  );
}

function WishPanel({ v, me, onPick }: { v: GameState; me: Seat; onPick: (w: WishId) => void }) {
  const offer = v.wishOffer[me] ?? [];
  const chosen = v.wish[me];
  return (
    <div className={`${PANEL} relative z-[1] border-yellow-200/40`}>
      <div className={H}>
        <span>💫 소원 고르기 — 둘 중 하나를 몰래 간직해요</span>
        <span className="font-normal text-white/55">끝날 때 이루면 🌟</span>
      </div>
      {chosen ? (
        <p className="rounded-xl bg-black/30 px-2 py-2 text-center text-[12px] text-white/80">
          ✔ {WISHES[chosen].emoji} {WISHES[chosen].name}을(를) 골랐어요 — 다른 정원사를 기다리는 중…
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {offer.map((w) => {
            const info = WISHES[w];
            return (
              <button key={w} onClick={() => onPick(w)} className="flex flex-col items-start gap-1 rounded-2xl border-2 border-yellow-200/40 bg-black/30 p-2.5 text-left transition hover:border-yellow-200 active:scale-[0.98]">
                <span className="text-base font-black">
                  {info.emoji} {info.name}
                </span>
                <span className="text-[11px] text-white/80">
                  {info.text} {info.tiers[0][0]}장 이상 → 🌟{info.tiers[0][1]} · {info.tiers[1][0]}장 이상 → 🌟{info.tiers[1][1]}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <p className="mt-2 text-[10px] text-white/55">아래 손패를 보고 정하세요. 📜 공개 의뢰: {v.commissions.map((c) => `${COMMISSIONS[c].emoji} ${COMMISSIONS[c].text}`).join(" · ")}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {(v.hands[me] ?? []).map((c) => (
          <Card key={c} id={c} size="sm" />
        ))}
      </div>
    </div>
  );
}

function GoalStrip({ v, me, nameOf }: { v: GameState; me: Seat; nameOf: (s: Seat) => string }) {
  const w = v.wish[me];
  return (
    <div className="relative z-[1] flex flex-wrap items-center gap-1.5 rounded-2xl border border-indigo-200/25 bg-[#161d3a]/80 px-2.5 py-1.5 text-[11px]">
      {w && (
        <span className="rounded-full bg-yellow-300/20 px-2 py-0.5 font-bold text-yellow-50" title="내 소원 (나만 봐요)">
          💫 {WISHES[w].emoji} {WISHES[w].name} {wishProgress(w, v.gardens[me])}/{WISHES[w].tiers[0][0]}·{WISHES[w].tiers[1][0]} → 🌟{wishVp(w, v.gardens[me])}
        </span>
      )}
      {v.commissions.map((c) => {
        const vals = Array.from({ length: v.seatCount }, (_, s) => commissionValue(c, v, s));
        const best = Math.max(...vals);
        const leaders = vals.map((x, s) => (x === best && best > 0 ? s : -1)).filter((s) => s >= 0);
        return (
          <span key={c} className="rounded-full bg-black/30 px-2 py-0.5" title={COMMISSIONS[c].text}>
            📜 {COMMISSIONS[c].emoji} {COMMISSIONS[c].name}: 나 {vals[me]} · 1등 {best > 0 ? `${leaders.map((s) => (s === me ? "나" : nameOf(s))).join("·")} ${best}` : "—"}
          </span>
        );
      })}
    </div>
  );
}

function Players({ v, me, nameOf, fx }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; fx: Fx[] }) {
  const [open, setOpen] = useState<Seat | null>(null);
  const order = Array.from({ length: v.seatCount }, (_, i) => (me + 1 + i) % v.seatCount).filter((s) => s !== me);
  return (
    <div className={`${PANEL} relative z-[1]`}>
      <div className={H}>
        <span>👥 이웃 정원 (눌러서 보기)</span>
        <span className="font-normal text-white/55">🌟 지금 점수 · 🃏 손 · 🌰 씨앗</span>
      </div>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {order.map((seat) => {
          const g = v.gardens[seat];
          const isTurn = v.phase === "turn" && v.current === seat;
          const myFx = fx.filter((f) => f.seat === seat);
          return (
            <button
              key={seat}
              onClick={() => setOpen(open === seat ? null : seat)}
              className={`relative flex flex-col gap-0.5 rounded-xl border px-2 py-1 text-left text-xs transition ${isTurn ? "border-amber-300/70 bg-amber-400/10" : "border-white/10 bg-black/20 hover:border-white/25"}`}
              aria-expanded={open === seat}
            >
              <span className="flex items-center justify-between gap-1">
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <SeatDot seat={seat} />
                  <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
                  {isTurn && <span className="shrink-0 rounded-full bg-amber-500/30 px-1.5 text-[10px]">🤔 차례</span>}
                  {v.phase === "wish" && <span className="shrink-0 text-[10px]">{v.wish[seat] || !pendingSeats(v).includes(seat) ? "✔" : "🤔"}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                  <span>🃏{v.handCounts[seat]}</span>
                  <span>🌰{v.seeds[seat]}</span>
                  <b className="rounded-md bg-white/10 px-1.5">🌟{runningScore(v, seat)}</b>
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1 text-[11px]">
                {ZONES.map((z) => (
                  <span key={z} className="flex items-center gap-0.5 rounded-md bg-black/25 px-1" style={{ color: ZONE_INFO[z].color }}>
                    {ZONE_INFO[z].shape}
                    <span className="text-white">{g[z].map((p) => cardType(p.c).emoji).join("") || "·"}</span>
                  </span>
                ))}
                {tuckedCount(g) > 0 && <span className="text-lime-300">🍂{tuckedCount(g)}</span>}
              </span>
              {myFx.map((f) => (
                <span key={f.key} className="ff-float pointer-events-none absolute right-2 top-0 text-xs font-black text-yellow-200">
                  {f.text}
                </span>
              ))}
            </button>
          );
        })}
      </div>
      {open !== null && (
        <div className="mt-2 rounded-xl border border-white/10 bg-black/30 p-2">
          <div className="mb-1 flex items-center gap-1 text-xs font-bold">
            <SeatDot seat={open} /> {nameOf(open)}의 정원 · {gardenSize(v.gardens[open])}장
          </div>
          <GardenRows g={v.gardens[open]} />
        </div>
      )}
    </div>
  );
}

function GardenRows({
  g,
  glowCards = [],
  freshCards = [],
  hostMode,
  onHost,
  hostCount,
  fx = [],
}: {
  g: GameState["gardens"][number];
  glowCards?: number[];
  freshCards?: number[];
  hostMode?: boolean;
  onHost?: (id: number) => void;
  hostCount?: (id: number) => number;
  fx?: Fx[];
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {ZONES.map((z: Zone) => (
        <div key={z} className="flex items-stretch gap-1.5">
          <div className="flex w-9 shrink-0 flex-col items-center justify-center rounded-lg text-center text-[10px] font-bold" style={{ background: ZONE_INFO[z].bg, color: ZONE_INFO[z].color }}>
            <span className="text-base leading-none">{ZONE_INFO[z].emoji}</span>
            {ZONE_INFO[z].shape}
            <span className="text-white/80">{g[z].length}</span>
          </div>
          <div className="flex min-h-[6.6rem] flex-1 items-center gap-1.5 overflow-x-auto pb-1.5 pt-1">
            {g[z].length === 0 && <span className="px-1 text-[11px] text-white/35">{ZONE_INFO[z].name} 줄이 비어 있어요</span>}
            {g[z].map((p: Planted) => {
              const pfx = fx.filter((f) => f.card === p.c);
              return (
                <div key={p.c} className="relative">
                  <Card
                    id={p.c}
                    size="md"
                    tucked={p.tucked.length}
                    glow={glowCards.includes(p.c)}
                    fresh={freshCards.includes(p.c)}
                    marked={hostMode ? "host" : null}
                    onClick={hostMode && onHost ? () => onHost(p.c) : undefined}
                    badge={hostCount && hostCount(p.c) > 0 ? `+🍂${hostCount(p.c)}` : undefined}
                  />
                  {pfx.map((f) => (
                    <span key={f.key} className="ff-float pointer-events-none absolute left-1/2 top-1 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/70 px-1.5 text-[11px] font-black text-yellow-200">
                      {f.text}
                    </span>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function TurnArea({
  v,
  me,
  myTurn,
  nameOf,
  onAction,
  glowCards,
  freshCards,
  fx,
  sound,
}: {
  v: GameState;
  me: Seat;
  myTurn: boolean;
  nameOf: (s: Seat) => string;
  onAction: (a: EngineAction) => void;
  glowCards: number[];
  freshCards: number[];
  fx: Fx[];
  sound: typeof getFireflyGardenSound;
}) {
  const hand = v.hands[me] ?? [];
  const garden = v.gardens[me];
  const [mode, setMode] = useState<Mode>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [pay, setPay] = useState<number[]>([]);
  const [useSeeds, setUseSeeds] = useState(0);
  const [hedgeTuck, setHedgeTuck] = useState<TuckPick | null>(null);
  const [picks, setPicks] = useState<("deck" | number)[]>([]);
  const [tucks, setTucks] = useState<{ card: number; host: number | null }[]>([]);
  const [hedgeTuckPicking, setHedgeTuckPicking] = useState(false);
  const [modeStage, setModeStage] = useState(v.stage);
  if (modeStage !== v.stage) {
    setModeStage(v.stage);
    setMode(null);
    setTarget(null);
    setPay([]);
    setUseSeeds(0);
    setHedgeTuck(null);
    setPicks([]);
    setTucks([]);
    setHedgeTuckPicking(false);
  }

  const click = () => sound().play("select");
  const bad = () => sound().play("invalid");

  function choosePlantTarget(c: number) {
    if (!canAfford(v, me, c)) {
      bad();
      return;
    }
    click();
    setTarget(c);
    const s = suggestPay(v, me, c, (x) => cardType(x).vp + cardType(x).cost * 0.5);
    setPay(s?.pay ?? []);
    setUseSeeds(s?.seeds ?? 0);
    setHedgeTuck(null);
  }

  function onHandCard(c: number) {
    if (!myTurn) return;
    if (mode === null || mode === "plant") {
      if (mode === null) setMode("plant");
      if (target === null || target === c) {
        if (target === c) {
          sound().play("deselect");
          setTarget(null);
          setPay([]);
          setUseSeeds(0);
          return;
        }
        choosePlantTarget(c);
        return;
      }
      // tapping another card toggles it as payment (or the 고슴도치 compost pick)
      if (hedgeTuckPicking) {
        click();
        setHedgeTuck({ card: c, host: hedgeTuck?.host ?? target });
        setPay((p) => p.filter((x) => x !== c));
        setHedgeTuckPicking(false);
        return;
      }
      setPay((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));
      click();
      return;
    }
    if (mode === "compost") {
      const has = tucks.find((t) => t.card === c);
      if (has) {
        sound().play("deselect");
        setTucks(tucks.filter((t) => t.card !== c));
      } else if (tucks.length < COMPOST_MAX) {
        click();
        setTucks([...tucks, { card: c, host: null }]);
      } else bad();
    }
  }

  const targetCt = target !== null ? cardType(target) : null;
  const plantOk = target !== null && payLegal(v, me, target, pay, useSeeds) && (!hedgeTuck || (!pay.includes(hedgeTuck.card) && hand.includes(hedgeTuck.card)));
  const paySeeds = seedValue(pay);

  function onHost(id: number) {
    if (mode === "compost") {
      const idx = tucks.findIndex((t) => t.host === null);
      if (idx < 0) {
        if (!tucks.length) return bad();
        click();
        setTucks(tucks.map((t, i) => (i === tucks.length - 1 ? { ...t, host: id } : t)));
        return;
      }
      click();
      setTucks(tucks.map((t) => (t.host === null ? { ...t, host: id } : t)));
    } else if (mode === "plant" && hedgeTuck) {
      click();
      setHedgeTuck({ ...hedgeTuck, host: id });
    }
  }

  function submitPlant() {
    if (!plantOk || target === null) return bad();
    onAction({ type: "PLANT", seat: me, stage: v.stage, card: target, pay, seeds: useSeeds, tuck: hedgeTuck });
  }
  function submitStroll() {
    const avail = v.path.filter((x) => x !== null).length + v.deckCount + v.discardCount;
    const want = Math.min(STROLL_TAKE, avail);
    if (picks.length !== want) return bad();
    onAction({ type: "STROLL", seat: me, stage: v.stage, picks });
  }
  function submitCompost() {
    if (!tucks.length || tucks.some((t) => t.host === null)) return bad();
    onAction({ type: "COMPOST", seat: me, stage: v.stage, tucks: tucks.map((t) => ({ card: t.card, host: t.host! })) });
  }

  const strollWant = Math.min(STROLL_TAKE, v.path.filter((x) => x !== null).length + v.deckCount + v.discardCount);
  const deckPicks = picks.filter((p) => p === "deck").length;
  function togglePath(i: number) {
    if (!myTurn) return;
    if (mode !== "stroll") setMode("stroll");
    const has = picks.includes(i);
    if (has) {
      sound().play("deselect");
      setPicks(picks.filter((p) => p !== i));
    } else if (picks.length < strollWant) {
      click();
      setPicks([...picks, i]);
    } else bad();
  }
  function addDeck() {
    if (!myTurn) return;
    if (mode !== "stroll") setMode("stroll");
    if (picks.length < strollWant && deckPicks < v.deckCount + v.discardCount) {
      click();
      setPicks([...picks, "deck"]);
    } else if (deckPicks > 0) {
      sound().play("deselect");
      const i = picks.lastIndexOf("deck");
      setPicks(picks.filter((_, j) => j !== i));
    } else bad();
  }

  const hostCount = (id: number) => tucks.filter((t) => t.host === id).length + (hedgeTuck?.host === id ? 1 : 0);
  const current = v.current;

  return (
    <>
      {/* path */}
      <div className={`${PANEL} relative z-[1]`}>
        <div className={H}>
          <span>🔦 산책길 {myTurn && mode === "stroll" ? `— ${picks.length}/${strollWant}장 골랐어요` : ""}</span>
          <span className="font-normal text-white/55">밤마다 맨 왼쪽 카드는 시들어요</span>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 pt-1">
          {Array.from({ length: PATH_SIZE }, (_, i) => {
            const c = v.path[i];
            if (c === null) return <div key={i} className="w-[4.6rem] shrink-0 rounded-xl border border-dashed border-white/15 text-center text-[10px] text-white/30">비었음</div>;
            return <Card key={c} id={c} size="md" selected={picks.includes(i)} fresh={freshCards.includes(c)} onClick={myTurn ? () => togglePath(i) : undefined} badge={i === 0 ? "🥀 다음에 시듦" : undefined} />;
          })}
          <CardBack size="md" label="더미에서" count={v.deckCount} onClick={myTurn ? addDeck : undefined} selected={deckPicks} />
        </div>
      </div>

      {/* my garden */}
      <div className={`${PANEL} relative z-[1]`}>
        <div className={H}>
          <span className="flex items-center gap-1.5">
            <SeatDot seat={me} /> 내 정원 · {gardenSize(garden)}장 {tuckedCount(garden) > 0 && <span className="text-lime-300">🍂{tuckedCount(garden)}</span>}
          </span>
          <span className="flex items-center gap-2 text-sm">
            <span title="씨앗 토큰">🌰 {v.seeds[me]}</span>
            <b className="rounded-md bg-white/10 px-1.5 text-yellow-200">🌟 {runningScore(v, me)}</b>
          </span>
        </div>
        <GardenRows
          g={garden}
          glowCards={glowCards}
          freshCards={freshCards}
          fx={fx.filter((f) => f.seat === me)}
          hostMode={myTurn && ((mode === "compost" && tucks.length > 0) || (mode === "plant" && !!hedgeTuck))}
          onHost={onHost}
          hostCount={hostCount}
        />
      </div>

      {/* my hand */}
      <div className={`${PANEL} relative z-[1]`}>
        <div className={H}>
          <span>
            🃏 내 손 {hand.length}/{HAND_LIMIT}
          </span>
          <span className="font-normal text-white/55">{myTurn ? (mode === "compost" ? "거름으로 줄 카드를 골라요" : mode === "plant" && target !== null ? (hedgeTuckPicking ? "🦔 거름으로 줄 카드를 골라요" : "주황 = 씨앗으로 낼 카드 (눌러서 바꾸기)") : "심을 카드를 누르세요") : `${nameOf(current)}의 차례`}</span>
        </div>
        <div className="flex flex-wrap gap-1.5 pb-1.5 pt-1">
          {hand.length === 0 && <span className="text-[11px] text-white/40">손이 비었어요 — 🔦 산책으로 카드를 모아요</span>}
          {hand.map((c) => {
            const afford = canAfford(v, me, c);
            const tuckSel = tucks.find((t) => t.card === c);
            return (
              <Card
                key={c}
                id={c}
                size="lg"
                selected={target === c}
                marked={pay.includes(c) && mode === "plant" ? "pay" : tuckSel || hedgeTuck?.card === c ? "tuck" : null}
                dim={myTurn && mode === "plant" && target === null && !afford}
                fresh={freshCards.includes(c)}
                onClick={myTurn ? () => onHandCard(c) : undefined}
                badge={tuckSel ? (tuckSel.host !== null ? `🍂→${cardType(tuckSel.host).emoji}` : "🍂 어디에?") : pay.includes(c) && mode === "plant" ? `🌰${cardType(c).seed}` : undefined}
              />
            );
          })}
        </div>

        {/* action bar */}
        {myTurn && (
          <div className="mt-2 flex flex-col gap-2">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ["plant", "🌱", "심기", "카드 1장 정원에"],
                  ["stroll", "🔦", "산책", `${STROLL_TAKE}장 가져오기`],
                  ["compost", "🍂", "거름 주기", `${COMPOST_MAX}장까지 → ${COMPOST_DRAW}장 뽑기`],
                ] as const
              ).map(([m, icon, label, sub]) => {
                const disabled = m === "compost" && (gardenSize(garden) === 0 || hand.length === 0);
                return (
                  <button
                    key={m}
                    onClick={() => {
                      if (disabled) return bad();
                      click();
                      setMode(mode === m ? null : m);
                      setTarget(null);
                      setPay([]);
                      setUseSeeds(0);
                      setHedgeTuck(null);
                      setHedgeTuckPicking(false);
                      setPicks([]);
                      setTucks([]);
                    }}
                    aria-pressed={mode === m}
                    className={`flex min-h-16 flex-col items-center justify-center rounded-2xl border-2 p-1.5 transition active:scale-[0.97] ${mode === m ? "border-yellow-200 bg-yellow-300/25" : disabled ? "border-white/5 bg-black/20 opacity-40" : "border-white/15 bg-black/30 hover:border-white/35"}`}
                  >
                    <span className="text-xl">{icon}</span>
                    <span className="text-sm font-black">{label}</span>
                    <span className="text-[9.5px] text-white/65">{sub}</span>
                  </button>
                );
              })}
            </div>

            {mode === "plant" && (
              <div className="rounded-xl bg-black/30 p-2 text-[12px]">
                {target === null || !targetCt ? (
                  <p className="text-white/70">심을 카드를 손에서 누르세요. 흐린 카드는 지금 비용을 낼 수 없어요 (손의 다른 카드 씨앗 값 + 🌰 토큰 {v.seeds[me]}).</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <p>
                      {targetCt.emoji} <b>{targetCt.name}</b> → {ZONE_INFO[targetCt.zone].emoji}
                      {ZONE_INFO[targetCt.zone].name} 줄 끝 · 비용 🌰{targetCt.cost} = 카드 {paySeeds} + 토큰 {useSeeds}
                      {paySeeds + useSeeds < targetCt.cost && <b className="text-rose-300"> (부족 {targetCt.cost - paySeeds - useSeeds})</b>}
                    </p>
                    <div className="flex items-center gap-2">
                      <span className="text-white/70">🌰 토큰</span>
                      <button onClick={() => (useSeeds > 0 ? (click(), setUseSeeds(useSeeds - 1)) : bad())} className="h-7 w-7 rounded-full border border-white/20">
                        −
                      </button>
                      <b className="w-5 text-center tabular-nums">{useSeeds}</b>
                      <button onClick={() => (useSeeds < Math.min(v.seeds[me], targetCt.cost) ? (click(), setUseSeeds(useSeeds + 1)) : bad())} className="h-7 w-7 rounded-full border border-white/20">
                        +
                      </button>
                      <span className="text-[10px] text-white/50">/ {v.seeds[me]}</span>
                    </div>
                    {targetCt.power.special === "tuckFree" && (
                      <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-lime-900/30 px-2 py-1">
                        <span>🦔 심으면 손의 카드 1장을 공짜로 거름으로:</span>
                        <button
                          onClick={() => {
                            click();
                            setHedgeTuckPicking(!hedgeTuckPicking);
                            if (hedgeTuckPicking) setHedgeTuck(null);
                          }}
                          className={`rounded-full border px-2 py-0.5 text-[11px] ${hedgeTuckPicking ? "border-lime-300 bg-lime-500/30" : "border-white/20"}`}
                        >
                          {hedgeTuck ? `${cardName(hedgeTuck.card)} → ${hedgeTuck.host === target ? "고슴도치 아래" : cardName(hedgeTuck.host)}` : hedgeTuckPicking ? "손에서 카드를 누르세요" : "고르기"}
                        </button>
                        {hedgeTuck && <span className="text-[10px] text-white/60">(정원 카드를 누르면 다른 카드 아래로)</span>}
                      </div>
                    )}
                    <button onClick={submitPlant} disabled={!plantOk} className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-black text-black hover:bg-emerald-400 disabled:bg-white/15 disabled:text-white/50">
                      🌱 {targetCt.name} 심기
                    </button>
                    {!plantOk && paySeeds + useSeeds >= targetCt.cost && <p className="text-[10px] text-amber-200">필요 없는 카드까지 내려고 해요 — 주황 카드를 하나 빼거나 토큰을 줄여 보세요.</p>}
                  </div>
                )}
              </div>
            )}

            {mode === "stroll" && (
              <div className="rounded-xl bg-black/30 p-2 text-[12px]">
                <p className="text-white/75">
                  산책길 카드나 ✨더미를 눌러 {strollWant}장을 골라요 (더미는 여러 번 누를 수 있어요, 한 번 더 누르면 빼기). 내 🔦 카드가 함께 일해요.
                </p>
                <button onClick={submitStroll} disabled={picks.length !== strollWant} className="mt-1.5 w-full rounded-xl bg-sky-400 py-2.5 text-sm font-black text-black hover:bg-sky-300 disabled:bg-white/15 disabled:text-white/50">
                  🔦 산책 ({picks.length}/{strollWant})
                </button>
              </div>
            )}

            {mode === "compost" && (
              <div className="rounded-xl bg-black/30 p-2 text-[12px]">
                <p className="text-white/75">
                  손에서 {COMPOST_MAX}장까지 고르고, 내 정원 카드를 눌러 그 아래 끼워요. 거름 1장 = 끝에 🌟1 · 🍂 카드는 한 번에 1번 일해요. 끝나면 {COMPOST_DRAW}장 뽑기.
                </p>
                {tucks.length > 0 && (
                  <p className="mt-1 text-[11px] text-lime-200">
                    {tucks.map((t) => `${cardName(t.card)} → ${t.host !== null ? cardName(t.host) : "?"}`).join(" · ")}
                  </p>
                )}
                <button onClick={submitCompost} disabled={!tucks.length || tucks.some((t) => t.host === null)} className="mt-1.5 w-full rounded-xl bg-lime-400 py-2.5 text-sm font-black text-black hover:bg-lime-300 disabled:bg-white/15 disabled:text-white/50">
                  🍂 거름 주기 ({tucks.length}장)
                </button>
              </div>
            )}
            <p className="text-[10px] text-white/45">
              🌙 밤 수입: {NIGHT_DRAW > 0 ? `모두 카드 ${NIGHT_DRAW}장 + ` : ""}내 🌙 카드 · 손은 최대 {HAND_LIMIT}장 · 🌰 토큰 최대 8개
            </p>
          </div>
        )}
        {!myTurn && v.phase === "turn" && (
          <p className="mt-2 rounded-xl bg-black/30 px-2 py-1.5 text-center text-[12px] text-white/70">
            <SeatDot seat={current} /> {nameOf(current)} 님이 고르는 중… <span className="text-white/45">(내 👀 카드는 남의 차례에도 일해요)</span>
          </p>
        )}
      </div>
    </>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const ranks = computeRankings(v);
  const scores = v.outcome?.scores ?? [];
  const comm = v.commissions.map((c) => commissionAwards(c, v));
  return (
    <div className={`${PANEL} relative z-[1] border-yellow-200/40`}>
      <div className={H}>🏆 정원 품평회 — 가장 빛나는 정원은?</div>
      <div className="flex flex-col gap-1.5">
        {ranks.map((r) => {
          const sc = scores[r.seat];
          const w = v.wish[r.seat];
          return (
            <div key={r.seat} className={`rounded-lg px-2 py-1.5 ${r.seat === me ? "bg-yellow-300/15" : "bg-black/25"}`}>
              <div className="flex items-center justify-between text-sm font-bold">
                <span className="flex items-center gap-1">
                  {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `${r.rank}.`} <SeatDot seat={r.seat} /> {nameOf(r.seat)}
                </span>
                <span className="tabular-nums text-yellow-200">🌟 {r.score}</span>
              </div>
              {sc && (
                <div className="mt-0.5 flex flex-wrap gap-1 text-[10.5px] text-white/75">
                  <span className="rounded bg-white/5 px-1">🃏 카드 {sc.printed}</span>
                  <span className="rounded bg-white/5 px-1">✨ 토큰 {sc.tokens}</span>
                  <span className="rounded bg-white/5 px-1">🍂 거름 {sc.compost}</span>
                  {sc.endPowers > 0 && <span className="rounded bg-white/5 px-1">🏁 {sc.endPowers}</span>}
                  <span className={`rounded px-1 ${sc.wish ? "bg-yellow-300/20" : "bg-white/5"}`}>
                    💫 {w ? `${WISHES[w].emoji}${WISHES[w].name}` : "소원"} {sc.wish}
                  </span>
                  <span className="rounded bg-white/5 px-1">
                    📜 {v.commissions.map((c, i) => `${COMMISSIONS[c].emoji}${comm[i][r.seat]}`).join(" ")}
                  </span>
                </div>
              )}
              <div className="mt-1 flex flex-wrap gap-0.5 text-sm" aria-label="정원">
                {allPlanted(v.gardens[r.seat]).map((p) => (
                  <span key={p.c} title={cardType(p.c).name}>
                    {cardType(p.c).emoji}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-yellow-300 py-2.5 text-sm font-bold text-black hover:bg-yellow-200">
        결과 저장하고 나가기
      </button>
    </div>
  );
}
