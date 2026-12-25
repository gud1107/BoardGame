"use client";

import {
  ADMIN_DATE_BASIS_LABEL,
  ADMIN_DATE_FILTER_OFF,
  type AdminDateBasis,
  type AdminDateFilter,
  gameDateFor,
  kstDayFromNow,
} from "@/constants/adminDateFilter";

const KST = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "2-digit",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function fmt(iso: string): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  // Patch-note-only dates carry no time of day.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.slice(2).replace(/-/g, ".");
  const p = Object.fromEntries(KST.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}.${p.month}.${p.day} ${p.hour}:${p.minute}`;
}

const chip = (active: boolean) =>
  `shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition ${
    active
      ? "border-violet-400 bg-violet-500/20 text-violet-200 light:text-violet-700"
      : "border-violet-400/25 text-violet-300/70 hover:border-violet-400/60 light:border-violet-200 light:text-violet-600"
  }`;

const dateInput =
  "rounded-md border border-violet-400/30 bg-white/5 px-1.5 py-0.5 text-xs text-violet-100 [color-scheme:dark] focus:border-violet-400 focus:outline-none light:border-violet-200 light:bg-white light:text-violet-800 light:[color-scheme:light]";

/**
 * Admin-only 🗓 날짜 필터 row in the lobby (2026-12-25): pick 최초 생성일 or
 * 마지막 수정일, then a KST day range (or a preset), and the grid shows only
 * games in that range, newest/oldest first, each card stamped with both dates
 * (`AdminDateLine`). Tapping the active basis again turns the filter off.
 */
export default function AdminDateFilterBar({
  value,
  onChange,
  now,
  resultCount,
  className = "",
}: {
  value: AdminDateFilter;
  onChange: (next: AdminDateFilter) => void;
  /** Client clock (0 before hydration) for the 오늘/7일/30일 presets. */
  now: number;
  resultCount: number;
  className?: string;
}) {
  const set = (patch: Partial<AdminDateFilter>) => onChange({ ...value, ...patch });
  const pickBasis = (basis: AdminDateBasis) =>
    onChange(value.basis === basis ? ADMIN_DATE_FILTER_OFF : { ...value, basis });
  const today = now > 0 ? kstDayFromNow(now) : "";
  const presets: { label: string; from: string; to: string }[] = today
    ? [
        { label: "오늘", from: today, to: today },
        { label: "어제", from: kstDayFromNow(now, -1), to: kstDayFromNow(now, -1) },
        { label: "7일", from: kstDayFromNow(now, -6), to: today },
        { label: "30일", from: kstDayFromNow(now, -29), to: today },
        { label: "전체", from: "", to: "" },
      ]
    : [];

  return (
    <div
      role="group"
      aria-label="관리자 날짜 필터"
      className={`flex flex-wrap items-center gap-1.5 rounded-xl border border-violet-400/20 bg-violet-500/[0.06] px-2 py-1.5 light:border-violet-200 light:bg-violet-50 ${className}`}
    >
      <span className="text-[11px] font-bold text-violet-300 light:text-violet-700" title="관리자에게만 보입니다">
        🗓 날짜
      </span>
      {(Object.keys(ADMIN_DATE_BASIS_LABEL) as AdminDateBasis[]).map((basis) => (
        <button
          key={basis}
          type="button"
          aria-pressed={value.basis === basis}
          onClick={() => pickBasis(basis)}
          title={value.basis === basis ? "다시 누르면 날짜 필터 해제" : `${ADMIN_DATE_BASIS_LABEL[basis]} 기준으로 보기`}
          className={chip(value.basis === basis)}
        >
          {ADMIN_DATE_BASIS_LABEL[basis]}
        </button>
      ))}
      {value.basis && (
        <>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-violet-400/20" />
          <input
            type="date"
            aria-label="시작 날짜"
            value={value.from}
            max={today || undefined}
            onChange={(e) => set({ from: e.target.value })}
            className={dateInput}
          />
          <span className="text-xs text-violet-300/70">~</span>
          <input
            type="date"
            aria-label="끝 날짜"
            value={value.to}
            max={today || undefined}
            onChange={(e) => set({ to: e.target.value })}
            className={dateInput}
          />
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              aria-pressed={value.from === p.from && value.to === p.to}
              onClick={() => set({ from: p.from, to: p.to })}
              className={chip(value.from === p.from && value.to === p.to)}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => set({ order: value.order === "desc" ? "asc" : "desc" })}
            className={chip(false)}
            title="정렬 방향 바꾸기"
          >
            {value.order === "desc" ? "↓ 최신순" : "↑ 오래된순"}
          </button>
          <span className="text-[11px] font-semibold text-violet-300/80 light:text-violet-600">{resultCount}개</span>
          <button
            type="button"
            onClick={() => onChange(ADMIN_DATE_FILTER_OFF)}
            aria-label="날짜 필터 해제"
            className="ml-auto rounded-full px-1.5 text-xs text-violet-300/70 hover:text-violet-100 light:text-violet-500"
          >
            ✕
          </button>
        </>
      )}
    </div>
  );
}

/** Admin card footer while the date filter is on: both dates, the active basis bold. */
export function AdminDateLine({ gameId, basis }: { gameId: string; basis: AdminDateBasis }) {
  const cell = (b: AdminDateBasis, label: string) => (
    <span className={basis === b ? "font-bold text-violet-200 light:text-violet-700" : ""}>
      {label} {fmt(gameDateFor(gameId, b))}
    </span>
  );
  return (
    <p className="flex flex-wrap gap-x-1.5 font-mono text-[9px] leading-tight text-violet-300/70 light:text-violet-600/80">
      {cell("added", "생성")}
      {cell("updated", "수정")}
    </p>
  );
}
