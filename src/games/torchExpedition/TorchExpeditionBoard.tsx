"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { CARDS, CLASSES, CLASS_IDS, ENEMIES, EVENTS, POWERS, RELICS, ROOMS, TUNING, type ClassId, type RoomKind } from "./content";
import {
  attackTarget,
  biomeOf,
  canPlay,
  cardCost,
  cardName,
  cardText,
  moveOf,
  progressOf,
  seatPending,
  tallyVotes,
  torchbearer,
  type CardInst,
  type EngineAction,
  type EnemyState,
  type FxEvent,
  type GameState,
  type Seat,
} from "./engine";
import { useBoardView, useLowDetail, ViewToggle } from "@/games/shared/three/viewPref";
import { tallyOf } from "@/games/shared/statTally";
import { cueForFx, getTorchExpeditionSound, torchIntensity } from "./torchExpeditionSound";
import DungeonStage from "./DungeonStage";
import GuideBar, { useGuidePrefs } from "./GuideBar";
import { guideOf, threatOf, type Guide } from "./guide";
import { AnchorHub, StageFx } from "./three/stageFx";

export const SEAT_COLORS = ["#fbbf24", "#38bdf8", "#f472b6", "#a3e635"];

export interface TorchExpeditionBoardProps {
  state: GameState;
  viewerSeat: Seat;
  names: Record<Seat, string>;
  deadlineMs: number | null;
  nowMs: number;
  onAction: (a: EngineAction) => void;
  onGameEnd: () => void;
  onRulebook: () => void;
}

const PANEL = "rounded-2xl border border-white/10 bg-black/35 p-2.5 sm:p-3 backdrop-blur-[2px]";
const H = "mb-2 flex items-center justify-between gap-2 text-xs font-bold text-amber-100/90";
const BTN = "rounded-xl px-3 py-2 text-sm font-bold transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40";

type Pop = { id: number; ref: string; text: string; cls: string };
type Banner = { id: number; text: string; sub?: string; tone: "gold" | "red" | "blue" | "dark" };

const TYPE_STYLE: Record<string, string> = {
  attack: "border-rose-400/70 from-rose-900/80 to-rose-950/90",
  skill: "border-sky-400/70 from-sky-900/80 to-slate-950/90",
  power: "border-violet-400/70 from-violet-900/80 to-violet-950/90",
  curse: "border-zinc-500/70 from-zinc-800/80 to-zinc-950/90",
};
const TYPE_WORD: Record<string, string> = { attack: "공격", skill: "기술", power: "지속", curse: "저주" };

function heroName(v: GameState, seat: Seat, names: Record<Seat, string>) {
  const cls = v.heroes[seat]?.cls;
  return `${cls ? CLASSES[cls].emoji : "❔"} ${names[seat] ?? `${seat + 1}번`}`;
}

function Bar({ value, max, color, label }: { value: number; max: number; color: string; label?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="relative h-3.5 w-full overflow-hidden rounded-full bg-black/50 ring-1 ring-white/10" role="meter" aria-valuenow={value} aria-valuemax={max} aria-label={label}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: color }} />
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black tabular-nums text-white [text-shadow:0_1px_2px_#000]">
        {value}/{max}
      </span>
    </div>
  );
}

function Chip({ children, title, tone = "bg-white/10" }: { children: React.ReactNode; title?: string; tone?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-0.5 rounded-md px-1 py-px text-[10px] font-bold ${tone}`}>
      {children}
    </span>
  );
}

function PopLayer({ pops, refKey }: { pops: Pop[]; refKey: string }) {
  const mine = pops.filter((p) => p.ref === refKey);
  if (!mine.length) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-1 z-30 flex flex-col items-center">
      {mine.slice(-4).map((p, i) => (
        <span key={p.id} className={`absolute animate-[te-pop_1s_ease-out_forwards] whitespace-nowrap text-lg font-black [text-shadow:0_2px_4px_#000] ${p.cls}`} style={{ top: `${i * 6}px` }}>
          {p.text}
        </span>
      ))}
    </div>
  );
}

// ── 카드 ───────────────────────────────────────────────────

function CardView({ card, onClick, disabled, selected, small, hint, tip }: { card: CardInst; onClick?: () => void; disabled?: boolean; selected?: boolean; small?: boolean; hint?: string; /** 도움말 추천 */ tip?: boolean }) {
  const d = CARDS[card.id];
  const cost = cardCost(card);
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled && !selected}
      title={`${cardName(card)} — ${cardText(card)}`}
      className={`relative flex shrink-0 snap-start flex-col rounded-xl border-2 bg-gradient-to-b text-left shadow-lg transition ${TYPE_STYLE[d.type]} ${
        small ? "h-[118px] w-[88px] p-1.5" : "h-[146px] w-[104px] p-2 sm:h-[156px] sm:w-[112px]"
      } ${tip && !selected ? "ring-2 ring-amber-300 shadow-[0_0_16px_rgba(252,211,77,0.65)]" : ""} ${selected ? "-translate-y-3 ring-4 ring-amber-300" : onClick && !disabled ? "hover:-translate-y-1.5 hover:brightness-125" : ""} ${disabled && !selected ? "opacity-45 grayscale-[40%]" : ""}`}
    >
      <span className={`absolute -left-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-amber-200 text-xs font-black ${cost < 0 ? "bg-zinc-700" : "bg-amber-500 text-black"}`}>{cost < 0 ? "✕" : cost}</span>
      <span className={`self-center ${small ? "text-2xl" : "text-3xl"} leading-none`}>{d.emoji}</span>
      <span className={`mt-1 text-center font-black leading-tight ${small ? "text-[11px]" : "text-xs"} ${card.up ? "text-lime-300" : "text-white"}`}>{cardName(card)}</span>
      <span className="text-center text-[9px] font-semibold text-white/50">{TYPE_WORD[d.type]}</span>
      <span className={`mt-0.5 break-keep text-center leading-snug text-white/85 ${small ? "text-[9px]" : "text-[10px]"}`}>{cardText(card)}</span>
      {tip && <span className="absolute -right-1.5 -top-2 rounded-full bg-amber-300 px-1.5 text-[10px] font-black leading-4 text-black">추천</span>}
      {hint && <span className="absolute inset-x-1 bottom-1 rounded bg-black/60 text-center text-[9px] font-bold text-amber-200">{hint}</span>}
    </button>
  );
}

// ── 적 ─────────────────────────────────────────────────────

function intentInfo(v: GameState, e: EnemyState, names: Record<Seat, string>) {
  const c = v.combat!;
  const mv = moveOf(e);
  const parts: string[] = [];
  let icon = "❔";
  let danger = 0;
  let targetSeat: Seat | null = null;
  if (e.stun) return { icon: "💫", text: "기절 — 이번엔 쉬어요", targetSeat: null, danger: 0 };
  if (mv.atk) {
    let n = Math.round(mv.atk * (mv.all ? e.allMul : e.atkMul)) + e.str;
    if (e.weak > 0) n = Math.floor(n * 0.75);
    if (!mv.all) {
      targetSeat = attackTarget(c, e);
      if (targetSeat !== null && c.heroes[targetSeat].vuln > 0) n = Math.floor(n * 1.5);
    }
    n = Math.max(0, n);
    icon = mv.all ? "🌊" : "⚔️";
    danger = n * (mv.hits ?? 1);
    parts.push(`${n}${mv.hits && mv.hits > 1 ? `×${mv.hits}` : ""}${mv.all ? " 모두" : ""}`);
  }
  if (mv.block) {
    if (!mv.atk) icon = "🛡️";
    parts.push(`방어 ${mv.block}`);
  }
  if (mv.str || mv.strAll) {
    if (!mv.atk && !mv.block) icon = "💪";
    parts.push(`힘 +${mv.str ?? mv.strAll}${mv.strAll ? " (모든 적)" : ""}`);
  }
  if (mv.weak || mv.vuln) {
    if (!mv.atk) icon = "🌀";
    if (!mv.atk && !mv.debuffAll) targetSeat = e.intent?.target ?? null;
    parts.push(`${mv.weak ? `약화 ${mv.weak}` : ""}${mv.weak && mv.vuln ? "·" : ""}${mv.vuln ? `취약 ${mv.vuln}` : ""}${mv.debuffAll ? " 모두" : ""}`);
  }
  if (mv.heal) {
    icon = "💚";
    parts.push(`회복`);
  }
  if (mv.summon) {
    icon = "📯";
    parts.push(`${ENEMIES[mv.summon].name} 소환`);
  }
  if (mv.eatTorch) {
    icon = "🌑";
    parts.push(v.torch > 0 ? "횃불 −1 · 방어" : "힘 +3");
  }
  const who = targetSeat !== null ? ` → ${names[targetSeat] ?? `${targetSeat + 1}번`}` : "";
  return { icon, text: `${mv.name}: ${parts.join(" · ")}${who}`, targetSeat, danger };
}

function EnemyCard({ v, e, names, pops, shake, targetable, onTarget }: { v: GameState; e: EnemyState; names: Record<Seat, string>; pops: Pop[]; shake: number; targetable: boolean; onTarget: () => void }) {
  const def = ENEMIES[e.id];
  const dead = e.hp <= 0;
  const info = dead ? null : intentInfo(v, e, names);
  const big = def.boss;
  return (
    <button
      type="button"
      onClick={targetable ? onTarget : undefined}
      disabled={!targetable}
      aria-label={`${def.name} HP ${e.hp}/${e.maxHp}`}
      className={`relative flex min-w-[118px] flex-1 flex-col items-center gap-1 rounded-2xl border p-2 transition ${dead ? "border-white/5 opacity-25 grayscale" : targetable ? "cursor-crosshair border-amber-300 bg-amber-300/10 ring-2 ring-amber-300/70 hover:bg-amber-300/20" : "border-white/10 bg-black/30"} ${big ? "sm:min-w-[180px]" : ""}`}
    >
      <PopLayer pops={pops} refKey={`e${e.uid}`} />
      {info && (
        <div className={`w-full rounded-lg px-1.5 py-1 text-center text-[10px] font-bold leading-tight ${info.danger >= 15 ? "bg-rose-600/70" : info.danger > 0 ? "bg-rose-900/60" : "bg-slate-700/70"}`} title="다음 행동(예고)">
          <span className="text-sm">{info.icon}</span> {info.text}
        </div>
      )}
      <div key={shake} className={`${shake ? "animate-[te-recoil_0.35s_ease-out]" : ""} ${big ? "text-6xl sm:text-7xl" : "text-5xl"} leading-none drop-shadow-[0_6px_10px_rgba(0,0,0,0.7)] ${dead ? "" : "animate-[te-idle_2.4s_ease-in-out_infinite]"}`}>{dead ? "💀" : def.emoji}</div>
      <div className="text-xs font-black text-white">{def.name}</div>
      <Bar value={e.hp} max={e.maxHp} color="linear-gradient(90deg,#dc2626,#f87171)" label={`${def.name} HP`} />
      <div className="flex min-h-[18px] flex-wrap justify-center gap-0.5">
        {e.block > 0 && <Chip tone="bg-sky-600/70" title="방어 — 피해를 먼저 막아요">🛡️{e.block}</Chip>}
        {e.burn > 0 && <Chip tone="bg-orange-600/70" title="화상 — 적 차례 시작에 이만큼 피해, 1 줄어요">🔥{e.burn}</Chip>}
        {e.weak > 0 && <Chip tone="bg-teal-700/70" title="약화 — 주는 피해 25% 감소">🌀{e.weak}</Chip>}
        {e.vuln > 0 && <Chip tone="bg-fuchsia-700/70" title="취약 — 받는 피해 50% 증가">🎯{e.vuln}</Chip>}
        {e.str > 0 && <Chip tone="bg-red-800/70" title="힘 — 공격 피해 증가">💪{e.str}</Chip>}
        {e.stun && <Chip tone="bg-yellow-600/70" title="기절 — 다음 행동 취소">💫</Chip>}
      </div>
    </button>
  );
}

// ── 영웅 ───────────────────────────────────────────────────

function HeroCard({ v, seat, me, names, pops, shake, targetable, onTarget, threat }: { v: GameState; seat: Seat; me: Seat; names: Record<Seat, string>; pops: Pop[]; shake: number; targetable: boolean; onTarget: () => void; threat: number }) {
  const h = v.heroes[seat];
  const ch = v.combat?.heroes[seat];
  const cls = h.cls ? CLASSES[h.cls] : null;
  const down = !!ch?.down;
  const pending = seatPending(v, seat);
  return (
    <button
      type="button"
      onClick={targetable ? onTarget : undefined}
      disabled={!targetable}
      className={`relative flex min-w-0 flex-col gap-1 rounded-xl border p-1.5 text-left transition ${targetable ? "cursor-pointer border-lime-300 bg-lime-300/10 ring-2 ring-lime-300/70" : seat === me ? "border-amber-300/50 bg-amber-300/[0.07]" : "border-white/10 bg-black/30"} ${down ? "opacity-60" : ""}`}
      aria-label={`${names[seat]} ${cls?.name ?? ""} HP ${h.hp}/${h.maxHp}`}
    >
      <PopLayer pops={pops} refKey={`h${seat}`} />
      <div key={shake} className={`flex items-center gap-1.5 ${shake ? "animate-[te-hurt_0.4s_ease-out]" : ""}`}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-lg" style={{ background: `${cls?.color ?? "#555"}33`, boxShadow: `0 0 0 2px ${cls?.color ?? "#555"}` }}>
          {down ? "😵" : (cls?.emoji ?? "❔")}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <span className="truncate text-[11px] font-black text-white">
              {names[seat] ?? `${seat + 1}번`}
              {seat === me && <span className="ml-0.5 text-amber-300"> (나)</span>}
            </span>
            {v.phase === "combat" && !down && (pending ? <span className="text-[10px] text-amber-200">💭</span> : <span className="text-[10px] text-lime-300">✔</span>)}
            {v.phase !== "combat" && v.phase !== "ended" && v.phase !== "pick" && (pending ? <span className="text-[10px] text-amber-200">💭</span> : <span className="text-[10px] text-lime-300">✔</span>)}
          </div>
          <span className="text-[9px] text-white/55">{cls ? `${cls.name} · 🪙${h.gold} · 🃏${h.deck.length}` : "영웅 고르는 중"}</span>
        </div>
      </div>
      {cls && <Bar value={h.hp} max={h.maxHp} color={down ? "#52525b" : "linear-gradient(90deg,#16a34a,#4ade80)"} label={`${names[seat]} HP`} />}
      {ch && (
        <div className="flex min-h-[18px] flex-wrap items-center gap-0.5">
          {!down && <Chip tone="bg-amber-600/70" title="에너지">⚡{ch.energy}</Chip>}
          {ch.block > 0 && <Chip tone="bg-sky-600/70" title="방어">🛡️{ch.block}</Chip>}
          {ch.taunt && <Chip tone="bg-red-600/80" title="도발 — 이번 라운드 단일 공격을 모두 받아요">📣</Chip>}
          {ch.str > 0 && <Chip tone="bg-red-800/70" title="힘">💪{ch.str}</Chip>}
          {ch.weak > 0 && <Chip tone="bg-teal-700/70" title="약화 — 주는 피해 25% 감소">🌀{ch.weak}</Chip>}
          {ch.vuln > 0 && <Chip tone="bg-fuchsia-700/70" title="취약 — 받는 피해 50% 증가">🎯{ch.vuln}</Chip>}
          {Object.entries(ch.powers).map(([k, n]) => (
            <Chip key={k} tone="bg-violet-700/70" title={`${POWERS[k as keyof typeof POWERS].name}: ${POWERS[k as keyof typeof POWERS].text(n ?? 0)}`}>
              {POWERS[k as keyof typeof POWERS].emoji}
              {n}
            </Chip>
          ))}
          {threat > 0 && !down && (
            <Chip tone={threat >= h.hp ? "bg-rose-600 animate-pulse" : "bg-rose-900/70"} title="이번 적 차례에 받을 예상 피해(방어 뒤)">
              ⚠️{threat}
            </Chip>
          )}
          {!down && seat !== me && ch.hand.length > 0 && (
            <span className="ml-auto truncate text-[10px] tracking-tighter" title={ch.hand.map(cardName).join(", ")}>
              {ch.hand.map((c) => CARDS[c.id].emoji).join("")}
            </span>
          )}
        </div>
      )}
    </button>
  );
}

// ── 덱 보기/고르기 ─────────────────────────────────────────

function DeckModal({ title, cards, onPick, onClose, filter, upPreview }: { title: string; cards: CardInst[]; onPick?: (c: CardInst) => void; onClose: () => void; filter?: (c: CardInst) => boolean; upPreview?: boolean }) {
  const sorted = [...cards].sort((a, b) => CARDS[a.id].type.localeCompare(CARDS[b.id].type) || CARDS[a.id].name.localeCompare(CARDS[b.id].name));
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-3" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/15 bg-[#17120d] p-3" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <b className="text-sm text-amber-100">{title}</b>
          <button onClick={onClose} className="rounded-full border border-white/20 px-3 py-1 text-xs text-white/70">
            닫기
          </button>
        </div>
        <div className="flex flex-wrap justify-center gap-2.5 pt-2">
          {sorted.map((c) => {
            const ok = !filter || filter(c);
            const show = upPreview && ok ? { ...c, up: true } : c;
            return <CardView key={c.uid} card={show} small onClick={onPick && ok ? () => onPick(c) : undefined} disabled={!!onPick && !ok} hint={upPreview && ok ? "강화 후" : undefined} />;
          })}
        </div>
      </div>
    </div>
  );
}

// ── 단계별 패널 ────────────────────────────────────────────

function VotePips({ v, choice, names }: { v: GameState; choice: number; names: Record<Seat, string> }) {
  return (
    <span className="flex gap-0.5">
      {v.votes.map((x, seat) =>
        x === choice ? (
          <span key={seat} title={names[seat]} className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-black text-black" style={{ background: SEAT_COLORS[seat] }}>
            {seat + 1}
          </span>
        ) : null,
      )}
    </span>
  );
}

function PickPanel({ v, me, names, picks, onAction }: { v: GameState; me: Seat; names: Record<Seat, string>; picks: Guide["picks"]; onAction: (a: EngineAction) => void }) {
  const mine = v.heroes[me].cls;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🧭 영웅 고르기 — 먼저 고른 사람이 임자!</span>
        <span className="font-normal text-white/55">시간이 끝나면 남은 영웅이 자동 배정</span>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {CLASS_IDS.map((id) => {
          const c = CLASSES[id];
          const owner = v.heroes.findIndex((h) => h.cls === id);
          const taken = owner >= 0;
          return (
            <button
              key={id}
              type="button"
              disabled={taken || mine !== null}
              onClick={() => onAction({ type: "PICK", seat: me, cls: id as ClassId })}
              className={`flex flex-col gap-1 rounded-2xl border-2 p-2.5 text-left transition ${owner === me ? "border-amber-300 bg-amber-300/15" : taken ? "border-white/10 opacity-50" : "border-white/15 bg-black/30 hover:-translate-y-0.5 hover:border-white/40"}`}
              style={!taken ? { borderColor: `${c.color}88` } : undefined}
            >
              <span className="text-4xl">{c.emoji}</span>
              <b className="text-base text-white">
                {c.name}
                {!taken && picks.includes(id) && <span className="ml-1.5 rounded-full bg-amber-300 px-1.5 text-[10px] font-black text-black">추천</span>}
              </b>
              <span className="text-[11px] text-white/70">❤️ HP {c.hp}</span>
              <span className="break-keep text-[11px] leading-snug text-white/80">{c.role}</span>
              <span className="mt-1 text-[10px] text-white/55">
                시작 덱: {[...new Set(c.starter)].map((cid) => `${CARDS[cid].emoji}${CARDS[cid].name}×${c.starter.filter((x) => x === cid).length}`).join(" ")}
              </span>
              {taken && <span className="mt-1 rounded bg-black/40 px-1.5 py-0.5 text-[11px] font-bold text-amber-200">✔ {names[owner]}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MapPanel({ v, me, names, picks, compact, onAction }: { v: GameState; me: Seat; names: Record<Seat, string>; picks: Guide["picks"]; /** 3D 문이 위에 있을 때: 설명만 담은 작은 칸 */ compact: boolean; onAction: (a: EngineAction) => void }) {
  const b = biomeOf(v);
  const tb = torchbearer(v);
  const myVote = v.votes[me];
  const doors = v.doors[v.step] ?? [];
  const leading = v.votes.some((x) => x !== null) ? tallyVotes(v) : -1;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>
          {b.emoji} {v.floorIdx + 1}층 「{b.name}」 — 어느 문을 열까요?
        </span>
        <span className="font-normal text-white/60">
          🔦 횃불잡이 <b style={{ color: SEAT_COLORS[tb] }}>{names[tb]}</b> (동점이면 이 사람 표)
        </span>
      </div>
      {/* 층 지도 */}
      <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-1">
        {v.doors.map((step, i) => (
          <div key={i} className="flex items-center gap-1">
            <div className={`flex flex-col items-center gap-0.5 rounded-lg px-1.5 py-1 ${i === v.step ? "bg-amber-400/20 ring-1 ring-amber-300" : i < v.step ? "opacity-40" : "bg-black/30"}`}>
              <span className="text-[9px] text-white/50">{i === v.doors.length - 1 ? "끝" : `${i + 1}`}</span>
              <span className="flex gap-0.5 text-sm">{i < v.step ? "✔" : step.map((k, j) => <span key={j} title={ROOMS[k].name}>{ROOMS[k].emoji}</span>)}</span>
            </div>
            {i < v.doors.length - 1 && <span className="text-white/30">›</span>}
          </div>
        ))}
      </div>
      <div className={compact ? "grid gap-1.5" : "grid grid-cols-1 gap-2 sm:grid-cols-3"} style={compact ? { gridTemplateColumns: `repeat(${doors.length}, minmax(0, 1fr))` } : undefined}>
        {doors.map((k, i) => (
          <button
            key={i}
            type="button"
            disabled={myVote !== null}
            onClick={() => onAction({ type: "VOTE", seat: me, stage: v.stage, choice: i })}
            className={`group relative flex flex-col items-center gap-1 overflow-hidden rounded-2xl border-2 ${compact ? "p-2" : "p-3"} transition ${myVote === i ? "border-amber-300 bg-amber-300/15" : leading === i ? "border-amber-200/50 bg-black/40" : "border-white/15 bg-black/40 hover:-translate-y-0.5 hover:border-white/40"}`}
          >
            <span className="absolute inset-x-0 top-0 h-1 rounded-t-2xl bg-gradient-to-r from-transparent via-amber-300/50 to-transparent" />
            {!compact && (
              <>
                <span className="text-5xl transition group-hover:scale-110">🚪</span>
                <span className="-mt-9 mb-3 text-2xl">{ROOMS[k].emoji}</span>
              </>
            )}
            <b className="text-sm text-white">
              {compact && `${ROOMS[k].emoji} `}
              {ROOMS[k].name}
              {myVote === null && picks.includes(i) && <span className="ml-1 rounded-full bg-amber-300 px-1.5 text-[10px] font-black text-black">추천</span>}
            </b>
            <span className="break-keep text-center text-[11px] text-white/65">{ROOMS[k].hint}</span>
            <VotePips v={v} choice={i} names={names} />
          </button>
        ))}
      </div>
      <p className="mt-2 text-center text-[11px] text-white/55">
        방에 들어가면 🔥 횃불 1이 타요{v.torch === 0 ? " — 지금은 횃불이 없어서 🌑 어둠 속으로 들어가요 (모두 HP −4 · 적 힘 +2)" : ""}. 모두 투표하면 바로 열려요.
      </p>
    </div>
  );
}

function RelicPanel({ v, me, names, compact, onAction }: { v: GameState; me: Seat; names: Record<Seat, string>; compact: boolean; onAction: (a: EngineAction) => void }) {
  return (
    <div className={`${PANEL} border-amber-300/40`}>
      <div className={H}>
        <span>✨ 유물 하나를 골라요 — 원정대 모두에게 효과가 있어요</span>
        <span className="font-normal text-white/55">투표 · 동점이면 횃불잡이</span>
      </div>
      <div className={`grid gap-2 ${compact ? "grid-cols-3" : "grid-cols-1 sm:grid-cols-3"}`}>
        {v.relicOffer.map((r, i) => (
          <button key={r} type="button" disabled={v.votes[me] !== null} onClick={() => onAction({ type: "VOTE", seat: me, stage: v.stage, choice: i })} className={`flex flex-col items-center gap-1 rounded-2xl border-2 p-3 transition ${v.votes[me] === i ? "border-amber-300 bg-amber-300/15" : "border-white/15 bg-black/40 hover:border-white/40"}`}>
            <span className="animate-[te-idle_2.4s_ease-in-out_infinite] text-4xl">{RELICS[r].emoji}</span>
            <b className="text-sm text-amber-100">{RELICS[r].name}</b>
            <span className="break-keep text-center text-[11px] text-white/75">{RELICS[r].text}</span>
            <VotePips v={v} choice={i} names={names} />
          </button>
        ))}
      </div>
    </div>
  );
}

function EventPanel({ v, me, names, onAction }: { v: GameState; me: Seat; names: Record<Seat, string>; onAction: (a: EngineAction) => void }) {
  const ev = EVENTS.find((e) => e.id === v.event);
  if (!ev) return null;
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>
          {ev.emoji} 사건 — {ev.name}
        </span>
        <span className="font-normal text-white/55">모두 투표 · 동점이면 횃불잡이</span>
      </div>
      <div className="flex flex-col items-center gap-2 sm:flex-row">
        <span className="text-6xl">{ev.emoji}</span>
        <p className="break-keep text-sm leading-relaxed text-white/85">{ev.text}</p>
      </div>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {ev.options.map((o, i) => (
          <button key={i} type="button" disabled={v.votes[me] !== null} onClick={() => onAction({ type: "VOTE", seat: me, stage: v.stage, choice: i })} className={`flex flex-col items-start gap-0.5 rounded-xl border-2 p-2.5 text-left transition ${v.votes[me] === i ? "border-amber-300 bg-amber-300/15" : "border-white/15 bg-black/40 hover:border-white/40"}`}>
            <b className="text-sm text-white">{o.label}</b>
            <span className="text-[11px] text-white/70">{o.desc}</span>
            <VotePips v={v} choice={i} names={names} />
          </button>
        ))}
      </div>
    </div>
  );
}

function RewardPanel({ v, me, names, tips, onAction }: { v: GameState; me: Seat; names: Record<Seat, string>; tips: number[]; onAction: (a: EngineAction) => void }) {
  const offer = v.offers[me];
  const waiting = v.offers.map((o, s) => (o ? s : -1)).filter((s) => s >= 0 && s !== me);
  return (
    <div className={`${PANEL} border-amber-300/30`}>
      <div className={H}>
        <span>🎁 카드 보상 — 덱에 넣을 카드 한 장 (또는 건너뛰기)</span>
        {waiting.length > 0 && <span className="font-normal text-white/55">고르는 중: {waiting.map((s) => names[s]).join(", ")}</span>}
      </div>
      {offer ? (
        <div className="flex flex-col items-center gap-2">
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {offer.map((c, i) => (
              <CardView key={c.uid} card={c} tip={tips.includes(c.uid)} onClick={() => onAction({ type: "REWARD", seat: me, stage: v.stage, pick: i })} />
            ))}
          </div>
          <button onClick={() => onAction({ type: "REWARD", seat: me, stage: v.stage, pick: -1 })} className={`${BTN} border border-white/20 text-white/70 hover:border-white/40`}>
            건너뛰기 (덱을 가볍게)
          </button>
        </div>
      ) : (
        <p className="py-3 text-center text-sm text-white/60">✔ 골랐어요 — 동료를 기다리는 중…</p>
      )}
    </div>
  );
}

function CampPanel({ v, me, names, picks, compact, onAction }: { v: GameState; me: Seat; names: Record<Seat, string>; picks: Guide["picks"]; compact: boolean; onAction: (a: EngineAction) => void }) {
  const [smith, setSmith] = useState(false);
  const mine = v.camp[me];
  const h = v.heroes[me];
  const restPct = v.relics.includes("herbs") ? 50 : Math.round(TUNING.restFrac * 100);
  const opts: { id: "rest" | "smith" | "wood"; emoji: string; name: string; desc: string }[] = [
    { id: "rest", emoji: "😴", name: "휴식", desc: `HP ${restPct}% 회복 (+${Math.min(h.maxHp - h.hp, Math.round((h.maxHp * restPct) / 100))})` },
    { id: "smith", emoji: "🔨", name: "연마", desc: "내 카드 한 장 강화(+)" },
    { id: "wood", emoji: "🪵", name: "장작", desc: `원정대 횃불 +${TUNING.woodTorch}` },
  ];
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🏕️ 모닥불 — 각자 하나씩</span>
        <span className="font-normal text-white/60">
          {v.camp.map((c, s) => (c ? `${names[s]}:${c === "rest" ? "😴" : c === "smith" ? "🔨" : "🪵"}` : null)).filter(Boolean).join(" · ")}
        </span>
      </div>
      <div className={`relative mx-auto mb-2 h-14 w-14 items-end justify-center text-4xl ${compact ? "hidden" : "flex"}`}>
        <span className="animate-[te-flicker_0.9s_ease-in-out_infinite]">🔥</span>
      </div>
      {mine ? (
        <p className="py-2 text-center text-sm text-white/60">✔ {mine === "rest" ? "푹 쉬었어요" : mine === "smith" ? "카드를 갈고닦았어요" : "장작을 모았어요"} — 동료를 기다리는 중…</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {opts.map((o) => (
            <button key={o.id} onClick={() => (o.id === "smith" ? setSmith(true) : onAction({ type: "CAMP", seat: me, stage: v.stage, choice: o.id }))} className={`flex flex-col items-center gap-1 rounded-xl border-2 bg-black/40 p-2.5 transition hover:border-white/40 ${picks.includes(o.id) ? "border-amber-300" : "border-white/15"}`}>
              <span className="text-3xl">{o.emoji}</span>
              <b className="text-sm text-white">{o.name}</b>
              {picks.includes(o.id) && <span className="rounded-full bg-amber-300 px-1.5 text-[10px] font-black text-black">추천</span>}
              <span className="break-keep text-center text-[10px] text-white/65">{o.desc}</span>
            </button>
          ))}
        </div>
      )}
      {smith && !mine && (
        <DeckModal
          title="🔨 강화할 카드를 고르세요 (강화 후 모습)"
          cards={h.deck}
          upPreview
          filter={(c) => !c.up && CARDS[c.id].type !== "curse"}
          onPick={(c) => {
            setSmith(false);
            onAction({ type: "CAMP", seat: me, stage: v.stage, choice: "smith", uid: c.uid });
          }}
          onClose={() => setSmith(false)}
        />
      )}
    </div>
  );
}

function ShopPanel({ v, me, names, onAction }: { v: GameState; me: Seat; names: Record<Seat, string>; onAction: (a: EngineAction) => void }) {
  const [removing, setRemoving] = useState(false);
  const sh = v.shop![me];
  const h = v.heroes[me];
  const waiting = v.shop!.map((x, s) => (!x.done && s !== me ? names[s] : null)).filter(Boolean);
  const act = (item: "card" | "remove" | "bandage" | "torch" | "done", extra: { idx?: number; uid?: number } = {}) => onAction({ type: "SHOP", seat: me, stage: v.stage, item, ...extra });
  return (
    <div className={PANEL}>
      <div className={H}>
        <span>🛒 떠돌이 상인 — 내 골드 🪙{h.gold}</span>
        {waiting.length > 0 && <span className="font-normal text-white/55">둘러보는 중: {waiting.join(", ")}</span>}
      </div>
      {sh.done ? (
        <p className="py-3 text-center text-sm text-white/60">✔ 쇼핑 끝 — 동료를 기다리는 중…</p>
      ) : (
        <>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {sh.items.map((it, i) => (
              <div key={it.card.uid} className="flex flex-col items-center gap-1">
                <CardView card={it.card} small onClick={() => act("card", { idx: i })} disabled={it.sold || h.gold < it.price} />
                <span className={`text-xs font-bold ${it.sold ? "text-white/40 line-through" : h.gold >= it.price ? "text-amber-200" : "text-rose-300"}`}>{it.sold ? "팔림" : `🪙${it.price}`}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button disabled={sh.removed || h.gold < TUNING.priceRemove} onClick={() => setRemoving(true)} className={`${BTN} border border-white/15 bg-black/40 text-white`}>
              🗑️ 카드 제거 🪙{TUNING.priceRemove}
            </button>
            <button disabled={sh.bandage || h.gold < TUNING.priceBandage || h.hp >= h.maxHp} onClick={() => act("bandage")} className={`${BTN} border border-white/15 bg-black/40 text-white`}>
              🩹 붕대 +{TUNING.bandageHeal}HP 🪙{TUNING.priceBandage}
            </button>
            <button disabled={v.shopTorchBought >= TUNING.shopTorchLimit || h.gold < TUNING.priceTorch || v.torch >= v.torchMax} onClick={() => act("torch")} className={`${BTN} border border-white/15 bg-black/40 text-white`} title="원정대 공용 · 상점마다 2번까지">
              🔥 횃불 +{TUNING.shopTorch} 🪙{TUNING.priceTorch} ({TUNING.shopTorchLimit - v.shopTorchBought})
            </button>
            <button onClick={() => act("done")} className={`${BTN} bg-amber-500 text-black hover:bg-amber-400`}>
              ✔ 쇼핑 끝
            </button>
          </div>
        </>
      )}
      {removing && (
        <DeckModal
          title="🗑️ 덱에서 뺄 카드를 고르세요"
          cards={h.deck}
          onPick={(c) => {
            setRemoving(false);
            act("remove", { uid: c.uid });
          }}
          onClose={() => setRemoving(false)}
        />
      )}
    </div>
  );
}

/** 카드 고르기 → 대상 고르기. 3D 무대와 아래 손패가 함께 쓴다. */
function useCardPlay(v: GameState, me: Seat, onAction: (a: EngineAction) => void) {
  const [picked, setPicked] = useState<{ uid: number; round: string } | null>(null);
  const c = v.phase === "combat" ? v.combat : null;
  const h = c?.heroes[me];
  const round = `${v.roomsEntered}-${c?.round ?? 0}`;
  const sel = picked && picked.round === round && h && !h.ended && !h.down ? (h.hand.find((x) => x.uid === picked.uid) ?? null) : null;
  const target = sel ? (CARDS[sel.id].target as "enemy" | "ally" | "downed") : null;
  const clear = () => setPicked(null);

  function clickCard(x: CardInst) {
    if (!c || !h || h.ended || h.down) return;
    if (sel?.uid === x.uid) return clear();
    const d = CARDS[x.id];
    const alive = c.enemies.filter((e) => e.hp > 0);
    if (cardCost(x) < 0 || cardCost(x) > h.energy) {
      getTorchExpeditionSound().play("invalid");
      return;
    }
    if (d.target === "enemy" && alive.length === 1) {
      if (canPlay(v, me, x.uid, alive[0].uid)) onAction({ type: "PLAY", seat: me, uid: x.uid, target: alive[0].uid });
      clear();
      return;
    }
    if (d.target === "enemy" || d.target === "ally" || d.target === "downed") {
      if (d.target === "downed" && !c.heroes.some((hh) => hh.down)) {
        getTorchExpeditionSound().play("invalid");
        return;
      }
      setPicked({ uid: x.uid, round });
      getTorchExpeditionSound().play("select");
      return;
    }
    if (canPlay(v, me, x.uid)) onAction({ type: "PLAY", seat: me, uid: x.uid });
    clear();
  }
  function playOn(t: number) {
    if (!sel) return;
    if (canPlay(v, me, sel.uid, t)) onAction({ type: "PLAY", seat: me, uid: sel.uid, target: t });
    clear();
  }
  return { sel, target, clear, clickCard, playOn };
}

/** 3D 화면 아래의 원정대 상태 줄 — 인원수만큼 나란히, 3D의 자리 순서와 같다. */
function HeroPlates({ v, me, names, threat, target, onTarget }: { v: GameState; me: Seat; names: Record<Seat, string>; threat: number[]; target: string | null; onTarget: (seat: Seat) => void }) {
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${v.seatCount}, minmax(0, 1fr))` }}>
      {v.heroes.map((h, seat) => {
        const ch = v.combat?.heroes[seat];
        const down = !!ch?.down;
        const can = !!ch && ((target === "ally" && !down) || (target === "downed" && down));
        const hit = threat[seat] ?? 0;
        return (
          <button
            key={seat}
            type="button"
            disabled={!can}
            onClick={() => onTarget(seat)}
            aria-label={`${names[seat]} HP ${h.hp}/${h.maxHp}${hit ? `, 예상 피해 ${hit}` : ""}`}
            className={`min-w-0 rounded-lg border-2 px-1.5 py-1 text-left ${can ? "border-lime-300 bg-lime-300/15" : "bg-black/40"} ${down ? "opacity-60" : ""}`}
            style={can ? undefined : { borderColor: `${SEAT_COLORS[seat]}${seat === me ? "" : "66"}` }}
          >
            <span className="flex items-center justify-between gap-1 text-[11px] font-black text-white">
              <span className="truncate">
                {h.cls ? CLASSES[h.cls].emoji : "❔"} {seat === me ? "나" : names[seat]}
              </span>
              {v.phase !== "ended" && !down && <span className={seatPending(v, seat) ? "text-amber-200" : "text-lime-300"}>{seatPending(v, seat) ? "💭" : "✔"}</span>}
            </span>
            <Bar value={h.hp} max={h.maxHp} color={down ? "#52525b" : h.hp <= h.maxHp * 0.3 ? "linear-gradient(90deg,#dc2626,#fb923c)" : "linear-gradient(90deg,#16a34a,#4ade80)"} label={`${names[seat]} HP`} />
            <span className="mt-0.5 flex min-h-[16px] flex-wrap gap-0.5">
              {ch ? (
                <>
                  {!down && <Chip tone="bg-amber-600/70" title="에너지">⚡{ch.energy}</Chip>}
                  {ch.block > 0 && <Chip tone="bg-sky-600/70" title="방어">🛡️{ch.block}</Chip>}
                  {ch.taunt && <Chip tone="bg-red-600/80" title="도발">📣</Chip>}
                  {ch.str > 0 && <Chip tone="bg-red-800/70" title="힘">💪{ch.str}</Chip>}
                  {ch.weak > 0 && <Chip tone="bg-teal-700/70" title="약화">🌀{ch.weak}</Chip>}
                  {ch.vuln > 0 && <Chip tone="bg-fuchsia-700/70" title="취약">🎯{ch.vuln}</Chip>}
                  {Object.entries(ch.powers).map(([k, n]) => (
                    <Chip key={k} tone="bg-violet-700/70" title={`${POWERS[k as keyof typeof POWERS].name}: ${POWERS[k as keyof typeof POWERS].text(n ?? 0)}`}>
                      {POWERS[k as keyof typeof POWERS].emoji}
                      {n}
                    </Chip>
                  ))}
                  {hit > 0 && !down && (
                    <Chip tone={hit >= h.hp ? "animate-pulse bg-rose-600" : "bg-rose-800"} title="이번 적 차례에 받을 예상 피해(방어 뒤)">
                      ⚠️−{hit}
                    </Chip>
                  )}
                </>
              ) : (
                <span className="truncate text-[10px] text-white/60">
                  🪙{h.gold} 🃏{h.deck.length}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function CombatPanel({ v, me, names, pops, shakes, onAction, secLeft, play, guide, stage }: { v: GameState; me: Seat; names: Record<Seat, string>; pops: Pop[]; shakes: Record<string, number>; onAction: (a: EngineAction) => void; secLeft: number | null; play: ReturnType<typeof useCardPlay>; guide: Guide | null; /** 3D 무대가 적·영웅을 그리고 있음 */ stage: boolean }) {
  const c = v.combat!;
  const h = c.heroes[me];
  const { sel, target, clear, clickCard, playOn } = play;
  const threat = threatOf(v);

  // 키보드: 1~9 카드, E/Enter 턴 종료, Esc 취소
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape") clear();
      else if ((e.key === "e" || e.key === "E") && !h.ended && !h.down) onAction({ type: "END_TURN", seat: me, round: c.round });
      else if (/^[1-9]$/.test(e.key)) {
        const x = h.hand[Number(e.key) - 1];
        if (x) clickCard(x);
      }
    };
  });
  useEffect(() => {
    const fn = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);

  const kindLabel = c.kind === "boss" ? "🌑 최종 보스" : c.kind === "guardian" ? "🚪 층 수문장" : c.kind === "elite" ? "💀 정예" : "⚔️ 전투";
  const notReady = v.combat!.heroes.map((x, s) => (!x.down && !x.ended ? s : -1)).filter((s) => s >= 0);
  return (
    <div className="flex flex-col gap-2">
      {!stage && (
      <div className={`${PANEL} ${c.dark ? "ring-1 ring-violet-500/40" : ""}`}>
        <div className={H}>
          <span>
            {kindLabel} · 라운드 {c.round}
            {c.dark && <span className="ml-1 text-violet-300">🌑 어둠 (적 힘↑)</span>}
          </span>
          <span className="font-normal text-white/55">빨간 말풍선 = 다음 적 행동</span>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {c.enemies.map((e) => (
            <EnemyCard key={e.uid} v={v} e={e} names={names} pops={pops} shake={shakes[`e${e.uid}`] ?? 0} targetable={target === "enemy" && e.hp > 0} onTarget={() => playOn(e.uid)} />
          ))}
        </div>
      </div>
      )}

      {stage ? (
        <HeroPlates v={v} me={me} names={names} threat={threat} target={target} onTarget={playOn} />
      ) : (
      <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-4">
        {v.heroes.map((_, seat) => (
          <HeroCard
            key={seat}
            v={v}
            seat={seat}
            me={me}
            names={names}
            pops={pops}
            shake={shakes[`h${seat}`] ?? 0}
            threat={threat[seat] ?? 0}
            targetable={(target === "ally" && !c.heroes[seat].down) || (target === "downed" && c.heroes[seat].down)}
            onTarget={() => playOn(seat)}
          />
        ))}
      </div>
      )}

      <div className={`${PANEL} relative`}>
        {h.down ? (
          <p className="py-4 text-center text-sm text-white/70">😵 쓰러졌어요 — 동료가 이기면 일어나요 (🔥 횃불 −1). 사제의 🕊️부활로 바로 일어날 수도 있어요.</p>
        ) : (
          <>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-amber-200 bg-gradient-to-b from-amber-400 to-orange-600 text-lg font-black text-black shadow-[0_0_14px_rgba(251,191,36,0.6)]" title="에너지 — 카드 왼쪽 위 숫자만큼 써요">
                  {h.energy}
                </span>
                <span className="text-[11px] text-white/60">
                  🂠 뽑을 카드 {h.draw.length} · 버린 카드 {h.discard.length}
                  {h.exhaust.length > 0 && ` · 소멸 ${h.exhaust.length}`}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {sel && (
                  <span className="rounded-full bg-amber-400/20 px-2 py-1 text-[11px] font-bold text-amber-100">
                    🎯 {target === "enemy" ? "적을" : target === "downed" ? "쓰러진 동료를" : "동료를"} 고르세요
                    <button onClick={clear} className="ml-1 underline">
                      취소
                    </button>
                  </span>
                )}
                <button
                  disabled={h.ended}
                  onClick={() => {
                    clear();
                    onAction({ type: "END_TURN", seat: me, round: c.round });
                  }}
                  className={`${BTN} ${h.ended ? "bg-white/10 text-white/60" : secLeft !== null && secLeft <= 10 ? "animate-pulse bg-rose-500 text-white" : "bg-amber-500 text-black hover:bg-amber-400"} ${guide?.endTurn && !h.ended ? "ring-4 ring-amber-200/80" : ""}`}
                >
                  {h.ended ? `✔ 턴 종료 — ${notReady.length ? `${notReady.map((s) => names[s]).join(", ")} 기다리는 중` : "적 차례"}` : "⏭ 턴 종료 (E)"}
                </button>
              </div>
            </div>
            <div className="flex snap-x gap-2 overflow-x-auto px-1 pb-1 pt-4 sm:flex-wrap sm:justify-center sm:overflow-visible">
              {h.hand.length === 0 && <p className="w-full py-6 text-center text-sm text-white/50">손에 카드가 없어요</p>}
              {h.hand.map((x, i) => (
                <div key={x.uid} className="relative">
                  <CardView card={x} selected={sel?.uid === x.uid} tip={!sel && !!guide?.cards.includes(x.uid)} disabled={h.ended || cardCost(x) < 0 || cardCost(x) > h.energy} onClick={() => clickCard(x)} />
                  <span className="absolute -bottom-1 right-1 hidden text-[9px] text-white/40 sm:block">{i + 1}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function FinalPanel({ v, me, names, onGameEnd }: { v: GameState; me: Seat; names: Record<Seat, string>; onGameEnd: () => void }) {
  const won = v.outcome?.won;
  return (
    <div className={`${PANEL} ${won ? "border-amber-300/50" : "border-rose-400/40"}`}>
      <div className="flex flex-col items-center gap-1 py-2 text-center">
        <span className="text-5xl">{won ? "🌅" : "🕯️"}</span>
        <b className="text-xl text-white">{won ? "원정 성공! 던전에 빛이 돌아왔어요" : `원정 실패 — ${v.outcome?.floor}층에서 횃불이 꺼졌어요`}</b>
        <span className="text-xs text-white/60">
          들어간 방 {v.roomsEntered}개 · 유물 {v.relics.map((r) => RELICS[r].emoji).join("") || "없음"} · 남은 횃불 🔥{v.torch}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {v.heroes.map((h, seat) => {
          const t = tallyOf(v.tally, seat);
          return (
            <div key={seat} className={`rounded-xl px-2.5 py-2 ${seat === me ? "bg-amber-400/10 ring-1 ring-amber-300/40" : "bg-black/30"}`}>
              <div className="flex items-center justify-between text-sm font-bold text-white">
                <span>{heroName(v, seat, names)}</span>
                <span className="text-xs text-white/60">🃏 덱 {h.deck.length}장</span>
              </div>
              <div className="mt-1 grid grid-cols-3 gap-1 text-[11px] text-white/75">
                <span>⚔️ 피해 {t.damage ?? 0}</span>
                <span>🛡️ 방어 {t.blockGained ?? 0}</span>
                <span>💖 회복 {t.healed ?? 0}</span>
                <span>💀 처치 {t.kills ?? 0}</span>
                <span>🎴 카드 {t.cardsPlayed ?? 0}</span>
                <span>💥 최대 {t.maxHit ?? 0}</span>
              </div>
            </div>
          );
        })}
      </div>
      <button onClick={onGameEnd} className="mt-3 w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black hover:bg-amber-300">
        결과 저장하고 나가기
      </button>
    </div>
  );
}

function TorchMeter({ v, pulse }: { v: GameState; pulse: number }) {
  return (
    <div key={pulse} className={`flex items-center gap-1 rounded-full bg-black/40 px-2 py-1 ${pulse ? "animate-[te-glow_0.8s_ease-out]" : ""}`} title={`횃불 ${v.torch}/${v.torchMax} — 방에 들어갈 때마다 1씩 타요. 0이면 어둠!`} aria-label={`횃불 ${v.torch}/${v.torchMax}`}>
      <span className="text-[11px] font-bold text-amber-100">🔥 {v.torch}<span className="text-white/50 sm:hidden">/{v.torchMax}</span></span>
      <span className="hidden gap-px sm:flex">
        {Array.from({ length: v.torchMax }, (_, i) => (
          <span key={i} className={`h-3 w-1.5 rounded-sm ${i < v.torch ? (v.torch <= 2 ? "bg-rose-400" : "bg-amber-400") : "bg-white/10"}`} />
        ))}
      </span>
    </div>
  );
}

// ── 본체 ───────────────────────────────────────────────────

export default function TorchExpeditionBoard({ state: v, viewerSeat: me, names, deadlineMs, nowMs, onAction, onGameEnd, onRulebook }: TorchExpeditionBoardProps) {
  const sound = getTorchExpeditionSound;
  useSuiteBgm(sound, v.phase !== "ended", torchIntensity(v));
  const secLeft = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const myPending = seatPending(v, me);

  // ── 3D 무대 · 도움말 ──
  const board = useBoardView("torch-expedition-view");
  const lowDetail = useLowDetail();
  const stage = board.view === "3d";
  const [stageFx] = useState(() => new StageFx());
  const [hub] = useState(() => new AnchorHub());
  const [calm] = useState(() => typeof window !== "undefined" && ((window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false) || !!document.documentElement.dataset.reduceMotion));
  const prefs = useGuidePrefs();
  const play = useCardPlay(v, me, onAction);
  const guide = useMemo(() => (prefs.on ? guideOf(v, me, names, play.sel) : null), [prefs.on, v, me, names, play.sel]);
  const picks = guide?.picks ?? [];
  const live = useRef({ v, play, onAction });
  useEffect(() => {
    live.current = { v, play, onAction };
  });
  const playOn = useCallback((t: number) => live.current.play.playOn(t), []);
  const vote = useCallback((choice: number) => live.current.onAction({ type: "VOTE", seat: me, stage: live.current.v.stage, choice }), [me]);
  const pickHero = useCallback((cls: ClassId) => live.current.onAction({ type: "PICK", seat: me, cls }), [me]);

  // ── 연출: fx 목록을 순서대로 펼쳐 보여 주고 소리 낸다 ──
  const [pops, setPops] = useState<Pop[]>([]);
  const [shakes, setShakes] = useState<Record<string, number>>({});
  const [banner, setBanner] = useState<Banner | null>(null);
  const [screenShake, setScreenShake] = useState(0);
  const [torchPulse, setTorchPulse] = useState(0);
  const [showDeck, setShowDeck] = useState(false);
  const seqRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);
  const idRef = useRef(1);
  const fxRef = useRef<{ fx: FxEvent[]; seq: number; state: GameState }>({ fx: v.fx, seq: v.fxSeq, state: v });
  useEffect(() => {
    fxRef.current = { fx: v.fx, seq: v.fxSeq, state: v };
  });

  useEffect(() => {
    const { fx: list, seq, state } = fxRef.current;
    if (seqRef.current === null) {
      seqRef.current = seq;
      return;
    }
    if (seq === seqRef.current) return;
    seqRef.current = seq;
    const enemyPhaseAt = list.findIndex((f) => f.t === "enemyTurn");
    let t = 0;
    const nameOfRef = (ref: string) => {
      if (ref.startsWith("h")) return names[Number(ref.slice(1))] ?? "";
      const e = (state.combat?.enemies ?? []).find((x) => `e${x.uid}` === ref);
      return e ? ENEMIES[e.id].name : "";
    };
    list.forEach((f, i) => {
      // 적 차례는 한 박자씩 천천히, 카드 효과는 빠르게
      const slow = enemyPhaseAt >= 0 && i >= enemyPhaseAt;
      const gap = f.t === "act" ? 330 : slow ? 150 : f.t === "play" ? 0 : 70;
      t += gap;
      const at = t;
      const id = window.setTimeout(() => {
        stageFx.push(f);
        const cue = cueForFx(f, me);
        if (cue) sound().play(cue.name, cue.arg);
        const add = (ref: string, text: string, cls: string) => {
          const pid = idRef.current++;
          setPops((p) => [...p.slice(-24), { id: pid, ref, text, cls }]);
          const rid = window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== pid)), 1050);
          timersRef.current.push(rid);
        };
        const shake = (ref: string) => setShakes((s) => ({ ...s, [ref]: (s[ref] ?? 0) + 1 }));
        switch (f.t) {
          case "hit":
            if (f.n > 0) {
              add(f.to, `-${f.n}`, f.n >= 15 ? "text-3xl text-yellow-300" : "text-rose-400");
              shake(f.to);
              if (f.n >= 15 || (f.to.startsWith("h") && f.n >= 10)) setScreenShake((x) => x + 1);
            } else add(f.to, "막음!", "text-sky-300");
            break;
          case "block":
            add(f.to, `+${f.n}🛡️`, "text-sky-300");
            break;
          case "heal":
            add(f.to, `+${f.n}💖`, "text-lime-300");
            break;
          case "burnTick":
            add(f.to, `🔥-${f.n}`, "text-orange-400");
            shake(f.to);
            break;
          case "status": {
            const label: Record<string, string> = { burn: `🔥${f.n}`, weak: `🌀약화 ${f.n}`, vuln: `🎯취약 ${f.n}`, str: `💪+${f.n}`, stun: "💫기절!", taunt: "📣도발!", power: "✨지속", energy: `⚡+${f.n}`, draw: `🂠+${f.n}`, cleanse: "💧정화" };
            add(f.to, label[f.s] ?? "", "text-base text-violet-200");
            break;
          }
          case "die":
            add(f.to, "💀 처치!", "text-2xl text-yellow-200");
            break;
          case "down":
            add(f.to, "😵 쓰러짐", "text-xl text-rose-300");
            setScreenShake((x) => x + 1);
            break;
          case "revive":
            add(f.to, "🕊️ 일어남!", "text-lime-200");
            break;
          case "phoenix":
            add(f.to, "🪶 불사조!", "text-orange-200");
            break;
          case "summon":
            add(f.to, "📯 등장!", "text-violet-200");
            break;
          case "act":
            add(f.from, `「${f.move}」`, "text-sm text-amber-100");
            shake(f.from);
            break;
          case "torch":
            setTorchPulse((x) => x + 1);
            break;
          case "dark":
            setBanner({ id: idRef.current++, text: "🌑 어둠", sub: "횃불이 없어요! 모두 HP −4 · 적 힘 +2", tone: "dark" });
            break;
          case "enemyTurn":
            setBanner({ id: idRef.current++, text: "👹 적의 차례", tone: "red" });
            break;
          case "combat":
            setBanner({ id: idRef.current++, text: f.kind === "boss" ? "🌑 어둠을 먹는 자" : f.kind === "guardian" ? "🚪 층 수문장" : f.kind === "elite" ? "💀 정예 등장" : "⚔️ 전투 시작", sub: (state.combat?.enemies ?? []).map((e) => `${ENEMIES[e.id].emoji}${ENEMIES[e.id].name}`).join(" · "), tone: f.kind === "combat" ? "red" : "dark" });
            break;
          case "win":
            setBanner({ id: idRef.current++, text: "🏆 승리!", sub: f.kind === "boss" ? undefined : "카드 보상을 골라요", tone: "gold" });
            break;
          case "lose":
            setBanner({ id: idRef.current++, text: "🕯️ 원정 실패", tone: "dark" });
            break;
          case "floor":
            setBanner({ id: idRef.current++, text: `${state.floorPlan[f.n - 1] !== undefined ? biomeOf({ floorPlan: state.floorPlan, floorIdx: f.n - 1 }).emoji : "🪜"} ${f.n}층`, sub: biomeOf({ floorPlan: state.floorPlan, floorIdx: f.n - 1 }).name, tone: "gold" });
            break;
          case "relic":
            setBanner({ id: idRef.current++, text: `${RELICS[f.id].emoji} ${RELICS[f.id].name}`, sub: RELICS[f.id].text, tone: "gold" });
            break;
          case "door":
            if (f.kind === "treasure") setBanner({ id: idRef.current++, text: "💰 보물 상자!", sub: `모두 골드 +${TUNING.treasureGold} · 횃불 +${TUNING.treasureTorch}`, tone: "gold" });
            break;
          case "victory":
            setBanner({ id: idRef.current++, text: "🌅 원정 성공!", sub: "던전에 빛이 돌아왔어요", tone: "gold" });
            break;
          case "play": {
            const d = CARDS[f.card];
            add(`h${f.seat}`, `${d.emoji} ${d.name}${f.up ? "+" : ""}`, "text-sm text-white");
            if (f.target) void nameOfRef(f.target);
            break;
          }
          default:
            break;
        }
      }, at);
      timersRef.current.push(id);
    });
  }, [v.fxSeq, me, names, sound, stageFx]);

  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), 1500);
    return () => window.clearTimeout(id);
  }, [banner]);
  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  // 마지막 5초 째깍
  const tickRef = useRef(-1);
  useEffect(() => {
    if (!myPending || secLeft === null || secLeft > 5 || secLeft <= 0 || tickRef.current === secLeft) return;
    tickRef.current = secLeft;
    sound().play("tick");
  }, [myPending, secLeft, sound]);

  const b = biomeOf(v);
  const myHero = v.heroes[me];
  const recent = useMemo(() => v.log.slice(-7).reverse(), [v.log]);
  const progress = progressOf(v);

  return (
    <div
      key={screenShake}
      className={`relative flex flex-col gap-2 overflow-hidden rounded-3xl p-2 text-white sm:p-3 ${screenShake ? "animate-[te-shake_0.4s_ease-out]" : ""}`}
      style={{ background: `radial-gradient(ellipse at 50% -10%, rgba(251,191,36,${0.05 + v.torch * 0.022}), transparent 60%), linear-gradient(180deg, ${b.bg[0]}, ${b.bg[1]})` }}
    >
      <style>{`
        @keyframes te-pop{0%{transform:translateY(6px) scale(.6);opacity:0}15%{transform:translateY(-6px) scale(1.25);opacity:1}100%{transform:translateY(-38px) scale(1);opacity:0}}
        @keyframes te-shake{0%,100%{transform:translate(0,0)}20%{transform:translate(-6px,2px)}40%{transform:translate(6px,-2px)}60%{transform:translate(-4px,1px)}80%{transform:translate(3px,0)}}
        @keyframes te-recoil{0%{transform:translateX(0);filter:brightness(1)}20%{transform:translateX(9px) rotate(5deg);filter:brightness(3)}60%{transform:translateX(-4px)}100%{transform:translateX(0);filter:brightness(1)}}
        @keyframes te-hurt{0%,100%{transform:translateX(0)}25%{transform:translateX(-5px);filter:drop-shadow(0 0 6px #f43f5e)}50%{transform:translateX(5px)}75%{transform:translateX(-2px)}}
        @keyframes te-fadein{0%{opacity:1}100%{opacity:0}}
        @keyframes te-idle{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
        @keyframes te-flicker{0%,100%{transform:scale(1) rotate(-2deg);filter:brightness(1)}50%{transform:scale(1.12) rotate(2deg);filter:brightness(1.3)}}
        @keyframes te-glow{0%{box-shadow:0 0 0 0 rgba(251,191,36,.9)}100%{box-shadow:0 0 0 14px rgba(251,191,36,0)}}
        @keyframes te-banner{0%{transform:scale(.6);opacity:0}15%{transform:scale(1.08);opacity:1}25%{transform:scale(1)}85%{opacity:1}100%{opacity:0;transform:scale(1.04)}}
      `}</style>
      {v.phase === "combat" && <MyTurnOverlay isMyTurn={myPending} sound={false} />}

      {banner && (
        <div key={banner.id} className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center">
          <div className={`animate-[te-banner_1.5s_ease-out_forwards] rounded-2xl px-6 py-3 text-center shadow-2xl ${banner.tone === "gold" ? "bg-amber-500/90 text-black" : banner.tone === "red" ? "bg-rose-700/90" : banner.tone === "blue" ? "bg-sky-700/90" : "bg-violet-950/95 ring-1 ring-violet-400/50"}`}>
            <div className="text-2xl font-black sm:text-3xl">{banner.text}</div>
            {banner.sub && <div className="mt-0.5 text-xs font-bold opacity-85">{banner.sub}</div>}
          </div>
        </div>
      )}

      {/* header — 휴대폰에선 두 줄이 한 덩어리로 이어 붙어 3D 화면 자리를 아낀다 */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 sm:contents">
      <div className="contents flex-wrap items-center justify-between gap-2 sm:flex">
        <div className="flex flex-wrap items-center gap-2 text-sm font-black">
          <span className="hidden sm:inline">🔥 횃불 원정대</span>
          {v.phase !== "pick" && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
              {b.emoji} {v.floorIdx + 1}/{v.floorPlan.length}층 · 방 {Math.min(v.step + 1, 5)}/5
            </span>
          )}
          {v.phase !== "pick" && <TorchMeter v={v} pulse={torchPulse} />}
        </div>
        <div className="flex items-center gap-1.5">
          {secLeft !== null && v.phase !== "ended" && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${secLeft <= 5 && myPending ? "animate-pulse bg-rose-500/80" : "bg-white/10"}`}>⏱ {secLeft}s</span>}
          <ViewToggle board={board} />
          <SuiteSoundHud suite={sound} icon="🔥" label="Torchlit Depths" preview="combat" />
          <button onClick={onRulebook} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:border-white/40" aria-label="룰북">
            📖<span className="hidden sm:inline"> 룰북</span>
          </button>
        </div>
      </div>

      {v.phase !== "pick" && (
        <div className="contents flex-wrap items-center gap-2 sm:flex">
          <div className="hidden h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-white/10 sm:block" title={`원정 진행도 ${Math.round(progress * 100)}%`}>
            <div className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-500 transition-[width] duration-700" style={{ width: `${progress * 100}%` }} />
          </div>
          {v.relics.length > 0 && (
            <div className="flex gap-1" aria-label="유물">
              {v.relics.map((r) => (
                <span key={r} title={`${RELICS[r].name}: ${RELICS[r].text}`} className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-300/15 text-base ring-1 ring-amber-300/30">
                  {RELICS[r].emoji}
                </span>
              ))}
            </div>
          )}
          {myHero.cls && (
            <button onClick={() => setShowDeck(true)} className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] text-white/75 hover:border-white/40">
              🃏 내 덱 {myHero.deck.length}
            </button>
          )}
        </div>
      )}
      </div>

      <GuideBar v={v} me={me} guide={guide} prefs={prefs} />

      {stage && (
        <DungeonStage
          v={v}
          me={me}
          names={names}
          colors={SEAT_COLORS}
          fx={stageFx}
          hub={hub}
          lowDetail={lowDetail}
          calm={calm}
          selected={play.sel}
          target={play.target}
          intentOf={(e) => intentInfo(v, e, names)}
          onPlayOn={playOn}
          onVote={vote}
          onPick={pickHero}
          picks={picks}
          popsOf={(ref) => <PopLayer pops={pops} refKey={ref} />}
        />
      )}

      {v.phase === "pick" && <PickPanel v={v} me={me} names={names} picks={picks} onAction={onAction} />}
      {v.phase === "map" && <MapPanel v={v} me={me} names={names} picks={picks} compact={stage} onAction={onAction} />}
      {v.phase === "relic" && <RelicPanel v={v} me={me} names={names} compact={stage} onAction={onAction} />}
      {v.phase === "event" && <EventPanel v={v} me={me} names={names} onAction={onAction} />}
      {v.phase === "reward" && <RewardPanel v={v} me={me} names={names} tips={guide?.cards ?? []} onAction={onAction} />}
      {v.phase === "campfire" && <CampPanel key={v.stage} v={v} me={me} names={names} picks={picks} compact={stage} onAction={onAction} />}
      {v.phase === "shop" && v.shop && <ShopPanel key={v.stage} v={v} me={me} names={names} onAction={onAction} />}
      {v.phase === "combat" && v.combat && <CombatPanel key={`${v.roomsEntered}-${v.combat.round}`} v={v} me={me} names={names} pops={pops} shakes={shakes} onAction={onAction} secLeft={secLeft} play={play} guide={guide} stage={stage} />}
      {v.phase === "ended" && <FinalPanel v={v} me={me} names={names} onGameEnd={onGameEnd} />}

      {/* 원정대 (전투 밖) */}
      {v.phase !== "combat" && v.phase !== "pick" && stage && <HeroPlates v={v} me={me} names={names} threat={[]} target={null} onTarget={() => {}} />}
      {v.phase !== "combat" && v.phase !== "pick" && !stage && (
        <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-4">
          {v.heroes.map((_, seat) => (
            <HeroCard key={seat} v={v} seat={seat} me={me} names={names} pops={pops} shake={shakes[`h${seat}`] ?? 0} targetable={false} onTarget={() => {}} threat={0} />
          ))}
        </div>
      )}

      {/* 기록 */}
      <div className={`${PANEL} py-2`}>
        <div className="mb-1 text-[10px] font-bold text-white/45">📜 원정 일지</div>
        <ul className="flex flex-col gap-0.5 text-[11px] text-white/75">
          {recent.map((line, i) => (
            <li key={`${v.log.length}-${i}`} className={i === 0 ? "text-white" : ""}>
              {line}
            </li>
          ))}
        </ul>
      </div>

      {showDeck && myHero.cls && <DeckModal title={`🃏 내 덱 (${myHero.deck.length}장) — ${CLASSES[myHero.cls].emoji} ${CLASSES[myHero.cls].name}`} cards={myHero.deck} onClose={() => setShowDeck(false)} />}
    </div>
  );
}

export function roomLabel(k: RoomKind) {
  return `${ROOMS[k].emoji} ${ROOMS[k].name}`;
}
