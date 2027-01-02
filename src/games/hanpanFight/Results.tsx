"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import { Face } from "./art";
import { STAGES, fighterAt } from "./data";
import { getHanpanSound } from "./hanpanSound";
import { foeLevel, type Climb } from "./ladder";
import { usePadMenu } from "./padMenu";
import { awards, isDuel, nextUp, type Series } from "./series";
import type { Sim } from "./sim";
import type { Tally } from "./stats";
import { calmScreen } from "./viewPref";

/**
 * 한판 붙자! 시합이 끝난 뒤의 화면 (룰북 §3). 무대 위에 덮는다: 넓은 무대는 오른쪽, 세로로 긴 무대는 아래에
 * 놓아서 이긴 선수의 포즈가 보인다. 언제나 어두운 바탕이라 라이트 모드에서도 색이 같다.
 */

export interface Act {
  label: string;
  onClick: () => void;
  main?: boolean;
}

/** 덮는 판. 단추는 잠깐 뒤부터 눌린다(시합 끝의 난타로 넘어가지 않게; 그동안은 흐리다). 그때 main이 초점을 받아 Enter·A로 누를 수 있다 */
export function Card({ children, acts, label }: { children: ReactNode; acts: readonly Act[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const [armed, setArmed] = useState(false);
  const run = (a: Act | undefined) => {
    if (!a || !armed) return;
    getHanpanSound().play("ui");
    a.onClick();
  };
  usePadMenu({ ok: () => run(acts.find((a) => a.main) ?? acts[0]) });
  useLayoutEffect(() => {
    if (!calmScreen()) box.current?.animate?.([{ transform: "translateY(26px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, easing: "ease-out" });
    const t = window.setTimeout(() => {
      setArmed(true);
      main.current?.focus({ preventScroll: true });
    }, 650);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className="absolute inset-0 touch-auto overflow-y-auto font-sans text-white [container-type:size]">
      <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%] bg-gradient-to-t from-[#07080f] via-[#07080f]/90 to-transparent [@container_(min-aspect-ratio:5/4)]:hidden" />
      <div className="relative flex min-h-full items-end justify-center p-2.5 pt-[34%] [@container_(min-aspect-ratio:5/4)]:items-center [@container_(min-aspect-ratio:5/4)]:justify-end [@container_(min-aspect-ratio:5/4)]:pt-2.5 [@container_(min-aspect-ratio:5/4)]:pr-[max(3cqw,env(safe-area-inset-right))]">
        <div
          ref={box}
          role="dialog"
          aria-label={label}
          className="flex w-full max-w-[460px] flex-col gap-2.5 rounded-2xl border border-white/20 bg-[#120e1e]/92 p-3.5 shadow-2xl sm:p-4 [@container_(min-aspect-ratio:5/4)]:w-[min(56cqw,460px)]"
        >
          {children}
          {acts.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-0.5">
              {acts.map((a) => (
                <button
                  key={a.label}
                  ref={a.main ? main : undefined}
                  type="button"
                  aria-disabled={!armed}
                  onClick={() => run(a)}
                  className={`min-h-11 flex-1 rounded-xl px-3 text-sm font-bold whitespace-nowrap transition-opacity duration-150 ${armed ? "" : "opacity-45"} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 ${a.main ? "basis-full bg-amber-400 text-slate-900 hover:bg-amber-300" : "border border-white/25 text-white/90 hover:border-white/50"}`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Title({ children, tone = "win", sub }: { children: ReactNode; tone?: "win" | "lose"; sub?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3">
      <h3 className={`text-3xl leading-tight font-black tracking-tight drop-shadow-[0_3px_0_rgba(0,0,0,0.6)] sm:text-4xl ${tone === "win" ? "text-amber-300" : "text-slate-300"}`}>{children}</h3>
      {sub && <span className="text-sm font-semibold text-white/80">{sub}</span>}
    </div>
  );
}

const ROWS: { label: string; of: (b: Sim["f"][number]) => number }[] = [
  { label: "준 피해", of: (b) => b.sD },
  { label: "맞힌 횟수", of: (b) => b.sX },
  { label: "최대 연속", of: (b) => b.sC },
  { label: "메치기", of: (b) => b.sT },
  { label: "정확히 막기", of: (b) => b.sJ },
  { label: "카운터", of: (b) => b.sN },
  { label: "초필살", of: (b) => b.sS },
];

/** 두 선수의 기록을 나란히 */
export function Compare({ end, names }: { end: Sim; names: readonly [string, string] }) {
  const [a, b] = end.f;
  const rows = ROWS.filter((r, i) => i < 3 || r.of(a) + r.of(b) > 0);
  return (
    <table className="w-full text-sm">
      <thead>
        <tr>
          <th scope="col" className="w-[36%] max-w-0 truncate pb-1 text-left font-bold" style={{ color: fighterAt(a.ch).accent }}>
            {names[0]}
          </th>
          <td />
          <th scope="col" className="w-[36%] max-w-0 truncate pb-1 text-right font-bold" style={{ color: fighterAt(b.ch).accent }}>
            {names[1]}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const x = r.of(a), y = r.of(b);
          return (
            <tr key={r.label} className="border-t border-white/10">
              <td className={`py-0.5 text-left tabular-nums ${x > y ? "font-black text-amber-200" : "text-white/75"}`}>{x.toLocaleString()}</td>
              <th scope="row" className="py-0.5 text-center text-xs font-normal text-white/65">
                {r.label}
              </th>
              <td className={`py-0.5 text-right tabular-nums ${y > x ? "font-black text-amber-200" : "text-white/75"}`}>{y.toLocaleString()}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** 봇과 1:1 · 한 키보드로 둘이 */
export function BoutCard({ end, winner, names, me, acts }: { end: Sim; winner: 0 | 1; names: readonly [string, string]; /** 내 쪽 (둘이 하면 −1) */ me: 0 | 1 | -1; acts: readonly Act[] }) {
  const won = me < 0 || winner === me;
  return (
    <Card label="시합 결과" acts={acts}>
      <Title tone={won ? "win" : "lose"} sub={`${end.w0} : ${end.w1}`}>
        {me < 0 ? `${names[winner]} 승리!` : won ? "이겼다!" : "졌다…"}
      </Title>
      <Compare end={end} names={names} />
    </Card>
  );
}

/* ── 연승 도전 ─────────────────────────────────────────────────────── */

export function ClimbCard({ climb, acts }: { climb: Climb; acts: readonly Act[] }) {
  const f = fighterAt(climb.foe), place = STAGES[climb.stage];
  const before = (climb.hp - climb.healed) / 10, after = climb.hp / 10;
  return (
    <Card label={`${climb.wins}연승`} acts={acts}>
      <Title sub="다음 상대가 올라옵니다">🔥 {climb.wins}연승!</Title>
      <div>
        <p className="mb-1 flex justify-between text-xs font-semibold text-white/80">
          <span>내 체력 {Math.round(after)}%</span>
          {climb.healed > 0 && <span className="text-emerald-300">+{Math.round(climb.healed / 10)}% 회복</span>}
        </p>
        <div className="relative h-3 overflow-hidden rounded-full border border-white/40 bg-black/60" aria-hidden>
          <i className="absolute inset-y-0 left-0 bg-emerald-300/60" style={{ width: `${after}%` }} />
          <i className="absolute inset-y-0 left-0 bg-emerald-500" style={{ width: `${before}%` }} />
        </div>
      </div>
      <div className="flex items-center gap-3 rounded-xl border p-2" style={{ borderColor: `${f.color}99`, background: `linear-gradient(100deg, ${f.color}66, transparent 80%)` }}>
        <Face ch={climb.foe} flip className="size-14 shrink-0 rounded-lg bg-slate-900" />
        <p className="min-w-0 text-sm leading-snug">
          <b className="text-lg font-black">{f.name}</b> <span className="rounded-full bg-amber-400 px-2 text-xs font-bold text-slate-900">Lv.{foeLevel(climb.wins)}</span>
          <span className="block text-xs text-white/80">
            {f.emoji} {f.style} · {place.emoji} {place.ko}
          </span>
        </p>
      </div>
    </Card>
  );
}

export function ClimbEnd({ wins, best, tally, lost, acts }: { wins: number; /** 이번 도전 전까지의 최고 */ best: number; tally: Tally; lost: string | null; acts: readonly Act[] }) {
  const fresh = wins > best;
  const cells: [string, string][] = [
    ["준 피해", tally.dmg.toLocaleString()],
    ["최대 연속", `${tally.maxCombo}대`],
    ["메치기", `${tally.throws}번`],
    ["정확히 막기", `${tally.justs}번`],
    ["카운터", `${tally.counters}번`],
    ["완승", `${tally.perfects}번`],
  ];
  useEffect(() => {
    if (fresh) getHanpanSound().play("record");
  }, [fresh]);
  return (
    <Card label="연승 도전 결과" acts={acts}>
      <p className="text-xs font-semibold text-white/75">{lost ? `${lost}에게 졌어요` : "여기까지!"}</p>
      <Title sub={fresh ? "🎉 새 기록!" : `최고 ${best}연승`}>🏆 {wins}연승</Title>
      <dl className="grid grid-cols-3 gap-1.5 text-center">
        {cells.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-white/[0.07] px-1 py-1.5">
            <dd className="text-base leading-tight font-black tabular-nums">{v}</dd>
            <dt className="text-[11px] text-white/70">{k}</dt>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/* ── 온라인 방 ─────────────────────────────────────────────────────── */

/** 연승전: 한 판이 끝나고 다음 도전자를 기다리는 동안 */
export function NextCard({ s, names, seat, left, children }: { s: Series; names: Readonly<Record<number, string>>; seat: number; /** 남은 초 */ left: number; children?: ReactNode }) {
  const last = s.log.at(-1);
  const up = nextUp(s);
  if (!last) return null;
  const run = s.seats[last.w].run;
  return (
    <Card label="시합 결과" acts={[]}>
      <Title sub={`상대 ${names[last.l]}${last.perfect ? " · ✨ 완승" : ""}`}>
        {names[last.w]} {run > 1 ? `🔥 ${run}연승!` : "승리!"}
      </Title>
      {up >= 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-white/20 bg-white/[0.06] p-2">
          <Face ch={s.seats[up].ch} flip className="size-14 shrink-0 rounded-lg bg-slate-900" />
          <p className="min-w-0 flex-1 text-sm">
            <span className="block text-xs text-white/75">다음 도전자{up === seat ? " — 내 차례예요!" : ""}</span>
            <b className="block truncate text-lg font-black"><SeatName>{names[up] ?? ""}</SeatName></b>
          </p>
          <span className="shrink-0 text-2xl font-black text-amber-300 tabular-nums">{left}</span>
        </div>
      ) : (
        <p className="text-sm text-white/80">도전자가 모두 올라왔어요. 순위를 정합니다…</p>
      )}
      {children}
    </Card>
  );
}

const MEDAL = ["🥇", "🥈", "🥉"];

/** 마지막 순위와 상 */
export function FinalCard({ s, names, seat, acts, note }: { s: Series; names: Readonly<Record<number, string>>; seat: number; acts: readonly Act[]; note?: string }) {
  const ranks = s.ranks ?? s.seats.map(() => 1);
  const order = s.seats.map((_, i) => i).sort((a, b) => ranks[a] - ranks[b] || a - b);
  const duel = isDuel(s);
  const mine = ranks[seat];
  const list = duel ? [] : awards(s);
  const rows = s.match?.rules.need ?? 1;
  return (
    <Card label="최종 결과" acts={acts}>
      <Title tone={mine === undefined || mine === 1 ? "win" : "lose"} sub={duel ? (rows > 1 ? `${rows}번 먼저 이기기` : "단판 승부") : `${s.log.length}판`}>
        {mine === undefined ? `${names[order[0]]} 우승!` : mine === 1 ? (duel ? "이겼다!" : "🏆 우승!") : duel ? "졌다…" : `${mine}등`}
      </Title>
      <ol className="flex flex-col gap-1">
        {order.map((q) => {
          const r = s.seats[q];
          return (
            <li key={q} className={`flex items-center gap-2.5 rounded-xl border px-2 py-1 ${q === seat ? "border-amber-300/70 bg-amber-400/15" : "border-white/10 bg-white/[0.05]"}`}>
              <span className="w-7 shrink-0 text-center text-lg font-black">{MEDAL[ranks[q] - 1] ?? ranks[q]}</span>
              <Face ch={r.ch} className="size-9 shrink-0 rounded-md bg-slate-900" />
              <b className="min-w-0 flex-1 truncate text-sm"><SeatName>{names[q] ?? ""}</SeatName></b>
              <span className="shrink-0 text-right text-xs leading-tight text-white/80 tabular-nums">
                <b className="block text-sm text-white">
                  {r.w}승 {r.l}패
                </b>
                피해 {r.dmg.toLocaleString()}
              </span>
            </li>
          );
        })}
      </ol>
      {list.length > 0 && (
        <ul className="grid grid-cols-2 gap-1.5 text-xs">
          {list.map((a) => (
            <li key={a.title} className="rounded-lg bg-white/[0.07] px-2 py-1.5 leading-snug">
              <b>
                {a.icon} {a.title}
              </b>
              <span className="block truncate text-white/75">
                {a.seats.map((q) => names[q]).join(", ")} · {a.value}
              </span>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="text-xs break-keep text-white/70">{note}</p>}
    </Card>
  );
}
