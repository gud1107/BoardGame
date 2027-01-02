"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSoundCues, useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { useHeldMinHeight } from "@/lib/useHeldMinHeight";
import { flashScreen, haptic, hurtVignette, punchElement, reducedMotion, shakeElement } from "@/games/shared/impact";
import { activeSeats, canPlay, CATCH_PENALTY, effectOf, isActive, topCard, type EngineAction, type GameState, type Rec, type Seat } from "./engine";
import { attackPower, cardLabel, isJoker, rankLabel, rankOf, SUIT_NAMES, SUIT_SYMBOLS, suitOf } from "./cards";
import { bloom, burst, centerIn, confetti, FLY_EASE, FLY_MS, flyBacks, popText, putBack, shoot, throwCard, wobble, zoomOf, type Flight, type Pt } from "./fx";
import { getOneCardSound, oneCardIntensity, oneCardSoundCues } from "./oneCardSound";
import OneCardTable, { TurnBar } from "./OneCardTable";
import PlayingCard, { SeatDot } from "./PlayingCard";
import { jumpedSeat, turnOrder } from "./turnOrder";

export interface OneCardBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (action: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/15 bg-[#071f15] p-2 text-white shadow-lg sm:p-2.5";
const H = "mb-1.5 flex items-center justify-between gap-2 text-sm font-bold text-white";

/** A lost request is sent again after this long, and the hand unlocks after twice that. */
const RESEND_MS = 1700;
/** dragging a card up this far (or onto the table) throws it */
const THROW_PX = 46;

/** What just happened, for the middle of the table (the log line plus who a J jumped). */
function captionOf(v: GameState, nameOf: (s: Seat) => string, me: Seat): string {
  const r = v.log[0];
  if (!r) return v.first === undefined ? "" : `🚩 ${v.first === me ? "내가" : nameOf(v.first)} 먼저 시작해요`;
  const jumped = jumpedSeat(v, r);
  return jumped === null ? recLine(r, nameOf, me) : `${recLine(r, nameOf, me)} ${jumped === me ? "나를" : `${nameOf(jumped)}`} 건너뜀`;
}

/** One log line in Korean. */
export function recLine(r: Rec, nameOf: (s: Seat) => string, me: Seat): string {
  const who = r.seat === me ? "나" : nameOf(r.seat);
  switch (r.kind) {
    case "play": {
      const card = r.card ?? 0;
      const base = `${who} — ${cardLabel(card)}`;
      if (r.effect === "attack") return `💥 ${base} 공격! 다음 사람 +${r.count}장`;
      if (r.effect === "counter") return `⚔️ ${base} 받아치기! 누적 +${r.count}장`;
      if (r.effect === "block") return `🛡️ ${base}(으)로 공격을 막았어요`;
      if (r.effect === "skip") return `⏭️ ${base} 점프!`;
      if (r.effect === "reverse") return `🔄 ${base} 방향 전환`;
      if (r.effect === "again") return `🔁 ${base} 한 번 더!`;
      if (r.effect === "change") return `🎨 ${base} → ${SUIT_SYMBOLS[r.suit ?? 0]} ${SUIT_NAMES[r.suit ?? 0]}(으)로`;
      return `🃏 ${base}${r.armed ? " (원카드!)" : ""}`;
    }
    case "draw":
      if (r.reason === "attack") return `😵 ${who} — 공격을 받아 ${r.count}장 먹음${r.count !== r.wanted ? ` (덱이 모자라 ${r.wanted}장 중)` : ""}`;
      if (r.reason === "caught") return `🚨 ${who} — 원카드를 못 외쳐 ${r.count}장 먹음`;
      if (r.reason === "timeout") return `⌛ ${who} — 시간 초과, ${r.count}장 뽑음`;
      if (r.count === 0) return `🈳 ${who} — 뽑을 카드가 없어 넘김`;
      return `📥 ${who} — ${r.reason === "voluntary" ? "카드를 아끼고" : "낼 카드가 없어"} 1장 뽑음`;
    case "call":
      return `🙌 ${who} — 원카드!`;
    case "catch":
      return `🚨 ${who} — ${r.target === me ? "나" : nameOf(r.target ?? 0)}을(를) 잡았다!`;
    case "safe":
      return `😮‍💨 ${who} — 아무도 못 잡았어요`;
    case "reshuffle":
      return `🔀 덱이 떨어져 버린 카드 ${r.count}장을 섞었어요`;
    case "broke":
      return `💸 ${who} — 파산! (${r.count}장)`;
    case "out":
      return `🏁 ${who} — 손패를 다 털고 ${r.place}등!`;
    case "stall":
      return `🈳 아무도 낼 수도 뽑을 수도 없어 게임을 마쳐요`;
  }
}

export default function OneCardBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: OneCardBoardProps) {
  const sound = getOneCardSound;
  useSoundCues(v, sound, oneCardSoundCues);
  useSuiteBgm(sound, v.phase !== "ended", oneCardIntensity(v));
  const boardRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLButtonElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const handSlotRef = useHeldMinHeight<HTMLDivElement>();
  /** the card I just threw, already on its way while the table answers */
  const flightRef = useRef<Flight | null>(null);

  const nameOf = (seat: Seat) => names[seat] ?? `${seat + 1}번`;
  const ended = v.phase === "ended";
  const calling = v.phase === "call" && !!v.call;
  const myTurn = v.phase === "play" && v.turn === me && isActive(v, me);
  const secLeft = deadlineMs && !ended ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const hand = useMemo(() => v.hands[me] ?? [], [v.hands, me]);
  const top = topCard(v);
  const imIn = isActive(v, me);

  // one tap = one action; block a second tap until the table answers
  const [sentStage, setSentStage] = useState(-1);
  const canAct = myTurn && sentStage !== v.stage;
  const [suitPick, setSuitPick] = useState<number | null>(null);
  const [armed, setArmed] = useState(false);
  const [armedTurn, setArmedTurn] = useState(-1);
  if (armed && armedTurn !== v.turns && !myTurn) {
    setArmed(false);
  }
  if (suitPick !== null && !myTurn) setSuitPick(null); // the clock ran out while choosing
  const sentActionRef = useRef<EngineAction | null>(null);
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const say = (text: string) => setNotice((n) => ({ id: (n?.id ?? 0) + 1, text }));
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 2200);
    return () => window.clearTimeout(id);
  }, [notice]);

  function send(a: EngineAction) {
    sentActionRef.current = a;
    setSentStage(v.stage);
    setNotice(null);
    onAction(a);
  }
  // no answer: send the same move once more (the stage number makes a repeat harmless), then give the hand back
  const onActionRef = useRef(onAction);
  useEffect(() => {
    onActionRef.current = onAction;
  });
  const waiting = myTurn && sentStage === v.stage;
  useEffect(() => {
    if (!waiting) return;
    const again = window.setTimeout(() => sentActionRef.current && onActionRef.current(sentActionRef.current), RESEND_MS);
    const unlock = window.setTimeout(() => {
      const f = flightRef.current;
      flightRef.current = null;
      if (f) putBack(f);
      setSentStage(-1);
      setNotice((n) => ({ id: (n?.id ?? 0) + 1, text: "📡 연결이 느려요 — 카드를 다시 내 주세요" }));
    }, RESEND_MS * 2);
    return () => {
      window.clearTimeout(again);
      window.clearTimeout(unlock);
    };
  }, [waiting]);

  const cardEl = (card: number) => handRef.current?.querySelector<HTMLElement>(`[data-oc-card="${card}"]`) ?? null;

  /** Throw the card at once; the real state catches up with it. `drag` = how far the finger already moved it. */
  function launch(card: number, drag: Pt) {
    const el = cardEl(card);
    const layer = layerRef.current;
    const pile = topRef.current;
    if (!el || !layer || !pile || reducedMotion()) return;
    flightRef.current = throwCard(layer, el, pile, card, drag);
  }
  function playCard(card: number, suit: number | undefined, drag: Pt) {
    launch(card, drag);
    send({ type: "PLAY", seat: me, stage: v.stage, card, ...(suit !== undefined ? { suit } : {}), ...(armed && hand.length === 2 ? { call: true } : {}) });
    setArmed(false);
  }
  /** Returns false when the card stays in the hand. */
  function tryCard(card: number, drag: Pt = { x: 0, y: 0 }): boolean {
    if (!canAct) {
      if (!myTurn && !ended) {
        sound().play("invalid");
        say(calling ? "✋ 원카드 시간이 끝나면 낼 수 있어요" : `✋ 아직 ${nameOf(v.turn)} 차례예요`);
      }
      return false;
    }
    if (!canPlay(v, card)) {
      sound().play("invalid");
      const el = cardEl(card);
      if (el) wobble(el);
      say(v.pending > 0 ? `🚫 ${cardLabel(card)}로는 공격을 못 막아요` : `🚫 ${cardLabel(card)}는 못 내요 — ${SUIT_SYMBOLS[v.suit ?? 0]} 무늬나 ${rankLabel(rankOf(top))}만 낼 수 있어요`);
      return false;
    }
    sound().play("select");
    haptic(12);
    if (effectOf(v, card) === "change") {
      setSuitPick(card);
      return false;
    }
    playCard(card, undefined, drag);
    return true;
  }
  function pickSuit(suit: number) {
    if (suitPick === null || !canAct) return setSuitPick(null);
    playCard(suitPick, suit, { x: 0, y: 0 });
    setSuitPick(null);
  }
  function drawCard() {
    if (!canAct) return;
    sound().play("select");
    send({ type: "DRAW", seat: me, stage: v.stage });
  }
  const [sentCall, setSentCall] = useState(-1);
  function pressCall() {
    if (!calling || sentCall === v.stage || !imIn) return;
    setSentCall(v.stage);
    onAction({ type: v.call!.seat === me ? "CALL" : "CATCH", seat: me, stage: v.stage });
  }
  // the window is only 3 s long: a press that got lost can be made again after one
  useEffect(() => {
    if (sentCall < 0) return;
    const id = window.setTimeout(() => setSentCall(-1), 1000);
    return () => window.clearTimeout(id);
  }, [sentCall]);

  // start riffle, my-turn chime, last-5-s tick
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (v.seq === 0) sound().play("deal");
  }, [v.seq, sound]);
  const turnRef = useRef(-1);
  useEffect(() => {
    if (myTurn && turnRef.current !== v.turns) {
      turnRef.current = v.turns;
      sound().play("myTurn");
    }
  }, [myTurn, v.turns, sound]);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myTurn || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myTurn, secLeft, sound]);

  // hand: cards slide into the gap a played card leaves, and new ones come off the deck
  const spotsRef = useRef(new Map<number, Pt>());
  useLayoutEffect(() => {
    const box = handRef.current;
    const before = spotsRef.current;
    const after = new Map<number, Pt>();
    const deck = deckRef.current;
    const calm = reducedMotion();
    let fresh = 0;
    for (const el of box?.querySelectorAll<HTMLElement>("[data-oc-card]") ?? []) {
      const id = Number(el.dataset.ocCard);
      const spot = { x: el.offsetLeft, y: el.offsetTop };
      after.set(id, spot);
      if (calm || !box) continue;
      const was = before.get(id);
      if (was) {
        if (was.x !== spot.x || was.y !== spot.y) el.animate([{ transform: `translate(${was.x - spot.x}px,${was.y - spot.y}px)` }, { transform: "none" }], { duration: 280, easing: FLY_EASE });
      } else if (deck) {
        const from = centerIn(box, deck);
        const to = centerIn(box, el);
        el.animate(
          [
            { transform: `translate(${from.x - to.x}px,${from.y - to.y}px) rotate(-14deg) scale(.8)`, opacity: 0.2 },
            { transform: "none", opacity: 1 },
          ],
          { duration: 400, delay: fresh++ * 55, easing: FLY_EASE, fill: "backwards" },
        );
      }
    }
    spotsRef.current = after;
  }, [hand]);

  // table effects for the newest records: flights, hits, shake, flash, vibration (no state here)
  const fxIdRef = useRef(v.log[0]?.id ?? -1);
  const newestId = v.log[0]?.id ?? -1;
  useLayoutEffect(() => {
    const fresh = v.log.filter((r) => r.id > fxIdRef.current).reverse();
    fxIdRef.current = newestId;
    const layer = layerRef.current;
    const pile = topRef.current;
    const deck = deckRef.current;
    const flight = fresh.length > 0 ? flightRef.current : null;
    if (flight) {
      flightRef.current = null;
      // the clock beat my throw: the card is still in my hand, so put it back
      if (!fresh.some((r) => r.kind === "play" && r.seat === me && r.card === flight.card)) putBack(flight);
    }
    if (fresh.length === 0 || fresh.length > 8 || !layer || !pile || !deck) return; // nothing new, or a reconnect sync
    for (const a of pile.getAnimations()) a.cancel();
    const mid = centerIn(layer, pile);
    const seatAt = (seat: Seat): Pt => {
      const el = layer.parentElement?.querySelector(`[data-oc-seat="${seat}"]`);
      return el ? centerIn(layer, el) : mid;
    };
    const handAt = (): Pt => (handRef.current ? centerIn(layer, handRef.current) : seatAt(me));
    const calm = reducedMotion();
    const land = calm ? 0 : FLY_MS * 0.7;
    const lastPlayed = fresh.filter((r) => r.kind === "play").at(-1);
    for (const r of fresh) {
      if (r.kind === "play") {
        const mine = r.seat === me;
        if (r === lastPlayed && !calm) {
          const thrown = mine && flight?.card === r.card ? flight : null;
          const from = thrown ? thrown.from : mine ? handAt() : seatAt(r.seat);
          const spin = thrown ? 0 : r.seat % 2 ? 24 : -24;
          const anim = pile.animate([{ transform: `translate(${from.x - mid.x}px,${from.y - mid.y}px) rotate(${spin}deg) scale(${mine ? 0.9 : 0.6})` }, { transform: "none" }], { duration: FLY_MS, easing: FLY_EASE });
          if (thrown) anim.currentTime = Math.min(FLY_MS, Number(thrown.anim.currentTime ?? FLY_MS));
        }
        const power = r.card !== undefined ? attackPower(r.card) : 0;
        const landed = (fn: () => void) => window.setTimeout(fn, land);
        landed(() => punchElement(pile, r.effect === "normal" ? 0.35 : 0.8));
        if (r.effect === "attack" || r.effect === "counter") {
          const total = r.count ?? power;
          const color = r.card === 53 ? "#e879f9" : "#fb7185";
          burst(layer, mid, color, Math.min(1, power / 7), land);
          if (r.effect === "counter") popText(layer, { x: mid.x, y: mid.y - 46 }, "받아치기!", "#fde047", land, 24);
          if (v.pending > 0 && r === lastPlayed) shoot(layer, mid, seatAt(v.turn), total, land + 120);
          landed(() => {
            shakeElement(boardRef.current, Math.min(1, 0.25 + total / 12));
            if (v.phase === "play" && v.turn === me && v.pending > 0) flashScreen("#f43f5e", 0.12 + Math.min(0.25, total / 40), 220);
            else if (r.card !== undefined && isJoker(r.card)) flashScreen(r.card === 53 ? "#e879f9" : "#e2e8f0", 0.2, 220);
          });
          if (mine) haptic(25);
        } else if (r.effect === "block") {
          burst(layer, mid, "#38bdf8", 0.5, land);
          bloom(layer, mid, "🛡️", "#38bdf8", land);
          popText(layer, { x: mid.x, y: mid.y - 46 }, "막았다!", "#7dd3fc", land);
          landed(() => flashScreen("#38bdf8", 0.14, 200));
        } else if (r.effect === "skip") {
          const jumped = jumpedSeat(v, r);
          if (jumped !== null) {
            const at = seatAt(jumped);
            burst(layer, at, "#fbbf24", 0.2, land);
            popText(layer, at, "점프!", "#fcd34d", land);
          }
        } else if (r.effect === "reverse") {
          bloom(layer, mid, v.dir === 1 ? "↻" : "↺", "#0284c7", land, v.dir === 1 ? 260 : -260);
          popText(layer, { x: mid.x, y: mid.y - 52 }, "방향 전환!", "#7dd3fc", land, 24);
        } else if (r.effect === "again") {
          const at = seatAt(r.seat);
          burst(layer, at, "#34d399", 0.3, land);
          popText(layer, at, "한 번 더!", "#6ee7b7", land);
        } else if (r.effect === "change") {
          const suit = r.suit ?? 0;
          bloom(layer, mid, SUIT_SYMBOLS[suit], suit === 1 || suit === 2 ? "#dc2626" : "#0b1220", land);
        }
      } else if (r.kind === "draw") {
        const n = r.count ?? 0;
        if (n === 0) continue;
        const hit = r.reason === "attack" || r.reason === "caught";
        if (r.seat !== me) flyBacks(layer, centerIn(layer, deck), seatAt(r.seat), n);
        popText(layer, seatAt(r.seat), `+${n}장`, hit ? "#fda4af" : "#ffffff", 260, hit ? 30 : 20);
        if (hit && r.seat === me) {
          hurtVignette(undefined, Math.min(0.85, 0.35 + n * 0.06));
          haptic(n >= 5 ? [60, 40, 60] : 40);
          shakeElement(boardRef.current, Math.min(1, 0.3 + n / 10));
        }
      } else if (r.kind === "call") {
        confetti(layer);
        burst(layer, seatAt(r.seat), "#fbbf24", 0.8);
        if (r.seat === me) haptic([30, 30, 50]);
      } else if (r.kind === "catch") {
        shakeElement(boardRef.current, 0.45);
        if (r.target !== undefined) burst(layer, seatAt(r.target), "#fb923c", 0.7);
        if (r.seat === me) haptic(30);
      } else if (r.kind === "broke") {
        shakeElement(boardRef.current, 0.9);
        burst(layer, seatAt(r.seat), "#a1a1aa", 1);
        if (r.seat === me) hurtVignette(undefined, 0.85);
      } else if (r.kind === "out") {
        confetti(layer, 28);
      }
    }
    if (v.phase === "ended" && v.winner === me) confetti(layer, 70);
  }, [newestId, v, me]);

  // banner for the newest notable event (render-time state update, no effect)
  const [banner, setBanner] = useState<{ id: number; rec: Rec } | null>(null);
  const [bannerSeen, setBannerSeen] = useState(newestId);
  if (newestId !== bannerSeen) {
    setBannerSeen(newestId);
    const notable = v.log.filter((r) => r.id > bannerSeen).find((r) => r.kind === "catch" || r.kind === "broke" || r.kind === "out" || r.kind === "call");
    if (notable && v.log.filter((r) => r.id > bannerSeen).length <= 8) setBanner({ id: notable.id, rec: notable });
  }
  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), 1500);
    return () => window.clearTimeout(id);
  }, [banner]);

  const playable = useMemo(() => new Set(myTurn ? hand.filter((c) => canPlay(v, c)) : []), [myTurn, hand, v]);
  // "who goes first" card, for the first moments of a new game only
  const [opening, setOpening] = useState(v.seq === 0);
  useEffect(() => {
    if (!opening) return;
    const id = window.setTimeout(() => setOpening(false), 2600);
    return () => window.clearTimeout(id);
  }, [opening]);
  const limit = v.options.bankrupt;
  const alive = activeSeats(v);

  return (
    <div ref={boardRef} className="relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_center,#14532d_0%,#0b3b24_55%,#06231a_100%)] p-2 text-white sm:p-3">
      <MyTurnOverlay isMyTurn={myTurn && !ended} sound={false} frequent />
      <style>{`
        @keyframes oc-banner{0%{transform:scale(.55);opacity:0}20%{transform:scale(1.1);opacity:1}32%{transform:scale(1)}85%{opacity:1}100%{opacity:0;transform:scale(.96)}}
        @keyframes oc-go{0%,100%{transform:translateX(-3px);opacity:.75}50%{transform:translateX(5px);opacity:1}}
        @keyframes oc-rays{from{transform:translate(-50%,-50%) rotate(0)}to{transform:translate(-50%,-50%) rotate(60deg)}}
        @keyframes oc-slam{0%{transform:scale(3) rotate(-14deg);opacity:0}16%{transform:scale(.92) rotate(-6deg);opacity:1}26%{transform:scale(1.06) rotate(-6deg)}34%,82%{transform:scale(1) rotate(-6deg);opacity:1}100%{transform:scale(1.12) rotate(-6deg);opacity:0}}
        @keyframes oc-fade{0%{opacity:0}14%,80%{opacity:1}100%{opacity:0}}
        @keyframes oc-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
        @keyframes oc-bar{from{transform:scaleX(1)}to{transform:scaleX(0)}}
        @keyframes oc-in{0%{transform:translateY(-6px);opacity:0}100%{transform:translateY(0);opacity:1}}
      `}</style>

      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
          <span className="text-xl">🃏</span>
          원카드
          <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-bold" title="진행 방향">
            {v.dir === 1 ? "↻ 시계 방향" : "↺ 반시계 방향"}
          </span>
          {limit > 0 && <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-bold">💸 {limit}장 파산</span>}
          {v.options.mode === "full" && <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-bold">🏃 끝까지</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <SuiteSoundHud suite={sound} icon="🃏" label="Card Club Swing" preview="call" />
          <button data-bar-dup="rules" onClick={onRulebook} className="rounded-full border border-white/40 px-2.5 py-1 text-xs font-bold text-white hover:border-white/40">
            📖 룰북
          </button>
        </div>
      </div>

      <TurnBar v={v} me={me} nameOf={nameOf} secLeft={secLeft} leftMs={deadlineMs && !ended ? Math.max(0, deadlineMs - nowMs) : null} />

      <OneCardTable v={v} me={me} nameOf={nameOf} caption={captionOf(v, nameOf, me)} canDraw={canAct} mustDraw={playable.size === 0} onDraw={drawCard} layerRef={layerRef} deckRef={deckRef} topRef={topRef}>
        {opening && !calling && <OpeningCard v={v} me={me} nameOf={nameOf} />}
        {banner && (banner.rec.kind === "call" ? <OneCardBurst key={banner.id} who={banner.rec.seat === me ? "나" : nameOf(banner.rec.seat)} /> : <EventBanner key={banner.id} rec={banner.rec} me={me} nameOf={nameOf} />)}
        {calling && <CallWindow key={v.stage} v={v} me={me} nameOf={nameOf} sent={sentCall === v.stage} onPress={pressCall} />}
        {suitPick !== null && <SuitPicker card={suitPick} hand={hand} onPick={pickSuit} onCancel={() => setSuitPick(null)} />}
      </OneCardTable>

      {/* my hand (the final table takes its place when the game ends) */}
      {ended ? (
        <FinalPanel v={v} me={me} nameOf={nameOf} onGameEnd={onGameEnd} />
      ) : (
        <div className={`${PANEL} ${myTurn ? "!border-amber-300 shadow-[0_0_18px_rgba(252,211,77,0.4)]" : ""}`}>
          <div className={H}>
            <span className="flex flex-wrap items-center gap-1.5">
              <SeatDot seat={me} name="나" />내 손패 {hand.length}장
              {limit > 0 && hand.length >= limit - 4 && imIn && <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs">⚠️ 파산까지 {limit - hand.length}장</span>}
            </span>
            {myTurn && hand.length === 2 && (
              <button
                type="button"
                onClick={() => {
                  setArmed((a) => !a);
                  setArmedTurn(v.turns);
                  sound().play("ui");
                }}
                className={`min-h-10 rounded-full border-2 px-3 text-sm font-black transition ${armed ? "border-white bg-amber-300 text-slate-950" : "animate-[oc-pulse_1.2s_ease-in-out_infinite] border-amber-300 bg-[#3a2a05] text-amber-200"}`}
                aria-pressed={armed}
              >
                {armed ? "✅ 외치며 낼게요" : "🙌 원카드 외치며 내기"}
              </button>
            )}
          </div>
          {!imIn ? (
            <p className="py-3 text-center text-sm text-white/90">{v.broke.includes(me) ? "💸 파산했어요 — 남은 판을 구경해요" : `🏁 ${v.out.indexOf(me) + 1}등으로 손패를 다 털었어요!`}</p>
          ) : (
            <div ref={handSlotRef}>
              <div ref={handRef} className="relative flex flex-wrap justify-center gap-x-1.5 gap-y-2 pt-1.5">
                {hand.map((c) => (
                  <HandCard key={c} card={c} small={hand.length > 8} playable={canAct && playable.has(c)} dim={myTurn && !playable.has(c)} hint={myTurn ? (playable.has(c) ? " — 낼 수 있어요" : " — 지금은 못 내요") : ""} onPlay={(drag) => tryCard(c, drag)} />
                ))}
              </div>
            </div>
          )}
          <p key={notice?.id ?? "hint"} className={`mt-2 flex min-h-10 items-center justify-center break-keep text-center text-sm font-bold leading-snug ${notice ? "animate-[oc-in_0.2s_ease-out] text-rose-200" : myTurn ? "text-amber-200" : "text-white/80"}`}>
            {notice ? notice.text : handHint(v, me, myTurn, playable.size, nameOf)}
          </p>
        </div>
      )}

      {!ended && v.turns <= v.seatCount + 1 && <CoachCard />}

      {/* log */}
      <div className={PANEL}>
        <div className={H}>
          <span>📜 기록</span>
          <span className="text-xs font-normal text-white/80">남은 사람 {alive.length}명</span>
        </div>
        <ul className="flex min-h-[9.5rem] flex-col gap-1 text-[13px] text-white/80">
          {v.log.length === 0 && <li>같은 무늬나 같은 숫자를 내요. 한 장 남으면 원카드!</li>}
          {v.log.slice(0, 7).map((r, i) => (
            <li key={r.id} className={i === 0 ? "animate-[oc-in_0.3s_ease-out] font-semibold text-white" : ""}>
              {recLine(r, nameOf, me)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function handHint(v: GameState, me: Seat, myTurn: boolean, fits: number, nameOf: (s: Seat) => string): string {
  const top = topCard(v);
  if (v.phase === "call") return "☝️ 누가 먼저 누를까요?";
  if (!isActive(v, me)) return "";
  if (!myTurn) {
    const wait = turnOrder(v).indexOf(me);
    return wait === 1 ? `⏳ ${nameOf(v.turn)} 다음이 내 차례예요` : `⏳ ${wait}명이 낸 뒤 내 차례예요`;
  }
  if (v.pending > 0) {
    if (fits === 0) return `😵 막을 카드가 없어요 — 덱을 눌러 ${v.pending}장 받기`;
    const shield = rankOf(top) === 2 && !isJoker(top) ? ` · ${SUIT_SYMBOLS[suitOf(top)]}3으로 막기` : "";
    return `⚔️ 빛나는 카드로 받아치기(+${v.attackPower} 이상)${shield} · 아니면 덱을 눌러 ${v.pending}장 받기`;
  }
  return fits > 0 ? "👆 빛나는 카드를 누르거나 위로 밀어서 내세요" : "📥 낼 카드가 없어요 — 덱을 눌러 1장 뽑기";
}

/** One card in my hand: tap it, or drag it up toward the table and let go. */
function HandCard({ card, small, playable, dim, hint, onPlay }: { card: number; small: boolean; playable: boolean; dim: boolean; hint: string; onPlay: (drag: Pt) => boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ id: number; x: number; y: number; k: number; dx: number; dy: number; moved: boolean } | null>(null);
  const skipClickRef = useRef(false);

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    skipClickRef.current = false;
    if (!playable || e.button !== 0 || !ref.current) return;
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, k: zoomOf(ref.current), dx: 0, dy: 0, moved: false };
  }
  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    const el = ref.current;
    if (!d || !el || d.id !== e.pointerId) return;
    d.dx = (e.clientX - d.x) / d.k;
    d.dy = (e.clientY - d.y) / d.k;
    if (!d.moved) {
      if (Math.hypot(d.dx, d.dy) < 8) return;
      d.moved = true;
      el.setPointerCapture(e.pointerId);
      el.style.zIndex = "30";
    }
    el.style.transform = `translate(${d.dx}px,${d.dy}px) rotate(${Math.max(-10, Math.min(10, d.dx / 12))}deg)`;
  }
  function up(e: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    const d = dragRef.current;
    const el = ref.current;
    dragRef.current = null;
    if (!d || !el || d.id !== e.pointerId || !d.moved) return;
    skipClickRef.current = true;
    const thrown = !cancelled && d.dy < -THROW_PX && onPlay({ x: d.dx, y: d.dy });
    el.style.transform = "";
    if (thrown) return;
    el.style.zIndex = "";
    if (!reducedMotion()) el.animate([{ transform: `translate(${d.dx}px,${d.dy}px)` }, { transform: "none" }], { duration: 220, easing: FLY_EASE });
  }

  return (
    <div ref={ref} data-oc-card={card} className={`relative ${playable ? "touch-none" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={(e) => up(e)} onPointerCancel={(e) => up(e, true)}>
      <PlayingCard
        card={card}
        size={small ? "handSm" : "hand"}
        playable={playable}
        dim={dim}
        title={`${cardLabel(card)}${hint}`}
        onClick={() => {
          if (skipClickRef.current) {
            skipClickRef.current = false;
            return;
          }
          onPlay({ x: 0, y: 0 });
        }}
      />
    </div>
  );
}

/** Game start: who moves first and how the turn travels from there. */
function OpeningCard({ v, me, nameOf }: { v: GameState; me: Seat; nameOf: (s: Seat) => string }) {
  const first = v.first ?? v.turn;
  const mine = first === me;
  return (
    <div className="pointer-events-none absolute inset-x-2 top-[47%] z-30 flex -translate-y-1/2 justify-center">
      <div className="animate-[oc-banner_2.6s_ease-out_forwards] rounded-2xl border-4 border-amber-300 bg-[#04150f] px-5 py-3 text-center shadow-2xl">
        <div className="text-sm font-bold text-white">🚩 먼저 시작하는 사람</div>
        <div className="mt-1 flex items-center justify-center gap-2 text-2xl font-black text-amber-300 sm:text-3xl">
          <SeatDot seat={first} name={mine ? "나" : nameOf(first)} className="h-8 w-8 text-lg" />
          {mine ? "나!" : nameOf(first)}
        </div>
        <div className="mt-1 text-sm font-bold text-white">↻ 시계 방향으로 한 명씩 돌아요</div>
      </div>
    </div>
  );
}

/** 원카드! — the biggest moment of the game gets the whole table. */
function OneCardBurst({ who }: { who: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center overflow-hidden rounded-[2rem]" role="status" aria-live="polite">
      <div className="absolute inset-0 animate-[oc-fade_1.5s_ease-out_forwards]">
        <div className="absolute left-1/2 top-1/2 h-[170%] aspect-square animate-[oc-rays_1.5s_linear_forwards] bg-[repeating-conic-gradient(rgba(251,191,36,0.6)_0deg_12deg,rgba(194,65,12,0.45)_12deg_24deg)] [mask-image:radial-gradient(circle,#000_15%,transparent_62%)]" />
      </div>
      <div className="relative animate-[oc-slam_1.5s_ease-out_forwards] text-center">
        <div className="text-6xl font-black leading-none text-amber-300 [-webkit-text-stroke:10px_#431407] [paint-order:stroke_fill] sm:text-7xl">원카드!</div>
        <div className="mx-auto mt-2 w-fit rounded-full border-2 border-amber-300 bg-[#431407] px-4 py-1 text-base font-black text-white">{who} · 딱 한 장!</div>
      </div>
    </div>
  );
}

function EventBanner({ rec, me, nameOf }: { rec: Rec; me: Seat; nameOf: (s: Seat) => string }) {
  const who = rec.seat === me ? "내가" : `${nameOf(rec.seat)}`;
  let big = "";
  let small = "";
  let tone = "from-slate-700/95 to-slate-900/95 border-white/60";
  if (rec.kind === "catch") {
    big = "🚨 잡았다!";
    small = `${who} → ${rec.target === me ? "나" : nameOf(rec.target ?? 0)} +${CATCH_PENALTY}장`;
    tone = "from-orange-600/95 to-orange-950/95 border-orange-200";
  } else if (rec.kind === "broke") {
    big = "💸 파산!";
    small = `${rec.seat === me ? "내가" : nameOf(rec.seat)} ${rec.count}장으로 탈락`;
    tone = "from-zinc-700/95 to-zinc-950/95 border-zinc-300";
  } else if (rec.kind === "out") {
    big = `🏁 ${rec.place}등!`;
    small = `${rec.seat === me ? "내가" : nameOf(rec.seat)} 손패를 다 털었어요`;
    tone = "from-emerald-600/95 to-emerald-950/95 border-emerald-200";
  }
  if (!big) return null;
  return (
    <div className="pointer-events-none absolute inset-x-2 top-[32%] z-30 flex justify-center" role="status" aria-live="polite">
      <div className={`animate-[oc-banner_1.5s_ease-out_forwards] rounded-2xl border-2 bg-gradient-to-b px-4 py-2 text-center shadow-2xl ${tone}`}>
        <div className="text-2xl font-black tracking-wide sm:text-3xl">{big}</div>
        {small && <div className="mt-0.5 break-keep text-sm font-bold text-white">{small}</div>}
      </div>
    </div>
  );
}

function CallWindow({ v, me, nameOf, sent, onPress }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; sent: boolean; onPress: () => void }) {
  const caller = v.call!.seat;
  const mine = caller === me;
  const canPress = isActive(v, me) && !sent;
  return (
    <div className="absolute inset-x-2 bottom-3 z-40 flex justify-center">
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border-2 border-amber-200 bg-gradient-to-b from-orange-700 to-orange-950 p-2.5 text-center shadow-2xl">
        <div className="text-base font-black">{mine ? "☝️ 한 장 남았어요! 빨리 외치세요!" : `☝️ ${nameOf(caller)}의 카드가 한 장!`}</div>
        <button
          type="button"
          disabled={!canPress}
          onClick={onPress}
          className={`mt-2 min-h-14 w-full rounded-xl text-xl font-black shadow-lg transition active:scale-95 disabled:opacity-50 ${mine ? "bg-white text-amber-700" : "bg-rose-600 text-white"} ${canPress ? "animate-[oc-pulse_0.6s_ease-in-out_infinite]" : ""}`}
        >
          {sent ? "⏳ 보냈어요…" : mine ? "🙌 원카드!" : `🚨 잡았다! (+${CATCH_PENALTY}장)`}
        </button>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/30">
          <div className="h-full origin-left bg-white" style={{ animation: "oc-bar 3s linear forwards" }} />
        </div>
        <p className="mt-1 break-keep text-xs font-semibold text-white">{mine ? "다른 사람이 먼저 '잡았다'를 누르면 1장을 먹어요" : "먼저 누르면 그 사람이 1장 먹어요 — 본인이 먼저 외치면 무효"}</p>
      </div>
    </div>
  );
}

function SuitPicker({ card, hand, onPick, onCancel }: { card: number; hand: number[]; onPick: (suit: number) => void; onCancel: () => void }) {
  const counts = [0, 1, 2, 3].map((s) => hand.filter((c) => c !== card && suitOf(c) === s).length);
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-3" role="dialog" aria-label="바꿀 무늬 고르기">
      <div className="w-full max-w-xs rounded-2xl border border-violet-200/60 bg-gradient-to-b from-violet-800 to-slate-900 p-3 text-center shadow-2xl">
        <div className="text-sm font-black">🎨 {cardLabel(card)} — 어떤 무늬로 바꿀까요?</div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[0, 1, 2, 3].map((s) => (
            <button key={s} type="button" onClick={() => onPick(s)} className="flex min-h-14 flex-col items-center justify-center rounded-xl bg-white font-black shadow transition hover:scale-[1.03] active:scale-95" style={{ color: s === 1 || s === 2 ? "#dc2626" : "#0f172a" }}>
              <span className="text-4xl leading-none">{SUIT_SYMBOLS[s]}</span>
              <span className="text-[13px]">
                {SUIT_NAMES[s]} <span className="text-slate-600">· 내 손 {counts[s]}장</span>
              </span>
            </button>
          ))}
        </div>
        <button type="button" onClick={onCancel} className="mt-2 text-xs text-white/70 underline">
          취소
        </button>
      </div>
    </div>
  );
}

function CoachCard() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="rounded-2xl border border-amber-300/40 bg-[#2b2207] p-3 text-sm text-amber-50">
      <div className="mb-1 flex items-center justify-between font-black">
        <span>🃏 30초 규칙</span>
        <button onClick={() => setOpen(false)} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        <li>
          맨 위 카드와 <b>같은 무늬</b> 또는 <b>같은 숫자</b>를 내요. 없으면 덱에서 1장.
        </li>
        <li>
          <b>2·A·조커는 공격</b>(+2·+3·♠A +5·흑백 +5·컬러 +7) — 같거나 센 공격으로 받아치면 누적! 2는 같은 무늬 3으로 막아요.
        </li>
        <li>
          <b>J</b> 점프 · <b>Q</b> 방향 전환 · <b>K</b> 한 번 더 · <b>7</b> 무늬 바꾸기.
        </li>
        <li>
          한 장 남으면 <b>🙌 원카드!</b> — 남이 먼저 <b>🚨 잡았다</b>를 누르면 1장 먹어요. 먼저 다 털면 승리!
        </li>
      </ul>
    </div>
  );
}

function FinalPanel({ v, me, nameOf, onGameEnd }: { v: GameState; me: Seat; nameOf: (s: Seat) => string; onGameEnd: () => void }) {
  const won = v.winner === me;
  const ranks = useMemo(() => {
    const key = (seat: Seat) => (seat === v.winner ? -1 : v.out.includes(seat) ? v.out.indexOf(seat) : v.broke.includes(seat) ? 1000 + v.broke.length - v.broke.indexOf(seat) : 100 + (v.hands[seat]?.length ?? 0));
    return Array.from({ length: v.seatCount }, (_, s) => s).sort((a, b) => key(a) - key(b));
  }, [v]);
  return (
    <div className={`${PANEL} ${won ? "border-amber-300/60" : "border-white/20"}`}>
      <div className="text-center">
        <div className="text-4xl">{won ? "🏆" : "🃏"}</div>
        <div className="mt-1 text-lg font-black">{v.winner === null ? "게임 끝" : won ? "우승! 손패를 다 털었어요!" : `${nameOf(v.winner)} 우승!`}</div>
        <p className="text-sm text-white/85">
          {v.outcome?.reason === "lastStanding" ? "다른 사람이 모두 파산했어요" : v.outcome?.reason === "stall" ? "더 낼 카드가 없어 남은 장수로 순위를 정했어요" : "먼저 손패를 비웠어요"} · {v.turns - 1}수
        </p>
      </div>
      <div className="mt-2 flex flex-col gap-1">
        {ranks.map((seat, i) => {
          const t = v.tally[seat] ?? {};
          const hand = v.hands[seat] ?? [];
          return (
            <div key={seat} className={`flex flex-col gap-1 rounded-lg px-2 py-1.5 text-sm ${seat === me ? "bg-emerald-400/20" : "bg-black/20"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1 font-bold">
                  <span className="w-5 text-center">{i === 0 ? "🏆" : `${i + 1}`}</span>
                  <SeatDot seat={seat} name={seat === me ? "나" : nameOf(seat)} /> <span className="truncate"><SeatName>{nameOf(seat)}</SeatName></span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-white/80">
                  {v.broke.includes(seat) ? <span>💸 파산</span> : <b>{hand.length}장 남음</b>}
                  <span title="공격">💥{t.attacks ?? 0}</span>
                  <span title="먹은 카드">📥{t.drawn ?? 0}</span>
                </span>
              </div>
              {hand.length > 0 && (
                <div className="flex flex-wrap gap-0.5">
                  {hand.map((c, k) => (
                    <PlayingCard key={`${c}-${k}`} card={c} size="sm" />
                  ))}
                </div>
              )}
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
