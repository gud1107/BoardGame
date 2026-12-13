import { getPatchNoteGameMeta, type PatchNoteChange, type PatchNoteChangeType } from "@/constants/patchNotes";
import { groupPatchNotesByDay, type PatchNoteDay, type PatchNoteDayGroup } from "@/constants/patchNoteDays";

const TYPE_META: Record<PatchNoteChangeType, { label: string; className: string }> = {
  FEAT: { label: "NEW", className: "bg-emerald-500/20 text-emerald-300 light:bg-emerald-100 light:text-emerald-800" },
  IMPROVE: { label: "IMPROVE", className: "bg-sky-500/20 text-sky-300 light:bg-sky-100 light:text-sky-800" },
  FIX: { label: "FIX", className: "bg-rose-500/20 text-rose-300 light:bg-rose-100 light:text-rose-800" },
};

function ChangeLine({ change }: { change: PatchNoteChange }) {
  const typeMeta = TYPE_META[change.type];
  return (
    <li className="flex items-start gap-1.5">
      <span className={`shrink-0 rounded-full px-1.5 py-0.5 font-semibold ${typeMeta.className}`}>
        {typeMeta.label}
      </span>
      <span className="flex-1">{change.desc}</span>
    </li>
  );
}

function ChangeLines({ changes, className = "" }: { changes: PatchNoteChange[]; className?: string }) {
  return (
    <ul className={`flex flex-col gap-1 ${className}`}>
      {changes.map((change, i) => (
        <ChangeLine key={i} change={change} />
      ))}
    </ul>
  );
}

/** A folded group: summary line + "N개 보기", all lines behind a native `<details>`. */
function CollapsedGroup({ group }: { group: PatchNoteDayGroup }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-1.5 gap-y-0.5 rounded-lg px-1 py-0.5 hover:bg-white/5 light:hover:bg-slate-200/60 [&::-webkit-details-marker]:hidden">
        <span className="text-white/85 light:text-slate-700">{group.summary}</span>
        <span className="shrink-0 rounded-full bg-white/10 px-1.5 py-0.5 text-white/55 group-hover:text-white/80 light:bg-slate-200 light:text-slate-500 light:group-hover:text-slate-700">
          <span className="group-open:hidden">▾ 변경 {group.changes.length}개 보기</span>
          <span className="hidden group-open:inline">▴ 접기</span>
        </span>
      </summary>
      <ChangeLines changes={group.changes} className="mt-1.5" />
    </details>
  );
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-12-13" → "12월 13일 (일)" — the date is the card's headline. */
function formatDay(releaseDate: string) {
  const [, m, d] = releaseDate.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(`${releaseDate}T00:00:00Z`).getUTCDay()];
  return `${m}월 ${d}일 (${weekday})`;
}

function GameGroupRow({ group }: { group: PatchNoteDayGroup }) {
  const gameMeta = getPatchNoteGameMeta(group.game);
  return (
    <li className="flex flex-wrap items-start gap-1.5 text-xs leading-relaxed text-white/70 sm:text-[13px] light:text-slate-600">
      <span className="shrink-0 rounded-full bg-white/10 px-1.5 py-0.5 text-white/70 light:bg-slate-200 light:text-slate-600">
        {gameMeta.emoji} {gameMeta.label}
      </span>
      <div className="flex-1 basis-60">
        {group.collapsed ? <CollapsedGroup group={group} /> : <ChangeLines changes={group.changes} />}
      </div>
    </li>
  );
}

function GroupRows({ groups, className = "" }: { groups: PatchNoteDayGroup[]; className?: string }) {
  return (
    <ul className={`flex flex-col gap-1.5 ${className}`}>
      {groups.map((group) => (
        <GameGroupRow key={group.game} group={group} />
      ))}
    </ul>
  );
}

function DayCard({ day }: { day: PatchNoteDay }) {
  const newest = day.entries[0];
  const oldest = day.entries[day.entries.length - 1];
  const changeCount = day.groups.reduce((n, g) => n + g.changes.length, 0);
  const hidden = day.groups.slice(day.previewGroups);
  const hiddenChanges = hidden.reduce((n, g) => n + g.changes.length, 0);
  return (
    <li className="group/day rounded-2xl border border-white/10 bg-white/5 p-4 light:border-slate-200 light:bg-slate-50">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className="text-base font-bold text-white light:text-slate-900">{formatDay(day.releaseDate)}</h2>
        <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-200 light:bg-rose-100 light:text-rose-800">
          {day.entries.length > 1 ? `${oldest.version} ~ ${newest.version}` : newest.version}
        </span>
        <span className="text-xs text-white/45 light:text-slate-400">변경 {changeCount}개</span>
      </div>
      {/* Busy days join 10+ titles — clamp until the day is expanded. */}
      <p
        className="mb-2.5 line-clamp-2 text-sm font-semibold text-white/80 group-has-[.day-more[open]]/day:line-clamp-none light:text-slate-700"
        title={day.entries.map((e) => e.title).join(" · ")}
      >
        {day.entries.map((e) => e.title).join(" · ")}
      </p>
      <GroupRows groups={day.groups.slice(0, day.previewGroups)} />
      {day.folded && (
        <details className="day-more group/more mt-1.5">
          <summary className="flex cursor-pointer list-none items-center justify-center gap-1 rounded-lg border border-dashed border-white/15 py-1.5 text-xs text-white/60 hover:bg-white/5 hover:text-white/85 light:border-slate-300 light:text-slate-500 light:hover:bg-slate-200/60 light:hover:text-slate-700 [&::-webkit-details-marker]:hidden">
            <span className="group-open/more:hidden">
              ▾ 게임 {hidden.length}개 · 변경 {hiddenChanges}개 더 보기
            </span>
            <span className="hidden group-open/more:inline">▴ 접기</span>
          </summary>
          <GroupRows groups={hidden} className="mt-1.5" />
        </details>
      )}
    </li>
  );
}

/**
 * Full release timeline — one card per **release date** (2026-10-21; was one
 * per version), newest on top. A day's versions share a card and each game's
 * lines that day share one badge; a game with many lines that day starts
 * folded behind its one-line summary (`patchNoteDays.ts`). Shared by both
 * `/patch-notes` (the full page, for direct links) and the header
 * `PatchNoteButton`'s `Overlay` popup (2026-09-09 — a modal so opening it
 * in-game doesn't navigate away and unmount the current game room; see
 * `PatchNoteButton.tsx`'s doc comment). A long day (2026-12-13) shows only
 * its first few game rows behind a "더 보기" toggle so the list reads as a
 * by-date log. Native `<details>` keeps this a server component.
 */
export default function PatchNoteList() {
  return (
    <ol className="flex flex-col gap-3">
      {groupPatchNotesByDay().map((day) => (
        <DayCard key={day.releaseDate} day={day} />
      ))}
    </ol>
  );
}
