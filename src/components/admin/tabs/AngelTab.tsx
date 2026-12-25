"use client";

import { adminRpc, fmt, rate, type ExcludeMe } from "../adminApi";
import { Empty, ErrorNote, Loading, Panel, StatCard } from "../adminUi";
import { useAdminQuery } from "../useAdminQuery";

export interface AngelRow {
  event: string;
  detail: string;
  n: number;
  devices: number;
}

type Cohort = "angel" | "declined" | "none";
const COHORTS: { key: Cohort; label: string; note: string }[] = [
  { key: "angel", label: "😇 천사 켬", note: "첫 판 시작 때 천사가 켜져 있었음" },
  { key: "declined", label: "🙅 괜찮아요", note: "물어봤는데 거절" },
  { key: "none", label: "🤷 답 안 함", note: "질문을 넘기거나 못 봄" },
];

export interface AngelSummary {
  first: Record<Cohort, { starts: number; completes: number; takeovers: number }>;
  on: Record<string, number>;
  off: number;
  declined: number;
  graduated: number;
  /** Folded lines (both corners crowded): shown with/without the wiggle, and when they were opened. */
  folds: { seen: { nudge: number; quiet: number }; open: { early: number; nudged: number; late: number; quiet: number } };
}

/** Folds the RPC's event × detail rows into the tab's numbers (first-match counts are rows: one per browser per game). */
export function summarizeAngelRows(rows: AngelRow[]): AngelSummary {
  const s: AngelSummary = {
    first: {
      angel: { starts: 0, completes: 0, takeovers: 0 },
      declined: { starts: 0, completes: 0, takeovers: 0 },
      none: { starts: 0, completes: 0, takeovers: 0 },
    },
    on: {},
    off: 0,
    declined: 0,
    graduated: 0,
    folds: { seen: { nudge: 0, quiet: 0 }, open: { early: 0, nudged: 0, late: 0, quiet: 0 } },
  };
  for (const r of rows) {
    const n = Number(r.n);
    const c = r.detail as Cohort;
    if (r.event === "first_start" && s.first[c]) s.first[c].starts += n;
    else if (r.event === "first_complete" && s.first[c]) s.first[c].completes += n;
    else if (r.event === "first_takeover" && s.first[c]) s.first[c].takeovers += n;
    else if (r.event === "angel_on") s.on[r.detail || "?"] = (s.on[r.detail || "?"] ?? 0) + n;
    else if (r.event === "angel_off") s.off += n;
    else if (r.event === "angel_decline") s.declined += n;
    else if (r.event === "angel_graduate") s.graduated += n;
    else if (r.event === "fold_seen" && Object.hasOwn(s.folds.seen, r.detail)) s.folds.seen[r.detail as keyof AngelSummary["folds"]["seen"]] += n;
    else if (r.event === "fold_open" && Object.hasOwn(s.folds.open, r.detail)) s.folds.open[r.detail as keyof AngelSummary["folds"]["open"]] += n;
  }
  return s;
}

const ON_LABEL: Record<string, string> = { ask: "처음이에요 질문", card: "👋 첫 방문 카드", toggle: "📖 룰 · ••• 메뉴" };

/**
 * 😇 천사 tab — does the first-play angel help? Compares how many first
 * matches were finished by browsers that had the angel on vs. not. Data:
 * supabase/angel_events.sql via /api/analytics/angel (FirstPlayAngel.tsx).
 * Only browsers new to a game (no 👋 card seen yet) count toward the first
 * match; automated browsers are never recorded.
 */
export default function AngelTab({ since, exclude, reloadKey }: { since: string | null; exclude: ExcludeMe | null; reloadKey: number }) {
  const { data, error } = useAdminQuery<AngelRow>(
    () => adminRpc("admin_angel_stats", { p_since: since }, exclude, "supabase/angel_events.sql"),
    JSON.stringify([since, exclude, reloadKey]),
  );

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  if (data.length === 0) return <Empty>아직 기록이 없습니다. (2026-12-25 배포 이후부터 기록)</Empty>;

  const s = summarizeAngelRows(data);
  const onTotal = Object.values(s.on).reduce((a, b) => a + b, 0);
  const askedTotal = (s.on.ask ?? 0) + s.declined;
  const fo = s.folds.open;
  const nudgeOpens = fo.early + fo.nudged + fo.late;
  const foldSeen = s.folds.seen.nudge + s.folds.seen.quiet;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {COHORTS.map((c) => {
          const f = s.first[c.key];
          return (
            <StatCard
              key={c.key}
              label={`${c.label} · 첫 판 끝까지`}
              value={rate(f.completes, f.starts)}
              sub={`${fmt(f.completes)} / ${fmt(f.starts)}판 · 🤖 끊겨서 봇이 마무리 ${fmt(f.takeovers)} — ${c.note}`}
            />
          );
        })}
      </div>

      <Panel title="천사 켜기·끄기" note="횟수 기준 · 같은 사람이 여러 게임에서 켜면 각각 셈">
        <ul className="flex flex-col gap-1.5 text-sm text-white/80 tabular-nums light:text-slate-700">
          <li>
            켬 <b>{fmt(onTotal)}</b>
            {Object.entries(s.on).map(([k, v]) => (
              <span key={k} className="ml-2 text-xs text-white/55 light:text-slate-500">
                {ON_LABEL[k] ?? k} {fmt(v)}
              </span>
            ))}
          </li>
          <li>
            질문에 &quot;처음이에요&quot; 비율 <b>{rate(s.on.ask ?? 0, askedTotal)}</b>
            <span className="ml-2 text-xs text-white/55 light:text-slate-500">
              처음이에요 {fmt(s.on.ask ?? 0)} · 괜찮아요 {fmt(s.declined)}
            </span>
          </li>
          <li>
            도중에 끔 <b>{fmt(s.off)}</b> · 🎓 졸업(3판) <b>{fmt(s.graduated)}</b>
          </li>
        </ul>
      </Panel>

      <Panel
        title="접힌 안내를 연 비율"
        note="위·아래가 다 붐벼서 말풍선이 접힌 채(! 표시) 시작한 안내 중 직접 눌러 연 몫 · 접힌 채 30초 뒤 두 번 흔들고 멈춤, 한 판에 두 번 넘기면 그 판은 안 흔듦"
      >
        {foldSeen === 0 ? (
          <p className="text-sm text-white/55 light:text-slate-500">아직 접힌 안내가 없어요. (2026-12-25 배포 이후부터 기록)</p>
        ) : (
          <ul className="flex flex-col gap-1.5 text-sm text-white/80 tabular-nums light:text-slate-700">
            <li>
              전체 <b>{rate(nudgeOpens + fo.quiet, foldSeen)}</b>
              <span className="ml-2 text-xs text-white/55 light:text-slate-500">
                {fmt(nudgeOpens + fo.quiet)} / {fmt(foldSeen)}개
              </span>
            </li>
            <li>
              👋 흔들림 켜짐 <b>{rate(nudgeOpens, s.folds.seen.nudge)}</b>
              <span className="ml-2 text-xs text-white/55 light:text-slate-500">
                흔들기 전 {fmt(fo.early)} · 흔들 때 {fmt(fo.nudged)} · 멈춘 뒤 {fmt(fo.late)} / {fmt(s.folds.seen.nudge)}개
              </span>
            </li>
            <li>
              💤 흔들림 꺼짐(두 번 넘긴 뒤) <b>{rate(fo.quiet, s.folds.seen.quiet)}</b>
              <span className="ml-2 text-xs text-white/55 light:text-slate-500">
                {fmt(fo.quiet)} / {fmt(s.folds.seen.quiet)}개
              </span>
            </li>
            <li className="text-xs text-white/55 light:text-slate-500">
              &quot;흔들 때&quot;가 많으면 흔들림이 제 몫을 하는 것 · &quot;멈춘 뒤&quot;가 많으면 두 번은 너무 적다는 신호
            </li>
          </ul>
        )}
      </Panel>
    </div>
  );
}
