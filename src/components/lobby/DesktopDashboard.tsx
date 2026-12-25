"use client";

import { useMemo } from "react";
import type { GameMeta } from "@/games/types";
import type { ActiveRoomRecord } from "@/lib/activeRooms/types";
import PublicRoomBrowser from "./PublicRoomBrowser";
import { PLAYER_FILTERS } from "@/constants/playerFilters";
import type { SortOption } from "@/constants/sortOptions";
import GameShowcaseCard from "./GameShowcaseCard";
import GamePosterCard from "./GamePosterCard";
import { LOBBY_CARD_STYLE } from "@/constants/lobbyCardStyle";
import { getGameFreshnessBadge } from "@/constants/gameUpdateCount";
import SortFilterChips from "./SortFilterChips";
import NewOnlyChip from "./NewOnlyChip";
import ViewFilterChips from "./ViewFilterChips";
import type { ViewFilter } from "@/games/viewModes";
import LobbySections from "./LobbySections";
import type { LobbySection } from "./buildLobbySections";

/**
 * Desktop-only (xl+, ≥1280px) zero-scroll lobby dashboard — a single
 * full-width game showcase grid inside one `100dvh`-minus-header viewport
 * with no outer page scroll (see `src/app/page.tsx`). Every viewport below
 * `xl` keeps the existing, separately hand-tuned mobile/tablet layout
 * completely untouched — this component renders alongside it, toggled
 * purely by the `hidden xl:flex` wrapper below.
 *
 * 2026-09-12 grid-overhaul revision: this replaced a same-day 3-column
 * version (profile/quick-start rail + this grid + a live-room-list/patch-
 * notes rail) within hours of shipping, per an explicit follow-up request
 * to devote ~85%+ of the screen to the game grid instead. The `active_rooms`
 * live-room infra built that same day is NOT reverted — `useActiveRooms`
 * still feeds a live room-count badge on each card, only the dedicated
 * right-rail panel UI was removed. (The invite-code quick-join that
 * briefly lived in `SiteHeader` after this revision was later removed
 * outright, with no replacement — see HANDOFF.md's "다크 럭셔리" entry.)
 *
 * 2026-09-12 follow-up: this rewrite's header only kept a text search
 * input, silently dropping the player-count filter chips
 * (전체/2인/3~4인/5~7인/8인) that `src/app/page.tsx`'s mobile/tablet layout
 * still has — restored here as `filterIdx`/`onFilterChange`, sharing the
 * same `PLAYER_FILTERS` list (and the same lifted state in `page.tsx`) so
 * results never drift between the two layouts.
 *
 * 2026-09-16 follow-up: added the `SortFilterChips` sort-order picker
 * (업데이트순/가나다순/인원순/난이도순) next to the total-count text, same
 * lifted-state pattern as the player-count filter — `sortOption` lives in
 * `page.tsx` and is applied to `games` before it ever reaches this
 * component, so this dashboard just renders whatever order it's handed.
 *
 * 2026-09-16 2nd follow-up: moved the search input out of this header row
 * entirely, down to a slim bar below the grid — with the input still in
 * this row, the header's four flex children (player filters/count/sort
 * chips/search) narrowly overflowed the row's real available width at both
 * 1920×1080 and 1440×900 (confirmed via a Playwright bounding-box probe:
 * the row wanted ~1141px, the header's controls slot only had ~1082px),
 * and since flexbox treats an `overflow-x-auto` item's intrinsic width as
 * ~0, that squeeze landed entirely on `SortFilterChips` — silently
 * scroll-clipping "난이도 쉬운순" down to "난이도" with no visible
 * scrollbar. Removing the search input from this row (rather than papering
 * over it with `shrink-0` everywhere) gives the row ~300px of slack back
 * and was needed anyway for the bottom-search relocation.
 *
 * 2026-11-22: search moved back to the top — onto the title row (its own
 * row, right-aligned), not the filter row, so the overflow above can't
 * recur. The grid became titled sections (`LobbySections`) while nothing is
 * searched/filtered.
 */
export default function DesktopDashboard({
  games,
  totalCount,
  playableCount,
  query,
  onQueryChange,
  filterIdx,
  onFilterChange,
  newOnly,
  onNewOnlyChange,
  viewFilter,
  onViewFilterChange,
  sortOption,
  onSortChange,
  monthPlays,
  now,
  rooms,
  adminSort = false,
  adminLine,
  adminDateBar = null,
  sections,
  hero = null,
  onResetFilters,
}: {
  games: GameMeta[];
  totalCount: number;
  playableCount: number;
  query: string;
  onQueryChange: (q: string) => void;
  filterIdx: number;
  onFilterChange: (idx: number) => void;
  newOnly: boolean;
  onNewOnlyChange: (next: boolean) => void;
  viewFilter: ViewFilter;
  onViewFilterChange: (next: ViewFilter) => void;
  sortOption: SortOption;
  onSortChange: (option: SortOption) => void;
  /** This month's real starts per game (shown as "🔥 10월 N회 플레이"). */
  monthPlays: ReadonlyMap<string, number>;
  now: number;
  /** Live waiting rooms, subscribed once in `page.tsx` and shared with the mobile layout. */
  rooms: ActiveRoomRecord[];
  /** Site admin — show the 🛠 커밋/푸시/배포순 chips. */
  adminSort?: boolean;
  /** Set while a 🛠 sort is active: per-card commit/push/deploy line. */
  adminLine?: (gameId: string) => React.ReactNode;
  /** Site admin: the 🗓 날짜 필터 row (`AdminDateFilterBar`), under the filter header. */
  adminDateBar?: React.ReactNode;
  /** Browse view (no search/filter): render these sections instead of the flat grid. */
  sections: LobbySection[] | null;
  /** Browse view only: the `LobbyHero` spotlight above the sections. */
  hero?: React.ReactNode;
  onResetFilters: () => void;
}) {

  const liveCountByGame = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rooms) map.set(r.gameId, (map.get(r.gameId) ?? 0) + 1);
    return map;
  }, [rooms]);

  const renderCard = (game: GameMeta) =>
    LOBBY_CARD_STYLE === "poster" ? (
      <GamePosterCard
        key={game.id}
        game={game}
        liveRoomCount={liveCountByGame.get(game.id) ?? 0}
        badge={getGameFreshnessBadge(game.id, now)}
        plays={monthPlays.get(game.id) ?? 0}
        now={now}
        adminLine={adminLine?.(game.id)}
        compact
      />
    ) : (
      <GameShowcaseCard
        key={game.id}
        game={game}
        liveRoomCount={liveCountByGame.get(game.id) ?? 0}
        badge={getGameFreshnessBadge(game.id, now)}
        plays={monthPlays.get(game.id) ?? 0}
        now={now}
        adminLine={adminLine?.(game.id)}
      />
    );

  return (
    <div
      className="relative hidden min-h-0 w-full flex-col overflow-hidden bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-neutral-900 via-neutral-950 to-black px-4 pt-3 pb-4 xl:flex light:from-slate-100 light:via-slate-50 light:to-white"
      style={{ height: "calc(100dvh - var(--site-header-h, 96px))" }}
    >
      {/* 은은한 배경 앰비언트 골드 오라 — 다크 럭셔리 리뉴얼(2026-09-12) */}
      <div className="pointer-events-none absolute top-0 left-1/2 h-32 w-3/4 -translate-x-1/2 bg-amber-500/5 blur-[120px]" />
      <main className="relative flex min-h-0 flex-1 flex-col rounded-2xl border border-white/[0.07] bg-neutral-900/50 p-4 shadow-[0_1px_0_rgba(255,255,255,0.04)_inset,0_24px_48px_-24px_rgba(0,0,0,0.7)] backdrop-blur-md light:border-slate-900/[0.07] light:bg-white/90 light:shadow-[0_24px_48px_-28px_rgba(15,23,42,0.25)]">
        <div className="flex shrink-0 items-center justify-between gap-4">
          <div className="flex min-w-0 items-baseline gap-3">
            <span className="font-display text-xl font-bold tracking-[0.02em] text-amber-50 light:text-slate-900">
              게임 선택
            </span>
            <span className="shrink-0 rounded-full bg-amber-400/10 px-2 py-0.5 text-[12px] font-bold text-amber-200 tabular-nums ring-1 ring-amber-300/25 light:bg-amber-50 light:text-amber-800 light:ring-amber-600/25">
              {totalCount === playableCount ? `${totalCount}종` : `${playableCount}/${totalCount}종`}
            </span>
            <span className="truncate text-[13px] font-normal text-white/60 light:text-slate-500">
              플레이할 보드게임을 골라 방을 여세요
            </span>
          </div>
          <div className="relative w-[26rem] max-w-[45%] shrink-0">
            <span aria-hidden className="absolute top-1/2 left-3.5 -translate-y-1/2 text-sm text-white/50 light:text-slate-400">
              🔍
            </span>
            <input
              data-lobby-search
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="게임 이름, 태그로 검색  ( / )"
              aria-label="게임 검색"
              className="h-10 w-full rounded-xl border border-amber-500/25 bg-neutral-950/40 pr-10 pl-10 text-sm text-white placeholder:text-white/40 focus:border-amber-400/70 focus:outline-none light:border-slate-300 light:bg-white light:text-slate-900 light:placeholder:text-slate-400 light:shadow-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => onQueryChange("")}
                aria-label="검색어 지우기"
                className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-white/50 transition hover:bg-white/10 hover:text-white light:text-slate-400 light:hover:bg-slate-100 light:hover:text-slate-700"
              >
                ✕
              </button>
            )}
          </div>
        </div>
        <div className="mt-3 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3 light:border-slate-900/[0.07]">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {/* 인원수 필터 — 이 대시보드가 검색 인풋만 남기고 조용히 빠뜨렸던 걸
                복원 (2026-09-12 후속). `PLAYER_FILTERS`/`filterIdx` 상태는
                `page.tsx`에서 그대로 내려받아 모바일 레이아웃과 결과가 어긋나지
                않는다. */}
            <div
              role="group"
              aria-label="인원 필터"
              className="flex shrink-0 rounded-full bg-white/[0.04] p-0.5 ring-1 ring-white/10 light:bg-slate-100 light:ring-slate-200"
            >
              {PLAYER_FILTERS.map((f, idx) => (
                <button
                  key={f.label}
                  onClick={() => onFilterChange(idx)}
                  aria-pressed={filterIdx === idx}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    filterIdx === idx
                      ? "bg-gradient-to-b from-amber-300 to-amber-500 text-neutral-950 shadow-[0_2px_10px_-2px_rgba(245,158,11,0.6)]"
                      : "text-white/65 hover:text-white light:text-slate-600 light:hover:text-slate-900"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <span aria-hidden className="h-5 w-px shrink-0 bg-white/10 light:bg-slate-200" />
            <NewOnlyChip value={newOnly} onChange={onNewOnlyChange} compact />
            <ViewFilterChips value={viewFilter} onChange={onViewFilterChange} compact />
            <span aria-hidden className="h-5 w-px shrink-0 bg-white/10 light:bg-slate-200" />
            <SortFilterChips value={sortOption} onChange={onSortChange} admin={adminSort} className="shrink-0" />
          </div>
          {!sections && (
            <button
              type="button"
              onClick={onResetFilters}
              className="shrink-0 rounded-full border border-white/15 px-3 py-1 text-xs font-semibold text-white/75 transition hover:border-amber-400/50 hover:text-white light:border-slate-300 light:text-slate-600"
            >
              ↺ 검색·필터 초기화
            </button>
          )}
        </div>

        {adminDateBar}

        <PublicRoomBrowser
          rooms={rooms}
          className="mt-3 shrink-0"
          randomPool={games}
          randomLabel={filterIdx > 0 ? PLAYER_FILTERS[filterIdx]?.label : null}
          randomRange={PLAYER_FILTERS[filterIdx]?.range}
        />

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-width:thin]">
          {sections && hero && <div className="mb-8">{hero}</div>}
          {sections ? (
            <LobbySections sections={sections} layout="dashboard" renderCard={renderCard} />
          ) : games.length > 0 ? (
            <div className={`grid grid-cols-4 gap-4 xl:grid-cols-5 ${LOBBY_CARD_STYLE === "poster" ? "2xl:grid-cols-6" : ""}`}>
              {games.map(renderCard)}
            </div>
          ) : (
            <p className="py-16 text-center text-[15px] text-white/60 light:text-slate-500">조건에 맞는 게임이 없습니다.</p>
          )}
        </div>

      </main>
    </div>
  );
}
