"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { flashScreen, impact } from "@/games/shared/impact";
import {
  allPlays,
  bestCombo,
  canCallSmall,
  cardLabel,
  comboText,
  COMPASS,
  FIRST_DEAL,
  FOX,
  GRAND_CALL_POINTS,
  isBomb,
  nextSeat,
  partnerOf,
  pendingSeats,
  playCombo,
  pointsOf,
  prevSeat,
  rankLabel,
  rankOf,
  SMALL_CALL_POINTS,
  SPECIALS,
  suitOf,
  SUITS,
  TEAM_INFO,
  teamOf,
  teamTrickPoints,
  TIGER,
  wishForces,
  type Combo,
  type EngineAction,
  type GameState,
  type LogEntry,
  type Seat,
} from "./engine";
import { chooseBotAction } from "./bot";
import { getTigerPassSound, tigerIntensity, tigerSoundCues } from "./tigerPassSound";

export interface TigerPassBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

/** Team colours (with ☀️/🌙 + seat number so nothing relies on colour alone). */
export const SEAT_COLORS = ["#fbbf24", "#a5b4fc", "#fbbf24", "#a5b4fc"];

const PANEL = "rounded-2xl border border-white/10 bg-[#1a1410]/90 p-2.5 text-white shadow-lg";
const H = "mb-1.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/85";

function SeatTag({ seat, name, me, stacked }: { seat: Seat; name: string; me?: boolean; stacked?: boolean }) {
  const t = TEAM_INFO[teamOf(seat)];
  if (stacked) {
    // narrow side seats (360px): badge on its own row, the full name wraps below instead of being cut to "…"
    return (
      <span className="flex min-w-0 flex-col gap-0.5">
        <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] text-slate-900" style={{ background: t.color }} aria-hidden>
          {t.emoji}
        </b>
        <span className="line-clamp-2 break-all text-[10px] leading-tight"><SeatName>{name}</SeatName></span>
      </span>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-1">
      <b className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] text-slate-900" style={{ background: t.color }} aria-hidden>
        {t.emoji}
      </b>
      <span className="truncate">
        <SeatName>{me ? `${name} (나)` : name}</SeatName>
      </span>
    </span>
  );
}

/** One card face. `id` −1 = face down. */
export function CardFace({
  id,
  size = "md",
  selected,
  dim,
  fresh,
  onClick,
  title,
}: {
  id: number;
  size?: "sm" | "md" | "lg";
  selected?: boolean;
  dim?: boolean;
  fresh?: boolean;
  onClick?: () => void;
  title?: string;
}) {
  const dims = size === "sm" ? "h-11 w-8 text-[13px]" : size === "lg" ? "h-[4.4rem] w-[3.1rem] text-lg" : "h-[3.7rem] w-[2.6rem] text-base";
  const lift = selected ? "-translate-y-2 ring-2 ring-amber-300 shadow-[0_6px_14px_rgba(251,191,36,0.45)]" : "";
  const anim = fresh ? "animate-[tp-drop_0.38s_ease-out]" : "";
  let face: ReactNode;
  let cls: string;
  let label: string;
  if (id < 0) {
    cls = "border-amber-900/60 bg-[repeating-linear-gradient(45deg,#7c2d12_0_6px,#9a3412_6px_12px)]";
    face = <span className="text-[10px] opacity-70">🐯</span>;
    label = "뒷면";
  } else if (id >= 52) {
    const sp = SPECIALS[id];
    const tone =
      id === TIGER
        ? "border-orange-300 bg-gradient-to-b from-orange-500 to-red-800 text-white"
        : id === FOX
          ? "border-rose-200 bg-gradient-to-b from-rose-400 to-fuchsia-800 text-white"
          : id === COMPASS
            ? "border-sky-200 bg-gradient-to-b from-sky-300 to-sky-700 text-white"
            : "border-stone-300 bg-gradient-to-b from-stone-300 to-stone-600 text-white";
    cls = tone;
    face = (
      <>
        <span className="text-[1.15em] leading-none">{sp.emoji}</span>
        <span className="mt-0.5 text-[0.55em] font-black leading-none">{id === COMPASS ? "1" : sp.name}</span>
      </>
    );
    label = `${sp.emoji} ${sp.name}`;
  } else {
    const suit = SUITS[suitOf(id)];
    cls = "border-stone-300 bg-[#fdf8ee] text-stone-900";
    face = (
      <>
        <span className="absolute inset-x-0 top-0 h-1.5 rounded-t-[5px]" style={{ background: suit.color }} aria-hidden />
        <span className="font-black leading-none tabular-nums">{rankLabel(rankOf(id))}</span>
        <span className="mt-0.5 text-[0.62em] leading-none">{suit.emoji}</span>
      </>
    );
    label = `${suit.name} ${rankLabel(rankOf(id))}`;
  }
  const base = `relative flex shrink-0 select-none flex-col items-center justify-center rounded-md border-2 font-bold transition ${dims} ${cls} ${lift} ${anim} ${dim ? "opacity-40" : ""}`;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${base} cursor-pointer active:scale-95`} aria-pressed={selected} aria-label={label} title={title ?? label}>
        {face}
      </button>
    );
  }
  return (
    <div className={base} aria-label={label} title={title ?? label}>
      {face}
    </div>
  );
}

function callBadge(call: GameState["calls"][number]) {
  if (call === "small") return <span className="rounded-full bg-amber-400/90 px-1.5 text-[10px] font-black text-slate-900" title={`장담: 1등으로 나가면 +${SMALL_CALL_POINTS}, 못 하면 −${SMALL_CALL_POINTS}`}>🗣 장담</span>;
  if (call === "grand") return <span className="rounded-full bg-orange-500 px-1.5 text-[10px] font-black text-white" title={`큰 장담: 1등으로 나가면 +${GRAND_CALL_POINTS}, 못 하면 −${GRAND_CALL_POINTS}`}>📣 큰 장담</span>;
  return null;
}

const PLACE = ["🥇", "🥈", "🥉", "4️⃣"];

function logLine(e: LogEntry, nameOf: (s: Seat) => string): string | null {
  const who = e.seat >= 0 ? nameOf(e.seat) : "";
  switch (e.kind) {
    case "round":
      return `⛰️ ${e.n}라운드 시작 — 8장씩 나눠 줬어요`;
    case "grand":
      return `📣 ${who} 큰 장담! (+${GRAND_CALL_POINTS}/−${GRAND_CALL_POINTS})`;
    case "noGrand":
      return null;
    case "call":
      return `🗣 ${who} 장담! (+${SMALL_CALL_POINTS}/−${SMALL_CALL_POINTS})`;
    case "exchanged":
      return `🔁 카드 교환 끝 — 🧭 ${who}이(가) 첫 트릭을 열어요`;
    case "play":
      return `${who}: ${comboText(e.combo!)}`;
    case "bomb":
      return `💣 ${who} 산사태! ${comboText(e.combo!)}`;
    case "rope":
      return `🪢 ${who} 밧줄 — 선을 짝꿍에게`;
    case "pass":
      return `${who} 패스`;
    case "trick":
      return `🧺 ${who} 트릭 가져감${e.points ? ` (${e.points > 0 ? "+" : ""}${e.points}점)` : ""}`;
    case "gift":
      return `🐯 ${who} → ${nameOf(e.to!)}에게 호랑이 트릭 (${e.points}점)`;
    case "out":
      return `${PLACE[(e.n ?? 1) - 1]} ${who} 손패를 다 냈어요 (${e.n}등)`;
    case "wish":
      return `🧭 ${who}의 소원: ${rankLabel(e.n!)}`;
    case "wishDone":
      return `✨ ${who}이(가) 소원 ${rankLabel(e.n!)}을(를) 들어줬어요`;
    case "double":
      return `🏔️ 쌍봉 등정! ${TEAM_INFO[e.n!].emoji} ${TEAM_INFO[e.n!].name} +200`;
    case "roundEnd":
      return `📊 ${e.n}라운드 정산`;
    case "timeout":
      return `⌛ ${who} 시간 초과 — 자동 진행`;
    case "gameEnd":
      return `🏆 ${TEAM_INFO[e.n!].emoji} ${TEAM_INFO[e.n!].name} 승리!`;
  }
}

export default function TigerPassBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: TigerPassBoardProps) {
  const sound = getTigerPassSound;
  useSoundCues(v, sound, tigerSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", tigerIntensity(v));
  const boardRef = useRef<HTMLDivElement>(null);

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const pending = pendingSeats(v);
  const myTurn = v.phase === "play" && v.turn === me;
  const iMustAct = pending.includes(me);
  const ended = v.phase === "ended";
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const hand = useMemo(() => v.hands[me] ?? [], [v.hands, me]);
  const myTeam = teamOf(me);

  // ── selection (only cards still in my hand survive) ──
  const [selRaw, setSel] = useState<number[]>([]);
  const sel = useMemo(() => selRaw.filter((id) => hand.includes(id)), [selRaw, hand]);
  const toggle = (id: number) => {
    const on = sel.includes(id);
    sound().play(on ? "deselect" : "select");
    setSel(on ? sel.filter((x) => x !== id) : [...sel, id]);
  };

  // exchange slots: [to next, to partner, to previous]
  const [slots, setSlots] = useState<(number | null)[]>([null, null, null]);
  const [slotRound, setSlotRound] = useState(v.round);
  if (slotRound !== v.round) {
    setSlotRound(v.round);
    setSlots([null, null, null]);
  }
  const [wishOpen, setWishOpen] = useState(false);

  // ── my-turn chime + last-5-s tick ──
  const turnRef = useRef("");
  useEffect(() => {
    const key = `${v.round}:${v.phase}:${v.stage}`;
    if (iMustAct && turnRef.current !== key && (v.phase === "play" || v.phase === "gift")) {
      turnRef.current = key;
      sound().play("myTurn");
    }
  }, [iMustAct, v.round, v.phase, v.stage, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!iMustAct || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [iMustAct, secLeft, sound]);

  // ── spotlight + hit feel for big moments ──
  const [spot, setSpot] = useState<{ seq: number; e: LogEntry } | null>(null);
  const [spotSeq, setSpotSeq] = useState(v.seq);
  if (spotSeq !== v.seq) {
    setSpotSeq(v.seq);
    const big = v.events.find((e) => ["bomb", "grand", "call", "double", "wish", "gift", "gameEnd"].includes(e.kind) || (e.kind === "out" && e.n === 1) || (e.kind === "play" && e.combo?.cards[0] === TIGER));
    if (big) setSpot({ seq: v.seq, e: big });
  }
  useEffect(() => {
    if (!spot) return;
    const e = spot.e;
    if (e.kind === "bomb") impact("boom", { power: 1, shake: boardRef.current, dealt: e.seat === me, silent: true, flash: "#fb923c" });
    else if (e.kind === "play") impact("thump", { power: 0.7, shake: boardRef.current, dealt: e.seat === me, silent: true });
    else if (e.kind === "double") flashScreen("#fde68a", 0.35, 260);
    const id = window.setTimeout(() => setSpot(null), 2400);
    return () => window.clearTimeout(id);
  }, [spot, me]);

  const freshCards = useMemo(() => {
    const set = new Set<number>();
    for (const e of v.events) if ((e.kind === "play" || e.kind === "bomb") && e.combo) for (const id of e.combo.cards) set.add(id);
    return set;
  }, [v.events]);

  // ── play helpers ──
  const preview: Combo | null = sel.length ? bestCombo(sel, v.top) : null;
  const legal = v.phase === "play" && sel.length > 0 ? playCombo(v, me, sel) : null;
  const forced = myTurn && wishForces(v, me);
  const myBombs = useMemo(() => (v.phase === "play" && v.top && !myTurn && hand.length > 0 ? allPlays(hand, v.top).filter(isBomb) : []), [v.phase, v.top, myTurn, hand]);

  function doPlay(wish: number | null = null) {
    if (!legal) {
      sound().play("invalid");
      return;
    }
    if (legal.cards.includes(COMPASS) && wish === null && !wishOpen) {
      setWishOpen(true);
      return;
    }
    setWishOpen(false);
    onAction({ type: "PLAY", seat: me, stage: v.stage, cards: sel, wish });
    setSel([]);
  }
  function doPass() {
    onAction({ type: "PASS", seat: me, stage: v.stage });
    setSel([]);
  }
  function hint() {
    const a = chooseBotAction(v, me, 7);
    sound().play("ui");
    if (a?.type === "PLAY") setSel(a.cards);
    else setSel([]);
  }

  const seats = { bottom: me, right: nextSeat(me), top: partnerOf(me), left: prevSeat(me) };
  const roundPts = [teamTrickPoints(v, 0), teamTrickPoints(v, 1)];

  return (
    <div ref={boardRef} className="relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-gradient-to-b from-[#3b2614] via-[#24170d] to-[#120b06] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={iMustAct && (v.phase === "play" || v.phase === "gift")} sound={false} />
      <style>{`
        @keyframes tp-drop{0%{transform:translateY(-18px) scale(1.15) rotate(-4deg);opacity:0}70%{transform:translateY(2px) scale(.98)}100%{transform:none;opacity:1}}
        @keyframes tp-banner{0%{transform:scale(.7);opacity:0}15%{transform:scale(1.05);opacity:1}25%{transform:scale(1)}85%{opacity:1}100%{opacity:0}}
        @keyframes tp-in{0%{transform:translateY(-6px);opacity:0}100%{transform:none;opacity:1}}
        @keyframes tp-pulse{0%,100%{box-shadow:0 0 0 0 rgba(251,191,36,.55)}50%{box-shadow:0 0 0 6px rgba(251,191,36,0)}}
      `}</style>

      {spot && <SpotBanner key={spot.seq} e={spot.e} me={me} nameOf={nameOf} />}
      {wishOpen && <WishPicker onPick={(r) => doPlay(r)} onNone={() => doPlay(null)} onClose={() => setWishOpen(false)} />}

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="text-xl">🐯</span>
          호랑이 고개
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
            {v.round}라운드 · 목표 {v.options.target}점
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && !ended && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && iMustAct ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>}
          <SuiteSoundHud suite={sound} icon="🐯" label="Tiger Pass" preview="bomb" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      {/* scoreboard */}
      <div className="grid grid-cols-2 gap-1.5">
        {[0, 1].map((team) => {
          const t = TEAM_INFO[team];
          const mine = team === myTeam;
          const pct = Math.max(0, Math.min(100, (v.scores[team] / v.options.target) * 100));
          return (
            <div key={team} className={`rounded-xl border px-2 py-1.5 ${mine ? "border-amber-300/50 bg-amber-400/10" : "border-white/10 bg-black/25"}`}>
              <div className="flex items-center justify-between gap-1 text-[11px] font-bold">
                <span className="truncate">
                  {t.emoji} {t.name} {mine && <span className="text-amber-200">(우리)</span>}
                </span>
                <span className="text-base font-black tabular-nums" style={{ color: t.color }}>
                  {v.scores[team]}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, background: t.color }} />
              </div>
              <div className="mt-0.5 truncate text-[10px] text-white/55">
                <SeatName>{`${nameOf(team)} · ${nameOf(team + 2)}`}</SeatName>
                {v.phase === "play" || v.phase === "gift" ? <span className="ml-1 text-white/70">· 이번 판 {roundPts[team]}점</span> : null}
              </div>
            </div>
          );
        })}
      </div>

      {v.round === 1 && (v.phase === "grand" || v.phase === "exchange") && <CoachCard />}

      {/* table: partner on top, opponents on the sides, me below */}
      {v.phase !== "roundEnd" && !ended && (
        <div className="flex flex-col gap-1.5">
          <div className="flex justify-center">
            <OtherSeat v={v} seat={seats.top} nameOf={nameOf} wide />
          </div>
          <div className="grid grid-cols-[4.6rem_1fr_4.6rem] items-stretch gap-1.5 sm:grid-cols-[6.5rem_1fr_6.5rem]">
            <OtherSeat v={v} seat={seats.left} nameOf={nameOf} arrow="◀" />
            <TrickArea v={v} me={me} nameOf={nameOf} fresh={freshCards} />
            <OtherSeat v={v} seat={seats.right} nameOf={nameOf} arrow="▶" />
          </div>
        </div>
      )}

      {/* phase panels */}
      {v.phase === "grand" && <GrandPanel v={v} me={me} onAction={onAction} />}
      {v.phase === "exchange" && <ExchangePanel v={v} me={me} nameOf={nameOf} slots={slots} setSlots={setSlots} onAction={onAction} sound={sound} />}
      {v.phase === "gift" && v.gift && (
        <div className={`${PANEL} border-orange-300/50 text-center`}>
          {v.gift.seat === me ? (
            <>
              <p className="text-sm font-black">🐯 호랑이로 딴 트릭({pointsOf(v.gift.cards)}점)을 상대 한 명에게 줘야 해요</p>
              <p className="mt-0.5 text-[11px] text-white/60">손패가 많은 상대에게 주면, 그 사람이 꼴찌일 때 트릭이 1등에게 넘어가요</p>
              <div className="mt-2 flex justify-center gap-2">
                {[prevSeat(me), nextSeat(me)].map((to) => (
                  <button key={to} type="button" onClick={() => onAction({ type: "GIFT", seat: me, stage: v.stage, to })} className="rounded-xl bg-orange-500 px-3 py-2 text-sm font-black text-white hover:bg-orange-400">
                    {to === prevSeat(me) ? "◀" : "▶"} {nameOf(to)} ({v.hands[to].length}장)
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-white/75">🐯 {nameOf(v.gift.seat)}이(가) 호랑이 트릭을 줄 상대를 고르는 중…</p>
          )}
        </div>
      )}
      {v.phase === "roundEnd" && v.roundResult && <RoundSummary v={v} me={me} nameOf={nameOf} secLeft={secLeft} />}

      {/* my hand */}
      {v.phase !== "roundEnd" && !ended && v.phase !== "exchange" && (
        <div className={`${PANEL} ${myTurn ? "border-amber-300/60 shadow-[0_0_18px_rgba(251,191,36,0.25)]" : "border-white/10"}`}>
          <div className={H}>
            <span className="flex min-w-0 items-center gap-1.5">
              <SeatTag seat={me} name={nameOf(me)} me />
              {callBadge(v.calls[me])}
              {v.out.includes(me) && <span>{PLACE[v.out.indexOf(me)]}</span>}
            </span>
            <span className="shrink-0 text-[10px] font-normal text-white/55">
              {hand.length}장{v.won[me].length > 0 && ` · 딴 점수 ${pointsOf(v.won[me])}`}
            </span>
          </div>
          {v.phase === "play" && v.received[me] && !v.playedAny[me] && (
            <p className="mb-1 flex flex-wrap items-center gap-1 text-[10px] text-white/60">
              받은 카드:
              {v.received[me]!.map((id, i) => (
                <span key={i} className="rounded bg-white/10 px-1">
                  {["◀", "▲", "▶"][i]} {cardLabel(id)}
                </span>
              ))}
            </p>
          )}
          <div className="flex flex-wrap gap-1">
            {hand.map((id) => (
              <CardFace key={id} id={id} selected={sel.includes(id)} onClick={v.phase === "play" ? () => toggle(id) : undefined} />
            ))}
            {v.phase === "grand" && Array.from({ length: 14 - FIRST_DEAL }, (_, i) => <CardFace key={`p${i}`} id={-1} />)}
            {hand.length === 0 && <p className="py-3 text-xs text-white/60">손패를 모두 냈어요 — 짝꿍을 응원하세요!</p>}
          </div>

          {v.phase === "play" && hand.length > 0 && (
            <div className="mt-2 flex flex-col gap-1.5">
              <p className={`min-h-[1rem] text-[11px] ${legal ? "text-emerald-200" : sel.length ? "text-rose-200" : "text-white/55"}`}>
                {sel.length === 0
                  ? myTurn
                    ? v.top
                      ? `${comboText(v.top)}보다 높은 같은 모양을 고르거나 패스하세요`
                      : "선을 잡았어요 — 아무 조합이나 내세요"
                    : "카드를 눌러 미리 골라 둘 수 있어요"
                  : legal
                    ? `✔ ${comboText(legal)}${!myTurn ? " — 💣 차례가 아니어도 낼 수 있어요" : ""}`
                    : preview
                      ? myTurn
                        ? forced
                          ? `🧭 소원 ${rankLabel(v.wish!)}을(를) 포함해서 내야 해요`
                          : `${comboText(preview)} — 지금은 낼 수 없어요`
                        : "차례가 아니에요 (산사태만 언제든 가능)"
                      : v.top
                        ? "조합이 아니거나 바닥보다 낮아요"
                        : "올바른 조합이 아니에요"}
              </p>
              {forced && <p className="rounded-lg bg-sky-500/20 px-2 py-1 text-[11px] font-bold text-sky-100">🧭 소원 {rankLabel(v.wish!)}: 낼 수 있으니 꼭 내야 해요 (패스 불가)</p>}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => doPlay()}
                  disabled={!legal}
                  className="min-w-24 flex-1 rounded-xl bg-amber-400 py-2.5 text-sm font-black text-slate-900 transition hover:bg-amber-300 disabled:bg-white/10 disabled:text-white/40"
                >
                  {legal && isBomb(legal) ? "💣 산사태!" : "내기"}
                </button>
                {myTurn && v.top && (
                  <button type="button" onClick={doPass} disabled={forced} className="rounded-xl border border-white/20 px-4 py-2.5 text-sm font-bold text-white/85 hover:border-white/40 disabled:opacity-40">
                    패스
                  </button>
                )}
                {myTurn && (
                  <button type="button" onClick={hint} className="rounded-xl border border-white/15 px-3 py-2.5 text-xs text-white/70 hover:border-white/35" title="AI가 추천하는 수를 골라 줘요">
                    💡 추천
                  </button>
                )}
                {sel.length > 0 && (
                  <button type="button" onClick={() => setSel([])} className="rounded-xl border border-white/10 px-3 py-2.5 text-xs text-white/55">
                    선택 해제
                  </button>
                )}
              </div>
              {canCallSmall(v, me) && (
                <button type="button" onClick={() => onAction({ type: "CALL", seat: me })} className="rounded-xl border border-amber-300/50 bg-amber-400/10 py-2 text-xs font-bold text-amber-100 hover:bg-amber-400/20">
                  🗣 장담하기 — 내가 1등으로 나간다! (+{SMALL_CALL_POINTS} / 실패 −{SMALL_CALL_POINTS}) · 첫 카드 내기 전까지만
                </button>
              )}
              {myBombs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-orange-400/50 bg-orange-500/15 p-2 text-[11px]" style={{ animation: "tp-pulse 1.6s infinite" }}>
                  <span className="font-bold text-orange-100">💣 산사태는 차례가 아니어도 터뜨릴 수 있어요:</span>
                  {myBombs.slice(0, 3).map((b) => (
                    <button key={b.cards.join(",")} type="button" onClick={() => onAction({ type: "PLAY", seat: me, stage: v.stage, cards: b.cards, wish: null })} className="rounded-lg bg-orange-500 px-2 py-1 font-black text-white hover:bg-orange-400">
                      {comboText(b).replace("💣 산사태 ", "")}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {ended && <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>📜 기록</div>
        <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto text-[11px] text-white/75">
          {v.log
            .map((e, i) => ({ e, i, line: logLine(e, nameOf) }))
            .filter((x) => x.line)
            .slice(0, 30)
            .map(({ e, i, line }) => (
              <li key={`${e.seq}-${i}`} className={i === 0 ? "animate-[tp-in_0.3s_ease-out] font-semibold text-white" : ""}>
                {line}
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}

function OtherSeat({ v, seat, nameOf, wide, arrow }: { v: GameState; seat: Seat; nameOf: (s: Seat) => string; wide?: boolean; arrow?: string }) {
  const count = v.hands[seat]?.length ?? 0;
  const turn = (v.phase === "play" && v.turn === seat) || (v.phase === "gift" && v.gift?.seat === seat);
  const place = v.out.indexOf(seat);
  const waiting = (v.phase === "grand" && !v.grandDecided[seat]) || (v.phase === "exchange" && !v.exchangeDone[seat]);
  const lastPlay = [...v.table].reverse().find((p) => p.seat === seat);
  return (
    <div
      className={`flex min-w-0 flex-col gap-1 rounded-xl border px-1.5 py-1.5 text-[11px] ${wide ? "w-full max-w-xs" : ""} ${turn ? "border-amber-300/70 bg-amber-400/10" : "border-white/10 bg-black/25"}`}
      style={turn ? { animation: "tp-pulse 1.6s infinite" } : undefined}
    >
      <div className="flex min-w-0 items-start justify-between gap-1 font-bold">
        <SeatTag seat={seat} name={nameOf(seat)} stacked={!wide} />
        {arrow && <span className="shrink-0 text-white/30">{arrow}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {place >= 0 ? (
          <span className="text-sm">{PLACE[place]}</span>
        ) : (
          <span className="flex items-center gap-0.5 tabular-nums text-white/80" title={`손패 ${count}장`}>
            <span className="inline-block h-4 w-3 rounded-[3px] border border-amber-900/70 bg-[repeating-linear-gradient(45deg,#7c2d12_0_3px,#9a3412_3px_6px)]" aria-hidden />×{count}
          </span>
        )}
        {callBadge(v.calls[seat])}
        {count > 0 && count <= 3 && place < 0 && <span className="rounded-full bg-rose-500/80 px-1 text-[9px] font-black">{count}장!</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1 text-[10px] text-white/55">
        {v.won[seat].length > 0 && <span>🧺 {pointsOf(v.won[seat])}점</span>}
        {v.passed[seat] && v.phase === "play" && <span className="rounded bg-white/10 px-1 text-white/70">패스</span>}
        {turn && <span className="font-bold text-amber-200">🎯 차례</span>}
        {waiting && <span className="text-white/60">고르는 중…</span>}
        {lastPlay && !turn && v.topSeat !== seat && <span className="text-white/45">냄</span>}
      </div>
    </div>
  );
}

function TrickArea({ v, me, nameOf, fresh }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; fresh: Set<number> }) {
  const plays = v.table.slice(-3);
  return (
    <div className="relative flex min-h-[8.5rem] flex-col items-center justify-center gap-1 rounded-2xl border border-emerald-900/50 bg-gradient-to-b from-[#1f3d2b] to-[#132619] p-1.5 shadow-inner">
      {v.wish !== null && (
        <span className="absolute left-1 top-1 rounded-full bg-sky-500/85 px-1.5 py-0.5 text-[10px] font-black" title="이 숫자를 가진 사람은 낼 수 있으면 반드시 내야 해요">
          🧭 소원 {rankLabel(v.wish)}
        </span>
      )}
      {v.phase === "play" && plays.length === 0 && (
        <p className="break-keep px-1 text-center text-[11px] text-emerald-100/80">
          {v.turn === me ? "🎯 내가 선! 아무 조합이나 내세요" : `🎯 ${nameOf(v.turn)}이(가) 선을 잡았어요`}
        </p>
      )}
      {(v.phase === "grand" || v.phase === "exchange") && <p className="text-center text-[11px] text-emerald-100/70">{v.phase === "grand" ? "📣 큰 장담을 고르는 중" : "🔁 카드를 한 장씩 건네는 중"}</p>}
      {v.phase === "gift" && v.gift && (
        <div className="flex flex-wrap justify-center gap-0.5">
          {v.gift.cards.slice(-6).map((id) => (
            <CardFace key={id} id={id} size="sm" />
          ))}
        </div>
      )}
      {plays.map((p, i) => {
        const isTop = i === plays.length - 1;
        return (
          <div key={`${p.seat}-${p.combo.cards.join(",")}`} className={`flex flex-col items-center ${isTop ? "" : "scale-90 opacity-45"}`}>
            <div className="flex flex-wrap justify-center gap-0.5">
              {p.combo.cards.map((id) => (
                <CardFace key={id} id={id} size={isTop && p.combo.len <= 6 ? "md" : "sm"} fresh={isTop && fresh.has(id)} />
              ))}
            </div>
            {isTop && (
              <span className={`mt-0.5 rounded-full px-1.5 text-[10px] font-bold ${isBomb(p.combo) ? "bg-orange-500 text-white" : "bg-black/40 text-emerald-50"}`}>
                {p.seat === me ? "나" : nameOf(p.seat)} · {comboText(p.combo)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function GrandPanel({ v, me, onAction }: { v: GameState; me: Seat; onAction: (a: EngineAction) => void }) {
  if (v.grandDecided[me]) {
    return <div className={`${PANEL} text-center text-sm text-white/70`}>{v.calls[me] === "grand" ? "📣 큰 장담을 걸었어요! 나머지 6장을 기다리는 중…" : "나머지 6장을 기다리는 중… (다른 사람이 고르는 중)"}</div>;
  }
  return (
    <div className={`${PANEL} border-orange-300/50`}>
      <p className="text-sm font-black">📣 8장만 보고 큰 장담할까요?</p>
      <p className="mt-0.5 text-[11px] text-white/65">
        큰 장담: 이번 라운드에 내가 <b>1등</b>으로 손패를 다 내면 우리 팀 +{GRAND_CALL_POINTS}, 못 하면 −{GRAND_CALL_POINTS}. 나머지 6장은 고른 뒤에 받아요. (보통 장담은 14장을 다 보고 첫 카드 내기 전까지 언제든 할 수 있어요 · ±{SMALL_CALL_POINTS})
      </p>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => onAction({ type: "GRAND", seat: me, call: true })} className="flex-1 rounded-xl bg-orange-500 py-2.5 text-sm font-black text-white hover:bg-orange-400">
          📣 큰 장담!
        </button>
        <button type="button" onClick={() => onAction({ type: "GRAND", seat: me, call: false })} className="flex-1 rounded-xl bg-amber-400 py-2.5 text-sm font-black text-slate-900 hover:bg-amber-300">
          6장 더 받기
        </button>
      </div>
    </div>
  );
}

function ExchangePanel({
  v,
  me,
  nameOf,
  slots,
  setSlots,
  onAction,
  sound,
}: {
  v: GameState;
  me: Seat;
  nameOf: (s: Seat) => string;
  slots: (number | null)[];
  setSlots: (s: (number | null)[]) => void;
  onAction: (a: EngineAction) => void;
  sound: typeof getTigerPassSound;
}) {
  const hand = v.hands[me] ?? [];
  const done = v.exchangeDone[me];
  const targets = [nextSeat(me), partnerOf(me), prevSeat(me)];
  const labels = ["▶ 다음 상대", "▲ 짝꿍", "◀ 이전 상대"];
  const put = (id: number) => {
    if (done) return;
    const at = slots.indexOf(id);
    if (at >= 0) {
      sound().play("deselect");
      setSlots(slots.map((x, i) => (i === at ? null : x)));
      return;
    }
    const empty = slots.indexOf(null);
    if (empty < 0) return;
    sound().play("select");
    setSlots(slots.map((x, i) => (i === empty ? id : x)));
  };
  const suggest = () => {
    const a = chooseBotAction(v, me, 7);
    if (a?.type === "EXCHANGE") setSlots(a.cards);
    sound().play("ui");
  };
  const ready = slots.every((x) => x !== null);
  return (
    <div className={`${PANEL} border-amber-300/50`}>
      <div className={H}>
        <span className="flex items-center gap-1.5">
          <SeatTag seat={me} name={nameOf(me)} me /> {callBadge(v.calls[me])}
        </span>
        <span className="text-[10px] font-normal text-white/55">🔁 한 사람에게 한 장씩</span>
      </div>
      {done ? (
        <p className="py-1 text-center text-sm text-white/70">보냈어요! 다른 사람을 기다리는 중… ({v.exchangeDone.filter(Boolean).length}/4)</p>
      ) : (
        <p className="mb-1.5 text-[11px] text-white/65">카드를 누르면 아래 칸(▶ → ▲ → ◀ 순서)에 들어가요. 칸의 카드를 다시 누르면 빠져요.</p>
      )}
      <div className="mb-2 grid grid-cols-3 gap-1.5">
        {targets.map((t, i) => (
          <button
            key={t}
            type="button"
            disabled={done}
            onClick={() => slots[i] !== null && put(slots[i]!)}
            className={`flex flex-col items-center gap-1 rounded-xl border-2 border-dashed p-1.5 text-[10px] ${i === 1 ? "border-amber-300/50" : "border-white/20"}`}
          >
            <span className="font-bold">{labels[i]}</span>
            <span className="max-w-full truncate text-white/60">
              <SeatName>{nameOf(t)}</SeatName>
            </span>
            {slots[i] !== null ? <CardFace id={slots[i]!} size="sm" /> : <span className="flex h-11 w-8 items-center justify-center rounded-md border border-white/15 text-white/30">?</span>}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1">
        {hand.map((id) => (
          <CardFace key={id} id={id} selected={slots.includes(id)} onClick={done ? undefined : () => put(id)} />
        ))}
      </div>
      {!done && (
        <div className="mt-2 flex flex-col gap-1.5">
          <div className="flex gap-1.5">
            <button type="button" onClick={suggest} className="rounded-xl border border-white/15 px-3 py-2.5 text-xs text-white/75">
              💡 추천으로 채우기
            </button>
            <button
              type="button"
              disabled={!ready}
              onClick={() => onAction({ type: "EXCHANGE", seat: me, cards: slots as number[] })}
              className="flex-1 rounded-xl bg-amber-400 py-2.5 text-sm font-black text-slate-900 hover:bg-amber-300 disabled:bg-white/10 disabled:text-white/40"
            >
              🔁 세 장 보내기
            </button>
          </div>
          {canCallSmall(v, me) && (
            <button type="button" onClick={() => onAction({ type: "CALL", seat: me })} className="rounded-xl border border-amber-300/50 bg-amber-400/10 py-2 text-xs font-bold text-amber-100">
              🗣 지금 장담하기 (+{SMALL_CALL_POINTS} / −{SMALL_CALL_POINTS})
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function WishPicker({ onPick, onNone, onClose }: { onPick: (r: number) => void; onNone: () => void; onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-3" role="dialog" aria-label="소원 고르기">
      <div className="w-full max-w-sm rounded-2xl border border-sky-300/50 bg-[#10202e] p-3 text-white shadow-2xl">
        <div className="flex items-center justify-between">
          <p className="text-sm font-black">🧭 소원 숫자를 고르세요</p>
          <button onClick={onClose} className="px-2 text-white/60" aria-label="닫기">
            ✕
          </button>
        </div>
        <p className="mt-0.5 text-[11px] text-white/65">그 숫자를 가진 사람은 낼 수 있게 되는 순간 반드시 내야 해요. 상대의 높은 카드를 끌어내는 데 좋아요.</p>
        <div className="mt-2 grid grid-cols-5 gap-1.5">
          {Array.from({ length: 13 }, (_, i) => i + 2).map((r) => (
            <button key={r} type="button" onClick={() => onPick(r)} className="rounded-lg bg-sky-500/30 py-2 text-sm font-black hover:bg-sky-500/60">
              {rankLabel(r)}
            </button>
          ))}
        </div>
        <button type="button" onClick={onNone} className="mt-2 w-full rounded-xl border border-white/20 py-2 text-xs text-white/75">
          소원 없이 내기
        </button>
      </div>
    </div>
  );
}

function RoundSummary({ v, me, nameOf, secLeft }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; secLeft: number | null }) {
  const r = v.roundResult!;
  return (
    <div className={`${PANEL} border-amber-300/50`}>
      <div className="text-center">
        <div className="text-3xl">{r.doubleTeam !== null ? "🏔️" : "📊"}</div>
        <p className="text-base font-black">{r.doubleTeam !== null ? `쌍봉 등정! ${TEAM_INFO[r.doubleTeam].emoji} ${TEAM_INFO[r.doubleTeam].name} +200` : `${r.round}라운드 정산`}</p>
      </div>
      <ol className="mt-2 flex flex-col gap-0.5 text-xs">
        {r.order.map((seat, i) => (
          <li key={seat} className={`flex items-center justify-between rounded-lg px-2 py-1 ${seat === me ? "bg-amber-400/15" : "bg-black/20"}`}>
            <span className="flex items-center gap-1">
              {PLACE[i]} <SeatTag seat={seat} name={nameOf(seat)} me={seat === me} /> {callBadge(r.calls[seat])}
              {r.calls[seat] !== "none" && <b className={i === 0 ? "text-emerald-300" : "text-rose-300"}>{i === 0 ? "성공" : "실패"}</b>}
            </span>
            {r.doubleTeam === null && i === 3 && r.lastHand.length > 0 && <span className="text-[10px] text-white/55">남은 손패 {pointsOf(r.lastHand)}점 → 상대 팀</span>}
          </li>
        ))}
      </ol>
      <table className="mt-2 w-full text-center text-xs tabular-nums">
        <thead className="text-white/55">
          <tr>
            <th className="py-0.5 text-left font-normal"> </th>
            <th className="font-normal">카드</th>
            <th className="font-normal">장담</th>
            <th className="font-normal">이번 판</th>
            <th className="font-normal">누적</th>
          </tr>
        </thead>
        <tbody>
          {[0, 1].map((team) => (
            <tr key={team} className={`border-t border-white/10 ${team === teamOf(me) ? "text-amber-100" : ""}`}>
              <td className="py-1 text-left font-bold">
                {TEAM_INFO[team].emoji} {TEAM_INFO[team].name}
              </td>
              <td>{r.cardPoints[team]}</td>
              <td className={r.callPoints[team] > 0 ? "text-emerald-300" : r.callPoints[team] < 0 ? "text-rose-300" : ""}>{r.callPoints[team] > 0 ? `+${r.callPoints[team]}` : r.callPoints[team]}</td>
              <td className="font-black">{r.total[team] > 0 ? `+${r.total[team]}` : r.total[team]}</td>
              <td className="font-black">{v.scores[team]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {r.doubleTeam === null && <p className="mt-1 text-[10px] text-white/50">꼴찌의 딴 트릭은 1등에게, 남은 손패 점수는 상대 팀에게 가요. 카드 점수는 언제나 합 100.</p>}
      <p className="mt-1.5 text-center text-[11px] text-white/65">{secLeft !== null ? `${secLeft}초 뒤 다음 라운드` : "다음 라운드 준비 중"} · 목표 {v.options.target}점</p>
      <div className="mt-2 grid grid-cols-2 gap-1">
        {[0, 1, 2, 3].map((seat) => (
          <div key={seat} className="rounded-lg bg-black/20 p-1">
            <p className="mb-0.5 truncate text-[10px] text-white/55"><SeatName>{nameOf(seat)}</SeatName> 남은 패</p>
            <div className="flex flex-wrap gap-0.5">
              {v.hands[seat].length === 0 ? <span className="text-[10px] text-white/40">없음</span> : v.hands[seat].map((id) => <CardFace key={id} id={id} size="sm" />)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SpotBanner({ e, me, nameOf }: { e: LogEntry; me: Seat; nameOf: (s: Seat) => string }) {
  const who = e.seat === me ? "내가" : `${nameOf(e.seat)}이(가)`;
  let icon = "✨";
  let title = "";
  let sub = "";
  let cls = "border-amber-200 from-amber-600/95 to-amber-950/95";
  switch (e.kind) {
    case "bomb":
      icon = "💣";
      cls = "border-orange-200 from-orange-600/95 to-red-950/95";
      title = "산사태!";
      sub = `${who} ${comboText(e.combo!).replace("💣 산사태 ", "")}${e.n ? "로 판을 뒤집었어요" : "로 선을 열었어요"}`;
      break;
    case "play":
      icon = "🐯";
      cls = "border-orange-200 from-orange-700/95 to-stone-950/95";
      title = "호랑이 등장!";
      sub = `${who} 가장 센 한 장을 냈어요 — 산사태만 이길 수 있어요`;
      break;
    case "grand":
      icon = "📣";
      title = "큰 장담!";
      sub = `${who} 8장만 보고 1등을 장담했어요 (±${GRAND_CALL_POINTS})`;
      break;
    case "call":
      icon = "🗣";
      title = "장담!";
      sub = `${who} 1등으로 나가겠다고 장담했어요 (±${SMALL_CALL_POINTS})`;
      break;
    case "double":
      icon = "🏔️";
      cls = "border-yellow-100 from-yellow-500/95 to-amber-900/95";
      title = "쌍봉 등정!";
      sub = `${TEAM_INFO[e.n!].emoji} ${TEAM_INFO[e.n!].name}이 1·2등 — +200`;
      break;
    case "wish":
      icon = "🧭";
      cls = "border-sky-200 from-sky-600/95 to-slate-950/95";
      title = `소원: ${rankLabel(e.n!)}`;
      sub = `${rankLabel(e.n!)}을(를) 가진 사람은 낼 수 있으면 꼭 내야 해요`;
      break;
    case "gift":
      icon = "🐯";
      title = "호랑이 트릭 넘기기";
      sub = `${nameOf(e.seat)} → ${nameOf(e.to!)} (${e.points}점)`;
      break;
    case "out":
      icon = "🥇";
      title = "1등 탈출!";
      sub = `${who} 가장 먼저 손패를 다 냈어요`;
      break;
    case "gameEnd":
      icon = "🏆";
      title = `${TEAM_INFO[e.n!].emoji} ${TEAM_INFO[e.n!].name} 승리!`;
      sub = "고개를 먼저 넘었어요";
      break;
    default:
      return null;
  }
  return (
    <div className="pointer-events-none absolute inset-x-2 top-14 z-30 flex justify-center" role="status" aria-live="polite">
      <div className={`w-full max-w-sm animate-[tp-banner_2.4s_ease-out_forwards] rounded-2xl border-2 bg-gradient-to-b px-3 py-2.5 text-center shadow-2xl ${cls}`}>
        <div className="text-3xl">{icon}</div>
        <div className="mt-0.5 break-keep text-base font-black">{title}</div>
        <div className="mt-0.5 break-keep text-xs text-white/85">{sub}</div>
      </div>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-amber-300/40 bg-amber-400/10 p-2.5 text-[12px] text-amber-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🐯 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          마주 앉은 사람이 <b>짝꿍</b>. 둘 중 한 명이라도 먼저 손패를 비우는 게 목표예요.
        </li>
        <li>바닥과 <b>같은 모양·같은 장수</b>로 더 높게 내거나 패스. 다들 패스하면 마지막에 낸 사람이 트릭을 가져가고 다시 선을 잡아요.</li>
        <li>
          점수 카드: <b>5</b>=5점 · <b>10·K</b>=10점 · 🐯 +25 · 🦊 −25. 💣 산사태(같은 숫자 4장, 같은 계절 5장 연속)는 언제든 무엇이든 이겨요.
        </li>
        <li>짝꿍과 1·2등으로 나가면 🏔️ 쌍봉 등정 +200!</li>
      </ul>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const winner = v.outcome?.winnerTeam ?? 0;
  const won = teamOf(me) === winner;
  return (
    <div className={`${PANEL} ${won ? "border-emerald-300/50" : "border-rose-300/50"}`}>
      <div className="text-center">
        <div className="text-4xl">{won ? "🏆" : "⛰️"}</div>
        <div className="mt-1 text-lg font-black">{won ? "우리 팀이 고개를 넘었어요!" : "아깝다! 다음엔 넘어 봐요"}</div>
        <p className="text-xs text-white/70">
          {TEAM_INFO[0].emoji} {v.scores[0]} : {v.scores[1]} {TEAM_INFO[1].emoji} · {v.round}라운드
        </p>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-center text-[11px] tabular-nums">
          <thead className="text-white/55">
            <tr>
              <th className="font-normal">라운드</th>
              <th className="font-normal">1등</th>
              <th className="font-normal">{TEAM_INFO[0].emoji}</th>
              <th className="font-normal">{TEAM_INFO[1].emoji}</th>
            </tr>
          </thead>
          <tbody>
            {v.history.map((r) => (
              <tr key={r.round} className="border-t border-white/10">
                <td>{r.round}</td>
                <td className="truncate">
                  {nameOf(r.order[0])}
                  {r.doubleTeam !== null ? " 🏔️" : ""}
                </td>
                <td>{r.total[0]}</td>
                <td>{r.total[1]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1 text-[11px]">
        {[0, 1, 2, 3].map((seat) => {
          const t = v.tally[seat] ?? {};
          return (
            <div key={seat} className={`rounded-lg px-2 py-1 ${seat === me ? "bg-amber-400/15" : "bg-black/20"}`}>
              <SeatTag seat={seat} name={nameOf(seat)} me={seat === me} />
              <p className="mt-0.5 text-white/65">
                🥇{t.firstOut ?? 0} · 🗣{t.smallWins ?? 0}/{(t.smallCalls ?? 0) + (t.grandCalls ?? 0)} · 💣{t.bombs ?? 0} · 🐯{t.tigerTricks ?? 0}
              </p>
            </div>
          );
        })}
      </div>
      <button onClick={onGameEnd} className="mt-2 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-slate-900 hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

