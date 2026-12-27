"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Loading3D } from "@/games/shared/three/viewPref";
import { CLASSES, CLASS_IDS, ENEMIES, RELICS, ROOMS, type ClassId } from "./content";
import { cardName, moveOf, type CardInst, type EnemyState, type GameState, type Seat } from "./engine";
import { STATUS_HELP, previewDamage } from "./guide";
import type { StageView } from "./three/DungeonScene3D";
import type { AnchorHub, StageFx } from "./three/stageFx";

/**
 * 3D 던전 무대: 캔버스 + 그 위에 얹는 글자(적 예고·체력, 문·유물·영웅 이름표)와 자세히 보기 창.
 * 상태가 다음 방으로 넘어가도 마지막 일격·문 열리는 모습이 보이도록 앞 장면을 잠깐 더 붙들고 있는다
 * (아래 손패·선택 칸은 기다리지 않고 바로 다음 단계로 넘어간다).
 */

const DungeonScene3D = dynamic(() => import("./three/DungeonScene3D"), { ssr: false, loading: () => <Loading3D label="🔥 횃불에 불을 붙이는 중…" /> });

const HOLD_MS = { door: 750, win: 1700, lose: 1700 } as const;
type Held = { state: GameState; view: "door" | "win" | "lose"; door: number | null };

export interface IntentView {
  icon: string;
  text: string;
  targetSeat: Seat | null;
  danger: number;
}

export interface DungeonStageProps {
  v: GameState;
  me: Seat;
  names: Record<Seat, string>;
  colors: readonly string[];
  fx: StageFx;
  hub: AnchorHub;
  lowDetail: boolean;
  calm: boolean;
  selected: CardInst | null;
  target: "enemy" | "ally" | "downed" | null;
  intentOf: (e: EnemyState) => IntentView;
  onPlayOn: (target: number) => void;
  onVote: (choice: number) => void;
  onPick: (c: ClassId) => void;
  /** 추천 표시(도움말이 켜져 있을 때) */
  picks: (number | string)[];
  popsOf: (ref: string) => ReactNode;
}

const TAG = "invisible absolute left-0 top-0 will-change-transform";

function statusRows(s: Partial<Record<keyof typeof STATUS_HELP, number | boolean>>) {
  return (Object.keys(STATUS_HELP) as (keyof typeof STATUS_HELP)[]).filter((k) => !!s[k]).map((k) => ({ ...STATUS_HELP[k], k, n: typeof s[k] === "number" ? (s[k] as number) : null }));
}

function StatusChips({ rows }: { rows: ReturnType<typeof statusRows> }) {
  if (!rows.length) return null;
  return (
    <span className="flex flex-wrap justify-center gap-0.5">
      {rows.map((r) => (
        <span key={r.k} className="rounded bg-black/75 px-1 text-[10px] font-bold leading-[15px] text-white">
          {r.emoji}
          {r.n ?? ""}
        </span>
      ))}
    </span>
  );
}

function EnemyTag({ e, info, me, names, preview, targetable, onClick, hub, pops }: { e: EnemyState; info: IntentView; me: Seat; names: Record<Seat, string>; preview: number | null; targetable: boolean; onClick: () => void; hub: AnchorHub; pops: ReactNode }) {
  const def = ENEMIES[e.id];
  const mv = moveOf(e);
  const atMe = info.targetSeat === me || (!!mv.atk && !!mv.all && !e.stun);
  const who = e.stun ? "쉬어요" : mv.atk && mv.all ? "모두를 공격" : info.targetSeat !== null ? (info.targetSeat === me ? "나를 노려요" : `${names[info.targetSeat] ?? `${info.targetSeat + 1}번`} 노림`) : mv.summon ? "부하 소환" : mv.eatTorch ? "횃불을 먹어요" : mv.heal ? "회복해요" : mv.str || mv.strAll ? "힘 모으기" : "방어해요";
  const n = mv.atk && !e.stun ? `${Math.round(info.danger / (mv.hits ?? 1))}${mv.hits && mv.hits > 1 ? `×${mv.hits}` : ""}` : "";
  const pct = Math.max(0, (e.hp / e.maxHp) * 100);
  const lose = preview !== null ? Math.min(100, (preview / e.maxHp) * 100) : 0;
  return (
    <button
      ref={hub.bind(`e${e.uid}`)}
      type="button"
      onClick={onClick}
      aria-label={`${def.name}, 체력 ${e.hp}/${e.maxHp}, 다음 행동 ${info.text}${targetable ? " — 눌러서 이 적에게 카드 쓰기" : " — 눌러서 자세히 보기"}`}
      className={`${TAG} flex w-[82px] flex-col items-center gap-0.5 rounded-lg p-0.5 sm:w-[118px] ${targetable ? "bg-amber-300/25 ring-2 ring-amber-300" : ""}`}
    >
      {pops}
      <span className={`flex w-full flex-col items-center rounded-lg px-1 py-0.5 leading-none text-white shadow-md ${atMe ? "bg-rose-600" : n ? "bg-rose-950/90 ring-1 ring-rose-400/50" : "bg-slate-800/90"}`}>
        <b className="text-[15px] tabular-nums sm:text-lg">
          {info.icon}
          {n}
        </b>
        <span className="max-w-full truncate text-[10px] font-bold sm:text-[11px]">{who}</span>
      </span>
      <span className="max-w-full truncate text-[10px] font-bold text-white [text-shadow:0_1px_3px_#000,0_0_2px_#000] sm:text-[11px]">{def.name}</span>
      <span className="relative block h-3.5 w-full overflow-hidden rounded-full bg-black/80 ring-1 ring-white/25">
        <span className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-rose-600 to-rose-400 transition-[width] duration-500" style={{ width: `${pct}%` }} />
        {lose > 0 && <span className="absolute inset-y-0 animate-pulse bg-yellow-200" style={{ left: `${pct - lose}%`, width: `${lose}%` }} />}
        <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black tabular-nums text-white [text-shadow:0_1px_2px_#000]">{e.hp}</span>
      </span>
      {preview !== null && preview > 0 ? (
        <span className="rounded bg-yellow-300 px-1 text-[11px] font-black leading-4 text-black">{preview >= e.hp ? "💀 쓰러뜨려요!" : `−${preview}`}</span>
      ) : (
        <StatusChips rows={statusRows({ block: e.block, burn: e.burn, weak: e.weak, vuln: e.vuln, str: e.str, stun: e.stun })} />
      )}
    </button>
  );
}

/** 적·동료를 눌렀을 때: 지금 상태와 다음 행동을 풀어 쓴 설명. */
function Details({ v, refKey, names, intentOf, onClose }: { v: GameState; refKey: string; names: Record<Seat, string>; intentOf: (e: EnemyState) => IntentView; onClose: () => void }) {
  const c = v.combat;
  if (!c) return null;
  const enemy = refKey[0] === "e" ? c.enemies.find((e) => `e${e.uid}` === refKey && e.hp > 0) : undefined;
  const seat = refKey[0] === "h" ? Number(refKey.slice(1)) : -1;
  if (!enemy && seat < 0) return null;
  const ch = seat >= 0 ? c.heroes[seat] : undefined;
  const cls = seat >= 0 ? v.heroes[seat].cls : null;
  const title = enemy ? `${ENEMIES[enemy.id].emoji} ${ENEMIES[enemy.id].name}` : `${cls ? CLASSES[cls].emoji : ""} ${names[seat] ?? ""}${cls ? ` · ${CLASSES[cls].name}` : ""}`;
  const hp = enemy ? `${enemy.hp}/${enemy.maxHp}` : `${v.heroes[seat].hp}/${v.heroes[seat].maxHp}`;
  const rows = enemy ? statusRows({ block: enemy.block, burn: enemy.burn, weak: enemy.weak, vuln: enemy.vuln, str: enemy.str, stun: enemy.stun }) : statusRows({ block: ch?.block, weak: ch?.weak, vuln: ch?.vuln, str: ch?.str, taunt: ch?.taunt });
  return (
    <div className="absolute inset-x-2 bottom-2 z-20 mx-auto max-w-md rounded-xl border border-white/20 bg-[#17120d]/95 p-2.5 text-white shadow-2xl" role="dialog" aria-label={`${title} 자세히`}>
      <div className="flex items-center justify-between gap-2">
        <b className="truncate text-sm">
          {title} <span className="text-xs font-semibold text-white/60">❤️ {hp}</span>
        </b>
        <button type="button" onClick={onClose} className="shrink-0 rounded-full border border-white/25 px-3 py-1 text-xs text-white/80 hover:border-white/60">
          닫기
        </button>
      </div>
      {enemy && (
        <p className="mt-1 break-keep rounded-lg bg-rose-900/50 px-2 py-1 text-[12px]">
          <b>다음 행동</b> {intentOf(enemy).icon} {intentOf(enemy).text}
        </p>
      )}
      {ch && !!ch.hand.length && <p className="mt-1 break-keep text-[11px] text-white/70">손패: {ch.hand.map(cardName).join(" · ")}</p>}
      {rows.length ? (
        <ul className="mt-1 flex flex-col gap-0.5 text-[11.5px] leading-snug text-white/85">
          {rows.map((r) => (
            <li key={r.k} className="break-keep">
              {r.emoji} <b>{r.name}{r.n !== null ? ` ${r.n}` : ""}</b> — {r.text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[11px] text-white/55">걸려 있는 효과가 없어요.</p>
      )}
    </div>
  );
}

export default function DungeonStage(props: DungeonStageProps) {
  const { v, me, names, colors, fx, hub, lowDetail, calm, selected, target, intentOf, onPlayOn, onVote, onPick, picks, popsOf } = props;

  // ── 앞 장면 붙들기 ──
  const [prev, setPrev] = useState(v);
  const [held, setHeld] = useState<Held | null>(null);
  if (prev !== v) {
    setPrev(v);
    if (prev.seed !== v.seed) setHeld(null);
    else if (prev.phase === "combat" && v.phase !== "combat") setHeld({ state: prev, view: v.phase === "ended" && !v.outcome?.won ? "lose" : "win", door: null });
    else if (prev.phase === "map" && v.roomsEntered > prev.roomsEntered) {
      const doors = prev.doors[prev.step] ?? [];
      const at = v.room ? doors.indexOf(v.room) : -1;
      setHeld({ state: prev, view: "door", door: at >= 0 ? at : 0 });
    }
  }
  useEffect(() => {
    if (!held) return;
    const id = window.setTimeout(() => setHeld(null), HOLD_MS[held.view]);
    return () => window.clearTimeout(id);
  }, [held]);
  const shown = held?.state ?? v;
  const view: StageView = held?.view ?? "live";
  const live = view === "live";

  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const [detail, setDetail] = useState<string | null>(null);
  const toggle = useCallback((ref: string) => setDetail((d) => (d === ref ? null : ref)), []);
  const onEnemy = useCallback(
    (uid: number) => {
      if (target === "enemy") onPlayOn(uid);
      else toggle(`e${uid}`);
    },
    [target, onPlayOn, toggle],
  );
  const onHero = useCallback(
    (seat: Seat) => {
      if (target === "ally" || target === "downed") onPlayOn(seat);
      else toggle(`h${seat}`);
    },
    [target, onPlayOn, toggle],
  );

  const c = shown.phase === "combat" ? shown.combat : null;
  const previews = useMemo(() => {
    const out = new Map<number, number>();
    if (selected && target === "enemy" && v.combat) for (const e of v.combat.enemies) if (e.hp > 0) out.set(e.uid, previewDamage(v, me, selected.uid, e));
    return out;
  }, [v, me, selected, target]);

  const setKey = `${shown.phase}-${shown.roomsEntered}-${shown.phase === "map" ? `${shown.floorIdx}.${shown.step}` : ""}`;
  const labelBox = "rounded-lg bg-black/70 px-2 py-1 text-center text-white ring-1 ring-white/15";
  return (
    <div data-table-3d className="relative h-[clamp(280px,38svh,420px)] w-full overflow-hidden rounded-2xl border border-black/50 bg-[#0b0806] sm:h-[clamp(320px,50svh,580px)] [html[data-game-full]_&]:h-[320px]">
      <DungeonScene3D key={lowDetail ? "low" : "high"} v={shown} view={view} openDoor={held?.door ?? null} me={me} names={names} colors={colors} target={live ? target : null} onEnemy={onEnemy} onHero={onHero} onVote={onVote} onPick={onPick} fx={fx} hub={hub} lowDetail={lowDetail} calm={calm} onReady={onReady} />
      {!ready && (
        <div className="absolute inset-0 z-10">
          <Loading3D label="🔥 횃불에 불을 붙이는 중…" />
        </div>
      )}
      {/* 방이 바뀔 때 어둠에서 밝아지기 */}
      <div key={setKey} className="pointer-events-none absolute inset-0 animate-[te-fadein_0.55s_ease-out_forwards] bg-black" />

      {live &&
        c?.enemies
          .filter((e) => e.hp > 0)
          .map((e) => <EnemyTag key={e.uid} e={e} info={intentOf(e)} me={me} names={names} preview={previews.get(e.uid) ?? null} targetable={target === "enemy"} onClick={() => onEnemy(e.uid)} hub={hub} pops={popsOf(`e${e.uid}`)} />)}

      {shown.heroes.map((h, s) =>
        h.cls ? (
          <div key={s} ref={hub.bind(`n${s}`)} className={`${TAG} pointer-events-none flex max-w-[84px] flex-col items-center`}>
            {popsOf(`h${s}`)}
            {/* 전투 중엔 적을 가리지 않게 나와 쓰러진 동료만 (이름은 아래 상태 칸에 같은 순서로) */}
            {(!c || s === me || c.heroes[s].down) && (
              <span className="max-w-full truncate rounded-full border bg-black/70 px-1.5 text-[10px] font-bold leading-4 text-white" style={{ borderColor: colors[s] }}>
                {s === me ? "나" : (names[s] ?? `${s + 1}번`)}
                {c?.heroes[s].down && " 😵"}
              </span>
            )}
          </div>
        ) : null,
      )}

      {shown.phase === "map" &&
        (shown.doors[shown.step] ?? []).map((k, i) => (
          <div key={`${setKey}-${i}`} ref={hub.bind(`d${i}`)} className={`${TAG} pointer-events-none ${labelBox} ${v.votes[me] === i && live ? "!ring-2 !ring-amber-300" : ""}`}>
            <b className="block whitespace-nowrap text-xs">
              {ROOMS[k].emoji} {ROOMS[k].name}
            </b>
            {live && picks.includes(i) && v.votes[me] === null && <span className="block text-[10px] font-bold leading-3 text-amber-300">👍 추천</span>}
            {live && shown.votes.some((x) => x === i) && (
              <span className="mt-0.5 flex justify-center gap-0.5">
                {shown.votes.map((x, seat) =>
                  x === i ? (
                    <span key={seat} className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-black text-black" style={{ background: colors[seat] }}>
                      {seat + 1}
                    </span>
                  ) : null,
                )}
              </span>
            )}
          </div>
        ))}

      {shown.phase === "relic" &&
        shown.relicOffer.map((r, i) => (
          <div key={r} ref={hub.bind(`r${i}`)} className={`${TAG} pointer-events-none ${labelBox} max-w-[112px] ${v.votes[me] === i ? "!ring-2 !ring-amber-300" : ""}`}>
            <b className="block text-[11px] leading-tight">{RELICS[r].name}</b>
          </div>
        ))}

      {shown.phase === "pick" &&
        CLASS_IDS.map((id, i) => {
          const owner = shown.heroes.findIndex((h) => h.cls === id);
          return (
            <div key={id} ref={hub.bind(`p${i}`)} className={`${TAG} pointer-events-none ${labelBox} max-w-[92px]`} style={{ boxShadow: `0 0 0 1.5px ${CLASSES[id].color}` }}>
              <b className="block text-xs">
                {CLASSES[id].emoji} {CLASSES[id].name}
              </b>
              <span className="block truncate text-[10px] text-white/75">{owner >= 0 ? `✔ ${names[owner]}` : `❤️ ${CLASSES[id].hp}`}</span>
              {owner < 0 && picks.includes(id) && <span className="block text-[10px] font-bold leading-3 text-amber-300">👍 추천</span>}
            </div>
          );
        })}

      {live && detail && c && !selected && <Details v={v} refKey={detail} names={names} intentOf={intentOf} onClose={() => setDetail(null)} />}
      {live && c && !detail && !selected && c.round === 1 && (
        <span className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/60 px-2.5 py-0.5 text-[10px] text-white/75">적이나 동료를 누르면 자세히 볼 수 있어요</span>
      )}
    </div>
  );
}
