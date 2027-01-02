"use client";

import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AbilityToast, RoyalCeremony } from "./AbilityAlerts";
import CardMarket from "./CardMarket";
import { CardActionSheet, PendingPanel, VictoryModal } from "./DuelModals";
import { DuelToken, TOKEN_LABEL } from "./DuelToken";
import {
  BeginnerGuide,
  EdgeDrawer,
  VictoryPanel,
  type GuideTopic,
} from "./DuelSidePanels";
import PlayerDock from "./PlayerDock";
import SpiralGridBoard from "./SpiralGridBoard";
import DuelSoundHud from "./DuelSoundHud";
import { playDuelEventSound, playDuelVictorySound } from "./splendorDuelAudio";
import { getSplendorDuelSound, matchTension } from "./splendorDuelSound";
import {
  canAfford,
  crownsToNextRoyal,
  getValidMoves,
  GOLD_SUPPLY,
  goldOnBoard,
  isValidSelection,
  otherSeat,
  RESERVE_LIMIT,
  selectionGivesPrivilege,
  type DuelCard,
  type DuelEvent,
  type EngineAction,
  type Level,
  type RoyalCard,
  type ScrollSource,
  type Seat,
  type SplendorDuelState,
} from "./engine";

/**
 * 스플렌더 대결 in-game view — "dark luxury gem lounge" theme.
 *
 * Desktop (md+): opponent dock / [gem board | card market] / my dock.
 * Mobile: content-sized rather than a hard `h-[100dvh]` (this renders inside
 * the shared `/games/[gameId]` page chrome, and a hard 100dvh there overflows
 * the real viewport — see mineOfOblivion2/MineOfOblivion2MobileBoard.tsx's
 * doc comment for the concrete bug). To keep a phone free of page scroll the
 * board and the card market share one slot behind a 2-tab switch, so only
 * one of the two tall sections is ever laid out at once.
 */

function subscribeMq(cb: () => void) {
  const mq = window.matchMedia("(min-width: 768px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
function useIsDesktop() {
  return useSyncExternalStore(
    subscribeMq,
    () => window.matchMedia("(min-width: 768px)").matches,
    () => true,
  );
}

type AbilityAlert = { icon: string; title: string; detail: string; mine: boolean };

/** Ability effects worth a banner (card or royal) — null for plain events. */
function abilityAlertFor(e: DuelEvent, state: SplendorDuelState, names: Record<Seat, string>, viewerSeat: Seat): AbilityAlert | null {
  const who = names[e.seat];
  const opp = names[otherSeat(e.seat)];
  const mine = e.seat === viewerSeat;
  switch (e.kind) {
    case "steal":
      return { icon: "✋", title: "토큰 강탈 발동!", detail: `${who}이(가) ${opp}의 ${TOKEN_LABEL[e.color]} 1개를 빼앗았어요`, mine };
    case "extraTurn":
      return { icon: "↻", title: "추가 턴 발동!", detail: `${who}이(가) 한 턴 더 진행해요`, mine };
    case "takeMatching":
      return { icon: "⬇", title: "토큰 획득 발동!", detail: `${who}: 보드에서 ${TOKEN_LABEL[e.color]} 1개 추가`, mine };
    case "copy":
      return { icon: "?", title: "보너스 복사 발동!", detail: `${who}: ${TOKEN_LABEL[e.color]} 보너스로 등록`, mine };
    case "buy": {
      const card = state.players[e.seat].cards.find((c) => c.id === e.cardId);
      if (card?.ability !== "gainPrivilege") return null;
      const from = e.scrollFrom === "opponent" ? ` (${opp}에게서 빼앗음)` : e.scrollFrom === "table" ? "" : " (받을 스크롤이 없음)";
      return { icon: "📜", title: "특권 획득 발동!", detail: `${who} 특권 스크롤 +1${from}`, mine };
    }
    default:
      return null;
  }
}

function scrollNote(from: ScrollSource, gainer: string) {
  if (from === "table") return ` · ${gainer} 📜+1`;
  if (from === "opponent") return ` · ${gainer}이(가) 📜을 빼앗음`;
  return "";
}

function describeEvent(e: DuelEvent, names: Record<Seat, string>): string {
  const who = names[e.seat];
  const opp = names[otherSeat(e.seat)];
  switch (e.kind) {
    case "take":
      return `${who}: 토큰 ${e.count}개 획득${e.penalty ? ` ⚠️ 페널티${scrollNote(e.scrollFrom, opp)}` : ""}`;
    case "scrollUse":
      return `${who}: 📜 특권 스크롤 사용`;
    case "refill":
      return `${who}: 🔄 보드 보충${scrollNote(e.scrollFrom, opp)}`;
    case "reserve":
      return `${who}: 📥 카드 예약${e.gainedGold ? " + 황금" : " (황금 소진 — 카드만 예약)"}`;
    case "buy":
      return `${who}: 💰 카드 구매${e.goldSpent > 0 ? ` (황금 ${e.goldSpent}개 → 스탠드 반납)` : ""}${scrollNote(e.scrollFrom, who)}`;
    case "royal":
      return `${who}: 👑 왕실 카드 획득${scrollNote(e.scrollFrom, who)}`;
    case "steal":
      return `${who}: ✋ ${opp}의 ${TOKEN_LABEL[e.color]} 토큰 강탈!`;
    case "copy":
      return `${who}: ? ${TOKEN_LABEL[e.color]} 보너스 복사`;
    case "takeMatching":
      return `${who}: ⬇ ${TOKEN_LABEL[e.color]} 토큰 추가 획득`;
    case "discard":
      return `${who}: 초과 토큰 반납`;
    case "extraTurn":
      return `${who}: ↻ 추가 턴!`;
    case "pass":
      return `${who}: 할 수 있는 행동이 없어 턴 종료`;
  }
}

/**
 * The 3 situations in which taking/refilling hands the OPPONENT a scroll
 * (rulebook §3), always shown under the gem board. The case the current
 * selection would trigger lights up, so the penalty is visible before
 * confirming. Phones get a one-line chip version to keep the board tab
 * scroll-free.
 */
function PrivilegeGiftRules({ active }: { active: "pearl" | "triple" | null }) {
  const items = [
    {
      key: "pearl",
      icon: (
        <>
          <DuelToken color="pearl" className="h-3.5 w-3.5" />
          <DuelToken color="pearl" className="h-3.5 w-3.5" />
        </>
      ),
      full: "진주 토큰 2개를 가져올 때",
      short: "진주 2개",
    },
    {
      key: "triple",
      icon: (
        <>
          <DuelToken color="red" className="h-3.5 w-3.5" />
          <DuelToken color="red" className="h-3.5 w-3.5" />
          <DuelToken color="red" className="h-3.5 w-3.5" />
        </>
      ),
      full: "같은 색상의 기본 보석 토큰 3개를 가져올 때",
      short: "같은 색 3개",
    },
    {
      key: "refill",
      icon: <span className="text-[13px] leading-none">🔄</span>,
      full: "자신의 턴 시작 시 선택 행동으로 주머니의 토큰을 꺼내 게임 보드를 채울(리필할) 때",
      short: "보드 채우기",
    },
  ] as const;
  const on = (k: string) => active === k;
  return (
    <div
      className={`w-full rounded-xl border px-2 py-1 md:py-1.5 ${active ? "border-amber-300/70 bg-amber-400/10" : "border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white"}`}
    >
      <p className="text-[10px] font-black text-amber-200 md:text-[11px] light:text-amber-700">
        📜 상대에게 두루마리 1개를 주는 3가지 상황
        {active && (
          <span className="ml-1 text-amber-300">— 지금 선택이 해당돼요!</span>
        )}
      </p>
      {/* Phone: one chip row */}
      <div className="mt-0.5 flex flex-wrap gap-1 md:hidden">
        {items.map((it) => (
          <span
            key={it.key}
            className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[10px] font-bold ${on(it.key) ? "bg-amber-400 text-black" : "bg-black/40 text-white/75 light:bg-slate-100 light:text-slate-600"}`}
          >
            {it.icon}
            {it.short}
          </span>
        ))}
      </div>
      {/* Desktop: full sentences */}
      <ol className="mt-1 hidden flex-col gap-0.5 md:flex">
        {items.map((it, i) => (
          <li
            key={it.key}
            className={`flex items-center gap-1.5 rounded-md px-1 text-[11px] leading-snug ${on(it.key) ? "bg-amber-400 font-bold text-black" : "text-white/75 light:text-slate-600"}`}
          >
            <span className="w-3 shrink-0 font-mono text-[10px] opacity-70">
              {i + 1}
            </span>
            <span className="inline-flex shrink-0 items-center">{it.icon}</span>
            <span>{it.full}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Flies one gold coin between two screen rects (stand slot <-> a player's
 * dock) - a throwaway fixed-position DOM node driven by the Web Animations
 * API, so the physical "take / return gold" moment is visible without adding
 * React state or layout. Purely cosmetic; skipped under reduced motion.
 */
function flyGold(from: DOMRect, to: DOMRect, delayMs: number) {
  if (
    typeof window === "undefined" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  if (from.width === 0 || to.width === 0) return;
  const size = 26;
  const coin = document.createElement("div");
  Object.assign(coin.style, {
    position: "fixed",
    left: `${from.left + from.width / 2 - size / 2}px`,
    top: `${from.top + from.height / 2 - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "9999px",
    background:
      "radial-gradient(circle at 35% 30%, #fff4b8 0%, #f2b705 45%, #7a4a00 100%)",
    boxShadow:
      "0 0 14px rgba(251,191,36,0.9), inset 0 0 0 2px rgba(255,241,168,0.7)",
    zIndex: "60",
    pointerEvents: "none",
  });
  document.body.appendChild(coin);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const anim = coin.animate(
    [
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      {
        transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) scale(1.35) rotate(180deg)`,
        opacity: 1,
        offset: 0.5,
      },
      {
        transform: `translate(${dx}px, ${dy}px) scale(0.7) rotate(360deg)`,
        opacity: 0.2,
      },
    ],
    {
      duration: 750,
      delay: delayMs,
      easing: "cubic-bezier(.45,.05,.35,1)",
      fill: "both",
    },
  );
  anim.onfinish = () => coin.remove();
  anim.oncancel = () => coin.remove();
}

/**
 * Plucks one gem off the 2.5D board: a fixed-position copy of the cell's gem
 * art lifts out of its socket (the socket's shadow shrinks away beneath it),
 * hangs for a beat, then arcs into the taker's dock. Same throwaway
 * Web-Animations approach as flyGold; skipped under reduced motion.
 */
function pluckGem(gemHtml: string, from: DOMRect, to: DOMRect, delayMs: number) {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (from.width === 0 || to.width === 0) return;
  const size = Math.max(22, Math.min(56, from.width * 0.82));
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  const shadow = document.createElement("div");
  Object.assign(shadow.style, {
    position: "fixed",
    left: `${cx - size * 0.32}px`,
    top: `${cy + size * 0.3}px`,
    width: `${size * 0.64}px`,
    height: `${size * 0.2}px`,
    borderRadius: "50%",
    background: "rgba(0,0,0,.7)",
    filter: "blur(2px)",
    zIndex: "59",
    pointerEvents: "none",
  });
  const gem = document.createElement("div");
  gem.innerHTML = gemHtml;
  gem.setAttribute("aria-hidden", "true");
  Object.assign(gem.style, {
    position: "fixed",
    left: `${cx - size / 2}px`,
    top: `${cy - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    zIndex: "60",
    pointerEvents: "none",
  });
  const svg = gem.firstElementChild as HTMLElement | null;
  if (svg) Object.assign(svg.style, { width: "100%", height: "100%" });
  document.body.append(shadow, gem);
  const dx = to.left + to.width / 2 - cx;
  const dy = to.top + to.height / 2 - cy;
  const lift = -size * 0.75;
  const timing = { duration: 1050, delay: delayMs, easing: "cubic-bezier(.4,0,.3,1)", fill: "both" as const };
  const g = gem.animate(
    [
      { transform: "translate(0,0) scale(1)", filter: "drop-shadow(0 2px 2px rgba(0,0,0,.6))" },
      { transform: `translate(0,${lift}px) scale(1.3)`, filter: "drop-shadow(0 16px 8px rgba(0,0,0,.45)) drop-shadow(0 0 10px rgba(255,255,255,.55))", offset: 0.28 },
      { transform: `translate(0,${lift * 1.1}px) scale(1.3) rotate(-8deg)`, offset: 0.42 },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.55 + lift * 1.6}px) scale(1) rotate(8deg)`, offset: 0.7 },
      { transform: `translate(${dx}px, ${dy}px) scale(.45)`, opacity: 0.15 },
    ],
    timing,
  );
  const sh = shadow.animate(
    [
      { transform: "scale(1)", opacity: 1 },
      { transform: "scale(.55)", opacity: 0.35, offset: 0.28 },
      { transform: "scale(.4)", opacity: 0, offset: 0.5 },
      { transform: "scale(.4)", opacity: 0 },
    ],
    timing,
  );
  g.onfinish = g.oncancel = () => gem.remove();
  sh.onfinish = sh.oncancel = () => shadow.remove();
}

export default function SplendorDuelBoard({
  state,
  viewerSeat,
  names,
  opponentConnected,
  onAction,
  onLeave,
  onRematch,
  onOpenRulebook,
}: {
  state: SplendorDuelState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  opponentConnected: boolean;
  onAction: (action: EngineAction) => void;
  onLeave: () => void;
  onRematch: () => void;
  onOpenRulebook: () => void;
}) {
  const isDesktop = useIsDesktop();
  const me = state.players[viewerSeat];
  const oppSeat = otherSeat(viewerSeat);
  const myTurn = state.activeSeat === viewerSeat && state.phase !== "gameOver";
  const canMain = myTurn && state.phase === "playing" && !state.mandatoryDone;
  const pendingHead =
    myTurn && state.phase === "resolving" ? state.pending[0] : undefined;

  const [selected, setSelected] = useState<number[]>([]);
  const [scrollMode, setScrollMode] = useState(false);
  const [sheet, setSheet] = useState<{
    card: DuelCard;
    level: Level;
    index?: number;
    fromReserved: boolean;
  } | null>(null);
  const [victoryClosed, setVictoryClosed] = useState(false);
  const [mobileTab, setMobileTab] = useState<"board" | "market">("board");
  // A reservation waiting for the player to pick WHICH gold cell to take (only when 2+ gold are on the board).
  const [reservePick, setReservePick] = useState<{ level: Level; marketIndex?: number } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const bagRef = useRef<HTMLSpanElement>(null);
  const marketRef = useRef<HTMLElement>(null);
  const p1DockRef = useRef<HTMLDivElement>(null);
  const p2DockRef = useRef<HTMLDivElement>(null);

  // Gems leaving the board (line take, scroll, matching-token ability) are
  // plucked up and flown to the taker's dock. Found by diffing the grid — the
  // engine's lastEvent can be overwritten by a follow-up event in the same
  // action. Each gem's art is snapshotted while it's still on the board.
  // Layout effect so the copy appears in the same frame the cell empties.
  const prevGridRef = useRef(state.grid);
  const gemArtRef = useRef(new Map<number, string>());
  useLayoutEffect(() => {
    const prev = prevGridRef.current;
    const now = state.grid;
    prevGridRef.current = now;
    const art = gemArtRef.current;
    const nextArt = new Map<number, string>();
    boardRef.current?.querySelectorAll("[data-cell]").forEach((el) => {
      const svg = el.querySelector("svg");
      if (svg) nextArt.set(Number(el.getAttribute("data-cell")), svg.outerHTML);
    });
    gemArtRef.current = nextArt;
    if (prev === now || now.some((t, i) => t && !prev[i])) return; // refill / new game
    // Gold is already flown by the reserve effect below.
    const taken = prev.flatMap((t, i) => (t && t !== "gold" && !now[i] ? [i] : []));
    if (taken.length === 0 || taken.length > 3) return;
    const seat = state.lastEvent?.seat ?? state.activeSeat;
    const to = (seat === "p1" ? p1DockRef : p2DockRef).current?.getBoundingClientRect();
    if (!to) return;
    taken.forEach((cell, k) => {
      const html = art.get(cell);
      const from = boardRef.current?.querySelector(`[data-cell="${cell}"]`)?.getBoundingClientRect();
      if (html && from) pluckGem(html, from, to, k * 130);
    });
  }, [state.grid, state.lastEvent, state.activeSeat]);

  // Reset local UI selection whenever the turn/phase moves on — "compare
  // during render" pattern (no setState-in-effect), same as the rest of this
  // codebase.
  const turnKey = `${state.turnNumber}:${state.phase}:${state.eventSeq}`;
  const [seenTurnKey, setSeenTurnKey] = useState(turnKey);
  if (seenTurnKey !== turnKey) {
    setSeenTurnKey(turnKey);
    setSelected([]);
    setScrollMode(false);
    setSheet(null);
    setReservePick(null);
    if (state.phase !== "gameOver") setVictoryClosed(false);
    if (pendingHead?.kind === "takeToken") setMobileTab("board");
  }

  // Royal claims are detected from the royals count (the "royal" event itself can be overwritten by a
  // following "extraTurn" event in the same action), ability banners from each new engine event.
  const royalsKey = `${state.players.p1.royals.length},${state.players.p2.royals.length}`;
  const [seenRoyalsKey, setSeenRoyalsKey] = useState(royalsKey);
  const [ceremony, setCeremony] = useState<{ royal: RoyalCard; seat: Seat; key: number; quick: boolean } | null>(null);
  const [seenAlertSeq, setSeenAlertSeq] = useState(state.eventSeq);
  const [alert, setAlert] = useState<(AbilityAlert & { key: number }) | null>(null);
  if (seenRoyalsKey !== royalsKey || seenAlertSeq !== state.eventSeq) {
    let claimed: { royal: RoyalCard; seat: Seat } | null = null;
    if (seenRoyalsKey !== royalsKey) {
      const [a, b] = seenRoyalsKey.split(",").map(Number);
      setSeenRoyalsKey(royalsKey);
      for (const [seat, before] of [["p1", a], ["p2", b]] as [Seat, number][]) {
        const royals = state.players[seat].royals;
        if (royals.length > before) claimed = { royal: royals[royals.length - 1], seat };
      }
      // The claimer now has a choice waiting (steal target, discard…) → short cut so it isn't covered for long.
      const choiceWaiting = !!claimed && claimed.seat === viewerSeat && state.phase === "resolving" && state.activeSeat === viewerSeat;
      if (claimed) setCeremony({ ...claimed, key: state.eventSeq, quick: choiceWaiting });
    }
    if (seenAlertSeq !== state.eventSeq) {
      setSeenAlertSeq(state.eventSeq);
      const e = state.lastEvent;
      const next = e ? abilityAlertFor(e, state, names, viewerSeat) : null;
      // The ceremony already announces a royal's own extra turn.
      if (next && !(claimed && e?.kind === "extraTurn")) setAlert({ ...next, key: state.eventSeq });
    }
  }

  // Lute BGM plays while the board is mounted (and BGM is unmuted).
  useEffect(() => {
    const sound = getSplendorDuelSound();
    sound.setBgmWanted(true);
    return () => sound.setBgmWanted(false);
  }, []);
  // Late game (either player ≥50/70/85% of a win condition) → faster, denser BGM.
  const tension = matchTension(state);
  useEffect(() => {
    getSplendorDuelSound().setTension(tension);
  }, [tension]);

  // Sound for every new engine event; skip whatever event was already there on mount/resync.
  const lastSoundSeq = useRef(state.eventSeq);
  const lastRoyalsSound = useRef(state.players.p1.royals.length + state.players.p2.royals.length);
  useEffect(() => {
    if (state.eventSeq === lastSoundSeq.current) return;
    lastSoundSeq.current = state.eventSeq;
    const e = state.lastEvent;
    if (!e) return;
    playDuelEventSound(e);
    const royalsNow = state.players.p1.royals.length + state.players.p2.royals.length;
    if (royalsNow > lastRoyalsSound.current && e.kind !== "royal") playDuelEventSound({ kind: "royal", seat: e.seat, royalId: "", scrollFrom: null });
    lastRoyalsSound.current = royalsNow;
    // Physical gold: the picked board cell -> reserver's dock, or spender's dock -> the bag.
    // The phone market tab hides the board (cells + bag counter) - fall back to the market's rect.
    const visible = (el: Element | null | undefined) => {
      const r = el?.getBoundingClientRect();
      return r && r.width > 0 ? r : marketRef.current?.getBoundingClientRect();
    };
    const dockRect = (seat: Seat) =>
      (seat === "p1" ? p1DockRef : p2DockRef).current?.getBoundingClientRect();
    if (e.kind === "reserve" && e.goldCell !== null) {
      const from = visible(
        boardRef.current?.querySelector(`[data-cell="${e.goldCell}"]`),
      );
      const to = dockRect(e.seat);
      if (from && to) flyGold(from, to, 0);
    }
    const back =
      e.kind === "buy"
        ? e.goldSpent
        : e.kind === "discard"
          ? e.goldReturned
          : 0;
    for (let k = 0; k < back; k++) {
      const from = dockRect(e.seat);
      const to = visible(bagRef.current);
      if (from && to) flyGold(from, to, k * 140);
    }
  }, [state.eventSeq, state.lastEvent, state.players]);
  const wasOver = useRef(state.phase === "gameOver");
  useEffect(() => {
    if (state.phase === "gameOver" && !wasOver.current) playDuelVictorySound();
    wasOver.current = state.phase === "gameOver";
  }, [state.phase]);

  const validMoves = useMemo(
    () => (myTurn ? getValidMoves(state, viewerSeat) : []),
    [state, viewerSeat, myTurn],
  );
  const mustPass =
    canMain && validMoves.length === 1 && validMoves[0].type === "pass";
  const selectionValid =
    selected.length > 0 && isValidSelection(selected, state.grid);
  const penalty =
    selectionValid && selectionGivesPrivilege(selected, state.grid);
  // Which of the 3 "opponent gets a scroll" cases the current selection hits.
  const penaltyKind: "pearl" | "triple" | null = !penalty
    ? null
    : selected.filter((i) => state.grid[i] === "pearl").length >= 2
      ? "pearl"
      : "triple";
  const canRefill =
    canMain && state.bag.length > 0 && state.grid.some((t) => t === null);

  const takeTargets = useMemo(
    () =>
      pendingHead?.kind === "takeToken"
        ? new Set(
            state.grid.flatMap((t, i) => (t === pendingHead.color ? [i] : [])),
          )
        : undefined,
    [pendingHead, state.grid],
  );

  const goldCells = useMemo(
    () => new Set(state.grid.flatMap((t, i) => (t === "gold" ? [i] : []))),
    [state.grid],
  );

  /**
   * Reserve entry point (sheet button or deck tap). With gold on the board
   * the player must take one gold cell: 0 gold -> card only, exactly 1 ->
   * that one automatically, 2+ -> ask which one on the board.
   */
  function startReserve(level: Level, marketIndex?: number) {
    const golds = [...goldCells];
    if (golds.length <= 1) {
      onAction({ type: "reserveCard", seat: viewerSeat, level, marketIndex, goldCell: golds[0] });
      return;
    }
    setSheet(null);
    setSelected([]);
    setScrollMode(false);
    setReservePick({ level, marketIndex });
    setMobileTab("board");
  }

  function onCellClick(cell: number) {
    const sound = getSplendorDuelSound();
    if (reservePick) {
      if (goldCells.has(cell)) {
        sound.goldPick();
        onAction({ type: "reserveCard", seat: viewerSeat, ...reservePick, goldCell: cell });
      }
      return;
    }
    if (state.grid[cell] === "gold") return;
    if (pendingHead?.kind === "takeToken") {
      if (takeTargets?.has(cell))
        onAction({ type: "resolveTakeToken", seat: viewerSeat, cell });
      return;
    }
    if (!canMain) return;
    if (scrollMode) {
      onAction({ type: "useScroll", seat: viewerSeat, cell });
      return;
    }
    // Instant crystal ping on picking a gem (not on un-picking) — before the engine confirms anything.
    if (!selected.includes(cell)) sound.gemPick();
    setSelected((prev) => {
      if (prev.includes(cell)) return prev.filter((c) => c !== cell);
      const next = [...prev, cell];
      if (next.length > 3) return [cell];
      return next;
    });
  }

  let status: string;
  if (state.phase === "gameOver") status = `${names[state.winner!]} 승리!`;
  else if (!myTurn)
    status = `${names[state.activeSeat]}의 차례${opponentConnected ? "" : " (연결 끊김)"}`;
  else if (pendingHead?.kind === "takeToken")
    status = `⬇ 보드에서 ${TOKEN_LABEL[pendingHead.color]} 토큰 1개를 고르세요`;
  else if (state.phase === "resolving") status = "능력/정리 단계를 처리하세요";
  else if (scrollMode) status = "📜 가져올 토큰 1개를 고르세요 (황금 제외)";
  else if (reservePick) status = "🪙 가져올 황금 1개를 보드에서 고르세요 (예약 중)";
  else status = "내 차례 — 토큰 선택 또는 카드 구매/예약";

  const lastEvent = state.lastEvent;

  // Which beginner-guide card the right panel should spotlight right now.
  let guideFocus: GuideTopic | null = null;
  if (pendingHead) {
    guideFocus = {
      stealToken: "steal",
      copyBonus: "abilities",
      takeToken: "abilities",
      chooseRoyal: "royal",
      discard: "limit",
    }[pendingHead.kind] as GuideTopic;
  } else if (canMain) {
    guideFocus = scrollMode
      ? "scroll"
      : selected.length > 0
        ? "gems"
        : sheet
          ? sheet.fromReserved
            ? "buy"
            : "reserve"
          : "gems";
  }

  const boardSection = (
    <section
      className={`${isDesktop || mobileTab === "board" ? "flex" : "hidden"} flex-col items-center gap-1.5 rounded-3xl border border-white/10 bg-black/40 p-1.5 md:col-span-5 md:gap-2 md:p-2 light:border-slate-200 light:bg-white/70`}
    >
      <div className="flex w-full flex-wrap items-center justify-between gap-y-1 px-1 text-[10px] font-bold tracking-widest text-amber-300/80">
        <span className="font-serif whitespace-nowrap">GEM BOARD</span>
        <span className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5">
          <span
            className="inline-flex items-center gap-0.5 rounded-full border border-amber-400/40 bg-black/40 px-1.5 font-mono whitespace-nowrap text-amber-200 light:border-amber-500/40 light:bg-amber-50 light:text-amber-700"
            title="보드 25칸 위의 황금 수 — 카드를 예약할 때만 1개 가져올 수 있어요"
          >
            <DuelToken color="gold" className="h-3 w-3" />
            {goldOnBoard(state)}/{GOLD_SUPPLY}
          </span>
          <span
            ref={bagRef}
            className="font-mono whitespace-nowrap text-white/55 light:text-slate-400"
            title="주머니 · 공용 스크롤"
          >
            👝{state.bag.length} · 📜{state.tableScrolls}
          </span>
        </span>
      </div>
      <div ref={boardRef} className="mx-auto w-full max-w-[20dvh] md:max-w-none">
        <SpiralGridBoard
          grid={state.grid}
          selected={selected}
          selectable={
            pendingHead?.kind === "takeToken"
              ? (takeTargets ?? new Set())
              : reservePick
                ? goldCells
                : canMain
                  ? null
                  : new Set()
          }
          highlight={reservePick ? goldCells : takeTargets}
          onCellClick={
            canMain || pendingHead?.kind === "takeToken"
              ? onCellClick
              : undefined
          }
        />
      </div>
      {canMain && (
        <div className="flex w-full flex-wrap items-center justify-center gap-1.5">
          {reservePick && (
            <button
              onClick={() => setReservePick(null)}
              className="rounded-lg border border-amber-300/60 px-2 py-1 text-[11px] font-bold text-amber-200"
            >
              예약 취소
            </button>
          )}
          <button
            onClick={() => {
              setScrollMode((m) => !m);
              setSelected([]);
            }}
            disabled={me.scrolls === 0}
            className={`rounded-lg border px-2 py-1 text-[11px] font-bold disabled:opacity-30 ${scrollMode ? "border-amber-300 bg-amber-400 text-black" : "border-amber-500/40 text-amber-200 light:text-amber-700"}`}
          >
            📜 두루마리 쓰기 ({me.scrolls})
          </button>
          <button
            onClick={() => onAction({ type: "refillBoard", seat: viewerSeat })}
            disabled={!canRefill}
            title="주머니의 토큰으로 빈칸을 채웁니다. 상대가 스크롤 1개를 얻습니다."
            className="rounded-lg border border-white/15 px-2 py-1 text-[11px] font-bold text-white/80 disabled:opacity-30 light:text-slate-700"
          >
            🔄 보드 채우기 (상대 📜+1)
          </button>
          {selected.length > 0 && (
            <>
              <button
                onClick={() =>
                  onAction({
                    type: "takeTokens",
                    seat: viewerSeat,
                    cells: selected,
                  })
                }
                disabled={!selectionValid}
                className="rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 px-3 py-1 text-[11px] font-black text-black disabled:opacity-30"
              >
                ✓ {selected.length}개 가져오기
              </button>
              <button
                onClick={() => setSelected([])}
                className="rounded-lg px-2 py-1 text-[11px] text-white/50"
              >
                취소
              </button>
            </>
          )}
          {mustPass && (
            <button
              onClick={() => onAction({ type: "pass", seat: viewerSeat })}
              className="rounded-lg border border-rose-400/40 px-2 py-1 text-[11px] text-rose-200"
            >
              턴 넘기기
            </button>
          )}
        </div>
      )}
      {selected.length > 0 && !selectionValid && (
        <p className="text-[11px] font-bold text-rose-300">
          ❌ 잘못된 선택 — 가로/세로/대각선으로 붙어 있는 1~3개만 가능
        </p>
      )}
      <PrivilegeGiftRules active={penaltyKind} />
    </section>
  );

  const marketSection = (
    <section
      ref={marketRef}
      className={`${isDesktop || mobileTab === "market" ? "block" : "hidden"} rounded-3xl border border-white/10 bg-black/30 p-2 md:col-span-7 light:border-slate-200 light:bg-white/70`}
    >
      <CardMarket
        state={state}
        viewer={me}
        crownsToRoyal={crownsToNextRoyal(state, viewerSeat)}
        oppCrownsToRoyal={crownsToNextRoyal(state, oppSeat)}
        compact={!isDesktop}
        isAffordable={(c) => canMain && canAfford(c, me)}
        onCardClick={
          canMain
            ? (card, level, index) =>
                setSheet({ card, level, index, fromReserved: false })
            : undefined
        }
        onDeckClick={
          canMain && me.reserved.length < RESERVE_LIMIT
            ? (level) => startReserve(level)
            : undefined
        }
      />
      {canMain && (
        <p className="mt-1.5 hidden text-center text-[10px] text-white/55 md:block light:text-slate-400">
          카드를 눌러 구매/예약 · 덱을 누르면 맨 위 카드를 비공개 예약
        </p>
      )}
    </section>
  );

  return (
    <div
      className="xl:grid xl:grid-cols-[200px_minmax(0,1fr)_236px] xl:items-start xl:gap-3"
      onPointerDown={() => getSplendorDuelSound().unlock()}
    >
      <MyTurnOverlay isMyTurn={myTurn} />
      <aside className="sticky top-20 hidden max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-3xl border border-amber-500/20 bg-stone-950/80 p-3 xl:block light:border-amber-500/30 light:bg-white/80">
        <VictoryPanel state={state} viewerSeat={viewerSeat} names={names} />
      </aside>
      <EdgeDrawer side="left" label="🏆 승리 조건">
        <VictoryPanel state={state} viewerSeat={viewerSeat} names={names} />
      </EdgeDrawer>
      <div
        className="relative flex flex-col gap-1.5 rounded-3xl border border-amber-500/20 p-2 md:gap-2 text-white select-none sm:p-3 light:border-amber-500/30 light:text-slate-900"
        style={{
          background:
            "radial-gradient(ellipse at 50% 0%, rgba(120,53,15,0.35) 0%, transparent 55%), linear-gradient(180deg, #0c0a09 0%, #0a0a0f 100%)",
        }}
      >
        <style>{`
        @keyframes sd-toast { 0% { opacity: 0; transform: translateY(-6px); } 10%, 80% { opacity: 1; transform: none; } 100% { opacity: 0; } }
        @keyframes sd-pop { 0% { opacity: 0; transform: scale(0.8); } 60% { transform: scale(1.04); } 100% { opacity: 1; transform: none; } }
        .sd-victory-pop { animation: sd-pop 0.5s cubic-bezier(.2,.9,.3,1.2) both; }
      `}</style>
        {alert && <AbilityToast key={alert.key} icon={alert.icon} title={alert.title} detail={alert.detail} mine={alert.mine} onDone={() => setAlert(null)} />}
        {ceremony && (
          <RoyalCeremony
            key={ceremony.key}
            royal={ceremony.royal}
            who={names[ceremony.seat]}
            isMe={ceremony.seat === viewerSeat}
            quick={ceremony.quick}
            onDone={() => setCeremony(null)}
          />
        )}

        <div ref={oppSeat === "p1" ? p1DockRef : p2DockRef}>
          <PlayerDock
            player={state.players[oppSeat]}
            name={names[oppSeat]}
            isMe={false}
            isActive={
              state.activeSeat === oppSeat && state.phase !== "gameOver"
            }
            compact={!isDesktop}
          />
        </div>

        <div className="flex items-center justify-between gap-2 px-1">
          <p
            className={`min-w-0 text-xs leading-tight font-bold break-keep max-sm:line-clamp-2 sm:truncate ${myTurn ? "text-amber-200 light:text-amber-700" : "text-white/60 light:text-slate-500"}`}
          >
            {status}
          </p>
          <span className="flex min-w-0 shrink items-center gap-2">
            {lastEvent && (
              <p
                key={state.eventSeq}
                className="truncate text-[10px] text-white/70 light:text-slate-600"
                style={{ animation: "sd-toast 3.5s ease forwards" }}
              >
                {describeEvent(lastEvent, names)}
              </p>
            )}
            <DuelSoundHud tension={tension} />
            <button
              data-bar-dup="rules"
              onClick={onOpenRulebook}
              className="shrink-0 rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-white/50 hover:border-white/25 light:border-slate-200 light:text-slate-500"
            >
              📖 룰북
            </button>
          </span>
        </div>

        {!isDesktop && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-0.5 light:bg-slate-100">
            {(["board", "market"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setMobileTab(t)}
                className={`rounded-lg py-1.5 text-xs font-bold ${mobileTab === t ? "bg-amber-400 text-black" : "text-white/60 light:text-slate-500"}`}
              >
                {t === "board" ? "💎 보석 보드" : "🃏 카드 마켓"}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
          {boardSection}
          {marketSection}
        </div>

        <div ref={viewerSeat === "p1" ? p1DockRef : p2DockRef}>
          <PlayerDock
            player={me}
            name={names[viewerSeat]}
            isMe
            isActive={myTurn}
            crownsToRoyal={crownsToNextRoyal(state, viewerSeat)}
            compact={!isDesktop}
            canBuyReserved={(c) => canMain && canAfford(c, me)}
            onReservedClick={
              canMain
                ? (card) =>
                    setSheet({ card, level: card.level, fromReserved: true })
                : undefined
            }
          />
        </div>

        {sheet && canMain && (
          <CardActionSheet
            card={sheet.card}
            player={me}
            fromReserved={sheet.fromReserved}
            canReserve={me.reserved.length < RESERVE_LIMIT}
            goldLeft={goldCells.size}
            onClose={() => setSheet(null)}
            onBuy={() =>
              onAction({
                type: "buyCard",
                seat: viewerSeat,
                cardId: sheet.card.id,
                source: sheet.fromReserved ? "reserved" : "market",
              })
            }
            onReserve={() => startReserve(sheet.level, sheet.index)}
          />
        )}

        {pendingHead && pendingHead.kind !== "takeToken" && (
          <PendingPanel
            key={`${state.eventSeq}:${pendingHead.kind}`}
            state={state}
            seat={viewerSeat}
            onAction={onAction}
            // Every choice sheet (card or royal ability, discard…) lights up — after the ceremony if one is covering it.
            spotlight={!ceremony}
          />
        )}

        {state.phase === "gameOver" && !victoryClosed && (
          <VictoryModal
            state={state}
            viewerSeat={viewerSeat}
            names={names}
            onRematch={onRematch}
            onLeave={onLeave}
            onClose={() => setVictoryClosed(true)}
          />
        )}
        {state.phase === "gameOver" && victoryClosed && (
          <div className="flex justify-center gap-2">
            <button
              onClick={onRematch}
              className="rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-black"
            >
              🔁 다시 하기
            </button>
            <button
              onClick={onLeave}
              className="rounded-xl border border-white/15 px-4 py-2 text-sm text-white/70"
            >
              나가기
            </button>
          </div>
        )}
      </div>
      <aside className="sticky top-20 hidden max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-3xl border border-amber-500/20 bg-stone-950/80 p-3 xl:block light:border-amber-500/30 light:bg-white/80">
        <BeginnerGuide focus={guideFocus} />
      </aside>
      <EdgeDrawer side="right" label="📘 도움말">
        <BeginnerGuide focus={guideFocus} />
      </EdgeDrawer>
    </div>
  );
}
