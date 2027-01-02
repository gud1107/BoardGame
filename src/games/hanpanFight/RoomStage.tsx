"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import MyTurnOverlay from "@/components/common/MyTurnOverlay";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import FighterPicker, { Faces, rememberFighter } from "./FighterPicker";
import HanpanFightBoard from "./HanpanFightBoard";
import { FinalCard, NextCard, type Act } from "./Results";
import Versus from "./Versus";
import { Face } from "./art";
import { FIGHTERS, fighterAt } from "./data";
import { getHanpanSound } from "./hanpanSound";
import { STAND_IN, canPick, isDuel, nextUp, sideOf, type Series } from "./series";
import type { Netplay } from "./rollback";
import { calmScreen } from "./viewPref";

/**
 * 한판 붙자! 온라인 방의 화면 (룰북 §3·§11): 선수 고르기 → 대진 → 시합(싸우거나 응원하거나) → 결과 → 최종 순위.
 * 진행표(Series)를 그리기만 한다. 누가 진행하고 무엇을 보내는지는 room.ts와 HanpanFightGame이 안다.
 */

export interface Cheer {
  id: number;
  seat: number;
  side: 0 | 1;
}

export interface RoomStageProps {
  s: Series;
  runner: Netplay | null;
  /** 내 자리 (자리표 밖이면 구경만) */
  seat: number;
  names: Readonly<Record<number, string>>;
  host: boolean;
  /** 이 단계의 남은 초 */
  left: number;
  notice: string | null;
  cheers: readonly Cheer[];
  onPick: (ch: number, ready: boolean) => void;
  onCheer: (side: 0 | 1) => void;
  onReady: () => void;
  onFrame: () => void;
  onRestart: () => void;
  onLeave: () => void;
}

/** 소리 없이도 응원이 보이게: 응원한 쪽에서 떠오르는 손과 이름 */
function CheerRain({ cheers, names }: { cheers: readonly Cheer[]; names: Readonly<Record<number, string>> }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {cheers.map((c) => (
        <span
          key={c.id}
          ref={(n) => {
            if (!n || n.dataset.on || !n.animate) return;
            n.dataset.on = "1";
            n.animate(calmScreen() ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: "translateY(0) scale(0.6)", opacity: 0 }, { transform: "translateY(-30px) scale(1.1)", opacity: 1, offset: 0.2 }, { transform: "translateY(-120px) scale(1)", opacity: 0 }], { duration: 1500, easing: "ease-out", fill: "forwards" });
          }}
          className="absolute bottom-[24%] rounded-full bg-black/60 px-2.5 py-1 text-sm font-bold whitespace-nowrap text-white"
          style={{ [c.side ? "right" : "left"]: `${5 + ((c.id * 37) % 24)}%` }}
        >
          📣 {names[c.seat]}
        </span>
      ))}
    </div>
  );
}

/** 응원 단추 둘. 대진 화면과 시합 초반의 첫 응원은 승부 예측이 된다 */
function CheerRow({ s, seat, names, onCheer }: { s: Series; seat: number; names: Readonly<Record<number, string>>; onCheer: (side: 0 | 1) => void }) {
  const m = s.match!;
  const bet = m.bets[seat] ?? -1;
  return (
    <div className="pointer-events-auto flex w-full max-w-md touch-auto gap-2 px-2">
      {([0, 1] as const).map((k) => {
        const f = fighterAt(m.rules.chars[k]);
        return (
          <button
            key={k}
            type="button"
            onClick={() => onCheer(k)}
            className="min-h-11 min-w-0 flex-1 rounded-xl border-2 bg-black/70 px-2 text-sm font-bold text-white transition hover:bg-black/85 active:scale-95"
            style={{ borderColor: f.color }}
          >
            <span className="block truncate">
              📣 {names[m.seats[k]]}
              {bet === k && <span className="ml-1 text-amber-300">✓</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** 링 밖에서 다음에 쓸 선수를 바꾼다 */
function NextFighter({ ch, onPick }: { ch: number; onPick: (ch: number) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-semibold text-white/75">다음에 쓸 선수</p>
      <Faces
        small
        label="다음에 쓸 선수"
        value={ch}
        onPick={(v) => {
          getHanpanSound().play("move");
          onPick(v);
        }}
      />
    </div>
  );
}

/** 이 자리는 지금 누가 움직이나 */
const tagOf = (s: Series, seat: number) => {
  const r = s.seats[seat];
  return r.bot ? `Lv.${r.bot}` : r.away ? `🤖 AI Lv.${STAND_IN}` : r.run > 0 ? `${r.run}연승` : "";
};

/* ── 선수 고르기 ───────────────────────────────────────────────────── */

function PickScreen({ s, seat, names, left, notice, onPick, onLeave }: Pick<RoomStageProps, "s" | "seat" | "names" | "left" | "notice" | "onPick" | "onLeave">) {
  const me = s.seats[seat];
  const watching = !me;
  const marks = FIGHTERS.map((_, ch) => {
    const who = s.seats.flatMap((r, i) => (r.ch === ch && i !== seat ? [names[i]] : []));
    return who.length ? (who.length > 1 ? `${who[0]} 외 ${who.length - 1}` : who[0]) : null;
  });
  const ready = !!me?.ready;
  const go = () => {
    if (!me) return;
    getHanpanSound().play(ready ? "ui" : "pick");
    if (!ready) rememberFighter(me.ch);
    onPick(me.ch, !ready);
  };
  const list = (
    <ul className="flex flex-wrap gap-1.5" aria-label="참가자">
      {s.seats.map((r, i) => (
        <li key={i} className={`flex items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-0.5 text-xs ${i === seat ? "border-amber-400/70 bg-amber-400/15" : "border-white/15 bg-white/[0.04] light:border-slate-300 light:bg-white"}`}>
          <Face ch={r.ch} className="size-7 rounded-full bg-slate-900" />
          <b className="max-w-[9rem] truncate text-white/90 light:text-slate-800"><SeatName>{names[i] ?? ""}</SeatName></b>
          <span className={r.ready || r.away ? "font-bold text-emerald-300 light:text-emerald-700" : "text-white/55 light:text-slate-500"}>{r.away ? "🤖 AI 대신" : r.ready ? "✓ 준비" : "고르는 중"}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-center gap-3">
        <span className={`grid size-12 shrink-0 place-items-center rounded-xl bg-amber-400 text-xl font-black text-slate-900 tabular-nums ${left <= 5 ? "animate-pulse" : ""}`} aria-label={`남은 시간 ${left}초`}>
          {left}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold text-white light:text-slate-900">{watching ? "선수를 고르고 있어요" : "선수를 고르세요"}</h2>
          <p className="text-xs break-keep text-white/60 light:text-slate-500">{isDuel(s) ? (s.opt.need > 1 ? `${s.opt.need}번 먼저 이기면 승리` : "단판 승부") : "연승전 — 이긴 사람이 링에 남아요. 링 밖에서는 선수를 바꿀 수 있어요"}</p>
        </div>
        <button type="button" onClick={onLeave} className="min-h-10 shrink-0 rounded-xl border border-white/15 px-3 text-sm text-white/70 light:border-slate-300 light:text-slate-600">
          나가기
        </button>
      </header>
      {notice && (
        <p role="status" className="rounded-xl bg-amber-400/90 px-3 py-2 text-center text-xs font-bold text-slate-900">
          {notice}
        </p>
      )}
      {list}
      {me && (
        <FighterPicker value={me.ch} onPick={(ch) => onPick(ch, false)} marks={marks} locked={ready} onGo={go}>
          <button
            type="button"
            onClick={go}
            className={`min-h-12 w-full rounded-xl text-base font-black shadow-lg transition ${ready ? "border-2 border-emerald-400/60 bg-emerald-500/15 text-emerald-200 light:text-emerald-800" : "bg-gradient-to-r from-amber-400 to-rose-500 text-slate-950 hover:brightness-110"}`}
          >
            {ready ? "✓ 준비 완료 — 눌러서 다시 고르기" : `${fighterAt(me.ch).name}(으)로 준비!`}
          </button>
        </FighterPicker>
      )}
    </section>
  );
}

/* ── 링 ────────────────────────────────────────────────────────────── */

export default function RoomStage(props: RoomStageProps) {
  const { s, runner, seat, names, host, left, notice, cheers, onPick, onCheer, onReady, onFrame, onRestart, onLeave } = props;
  const side = sideOf(s, seat);
  const m = s.match;
  const duel = isDuel(s);
  const [heat, setHeat] = useState(1);
  const [slow, setSlow] = useState(false);
  const [changing, setChanging] = useState(false);
  const fighting = s.phase === "fight";
  useSuiteBgm(getHanpanSound, true, fighting ? heat : 0);

  // 새 시합을 이어받는 짧은 사이에는 앞 화면을 그대로 둔다
  const [shown, setShown] = useState(runner);
  if (runner && runner !== shown) setShown(runner);

  const no = m?.no ?? 0;
  useEffect(() => {
    if (s.phase !== "load") return;
    const t = window.setTimeout(() => setSlow(true), 3600);
    return () => {
      window.clearTimeout(t);
      setSlow(false);
    };
  }, [s.phase, no]);

  // 마지막 소리
  const over = s.phase === "over";
  const won = over && s.ranks?.[seat] === 1;
  const played = useRef(false);
  useEffect(() => {
    if (over && !played.current) getHanpanSound().play(won || !s.seats[seat] ? "victory" : "defeat");
    played.current = over;
  }, [over, won, s.seats, seat]);

  // 시합 화면은 이름이 정말 바뀔 때만 다시 그린다
  const [l, r] = m?.seats ?? [0, 1];
  const nl = names[l] ?? "", nr = names[r] ?? "";
  const pair = useMemo(() => [nl, nr] as const, [nl, nr]);
  const tl = m ? tagOf(s, l) : "", tr = m ? tagOf(s, r) : "";
  const notes = useMemo(() => [tl, tr] as const, [tl, tr]);

  if (s.phase === "pick" || !m) return <PickScreen {...props} />;

  const mine = s.seats[seat];
  const mayPick = canPick(s, seat);
  const up = nextUp(s);
  const title = duel ? (m.rules.need > 1 ? `${m.rules.need}번 먼저 이기기` : "단판 승부") : `${s.log.length + 1}번째 판${s.phase === "load" && up < 0 && s.log.length > 0 ? " · 마지막" : ""}`;
  const cheerRow = side < 0 && mine ? <CheerRow s={s} seat={seat} names={names} onCheer={onCheer} /> : null;
  const acts: Act[] = [...(host ? [{ label: "한 번 더!", onClick: onRestart, main: true }] : []), { label: "나가기", onClick: onLeave }];

  const overlay =
    s.phase === "load" ? (
      <Versus key={`${no}`} chars={m.rules.chars} names={pair} notes={notes} stage={m.stage} title={title} slow={slow}>
        {cheerRow}
      </Versus>
    ) : s.phase === "result" && !duel ? (
      <NextCard s={s} names={names} seat={seat} left={left}>
        {mayPick && mine && up !== -1 && <NextFighter ch={mine.ch} onPick={(ch) => onPick(ch, true)} />}
      </NextCard>
    ) : over ? (
      <FinalCard s={s} names={names} seat={seat} acts={acts} note={host ? undefined : "방장이 「한 번 더!」를 누르면 이어서 해요."} />
    ) : null;

  // 시작한 뒤에 들어온 구경꾼: 시합 상태가 오기 전이거나, 이미 끝난 방이다
  if (!shown)
    return (
      <div className="relative grid min-h-[72svh] place-items-center overflow-hidden rounded-2xl border border-white/10 bg-[#0b1020] text-white">
        {overlay ?? (
          <div className="flex flex-col items-center gap-3 p-8 text-center">
            <span className="text-3xl">📡</span>
            <p className="text-sm text-white/75">{notice ?? "진행 중인 시합을 불러오는 중이에요…"}</p>
            <button type="button" onClick={onLeave} className="min-h-10 rounded-full border border-white/20 px-4 text-xs text-white/75">
              나가기
            </button>
          </div>
        )}
      </div>
    );

  const panel = (
    <>
      <CheerRain cheers={cheers} names={names} />
      {fighting && side < 0 && (
        <div className="absolute inset-x-0 bottom-[max(10px,env(safe-area-inset-bottom))] flex flex-col items-center gap-1.5">
          {changing && mine && mayPick && (
            <div className="pointer-events-auto w-[min(92%,26rem)] touch-auto rounded-2xl border border-white/20 bg-[#120e1e]/92 p-2.5">
              <NextFighter ch={mine.ch} onPick={(ch) => onPick(ch, true)} />
            </div>
          )}
          {cheerRow}
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs font-semibold text-white">
            {!duel && <span className="rounded-full bg-black/65 px-3 py-1">{up >= 0 ? `다음 도전자: ${names[up]}${up === seat ? " (나!)" : ""}` : "마지막 판이에요"}</span>}
            {!mine && <span className="rounded-full bg-black/65 px-3 py-1">👀 구경 중 — 다음 게임부터 함께해요</span>}
            {mayPick && mine && (
              <button type="button" onClick={() => setChanging((v) => !v)} aria-expanded={changing} className="pointer-events-auto min-h-9 touch-auto rounded-full border border-white/30 bg-black/65 px-3">
                🔄 내 선수: {fighterAt(mine.ch).name}
              </button>
            )}
          </div>
        </div>
      )}
      {fighting && side >= 0 && <Ping runner={shown} />}
    </>
  );

  return (
    <>
      <HanpanFightBoard
        runner={shown}
        stage={m.stage}
        names={pair}
        notes={notes}
        me={side}
        live={s.phase !== "load"}
        onReady={onReady}
        onFrame={onFrame}
        onHeat={setHeat}
        overlay={overlay}
        panel={panel}
        notice={notice}
        exitLabel="방 나가기"
        onExit={onLeave}
      />
      {!duel && <MyTurnOverlay isMyTurn={side >= 0 && !over} label="링 위로!" frequent />}
    </>
  );
}

/** 상대와의 지연. 느리면 왜 끊기는지 알 수 있게 숫자로 보여 준다 */
function Ping({ runner }: { runner: Netplay }) {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setMs(Math.round((runner.latency() * 1000) / 60 / 10) * 10), 1000);
    return () => window.clearInterval(id);
  }, [runner]);
  if (ms < 100) return null;
  return <span className="absolute top-[max(17%,70px)] left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200 tabular-nums">📶 지연 {ms}ms{ms >= 200 ? " — 느려요" : ""}</span>;
}
