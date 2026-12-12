"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { GAME_REGISTRY } from "@/games/registry";
import { GENRE_META, GENRE_ORDER } from "@/games/genres";
import type { GameGenre, GameMeta } from "@/games/types";
import { getGameDifficulty } from "@/constants/gameDifficulty";
import { getPosterTagline } from "@/constants/posterTaglines";
import { getRoomRulebookSummary } from "@/constants/roomRulebookSummaries";
import { getOriginalDifferences, STARTER_COURSE, STARTER_WITH_FRIENDS } from "@/constants/gameGuide";
import { applyGameOverrides, fetchGameOverrides } from "@/lib/siteConfig/siteConfig";
import RulebookSummaryCard from "@/components/lobby/RulebookSummaryCard";
import {
  DEFAULT_GUIDE_FILTERS,
  formatPlayers,
  formatTime,
  LEVEL_OPTIONS,
  levelLabel,
  matchesGuideFilters,
  PLAYERS_OPTIONS,
  TIME_OPTIONS,
  type GuideFilters,
} from "./guideFilters";

/**
 * 📚 게임 도감 (`/guide`): every playable game in one searchable list, with
 * the "처음이라면 이 순서로" starter course on top. Each row is an accordion —
 * collapsed it is one line (name · tagline · ★ · 인원 · 시간), open it shows
 * the same `RulebookSummaryCard` the room screen uses (30초 룰 + 원작과 다른
 * 점) and a "바로 하기" link. Collapsed-by-default is what keeps 120 games
 * scrollable on a 360px phone.
 *
 * Deep link: `/guide#<gameId>` opens and scrolls to that game (the in-game
 * 📖 coach links here).
 */

const ALL_GAMES: GameMeta[] = GAME_REGISTRY.filter((g) => g.playable && !g.hiddenFromLobby).sort((a, b) =>
  a.name.localeCompare(b.name, "ko"),
);

function Stars({ value }: { value: number | null }) {
  if (value == null) return null;
  return (
    <span aria-label={`난이도 ${value}/5 ${levelLabel(value)}`} title={`난이도 ${value}/5`} className="whitespace-nowrap">
      <span aria-hidden className="text-amber-300 light:text-amber-600">
        {"★".repeat(value)}
      </span>
      <span aria-hidden className="text-white/20 light:text-slate-300">
        {"★".repeat(5 - value)}
      </span>
    </span>
  );
}

function ChipRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 text-[11px] font-semibold text-white/45 light:text-slate-500">{label}</span>
      {/* One scrollable row instead of wrapping: keeps the filter block 4 rows tall on a 360px phone. */}
      <div role="group" aria-label={label} className="-mr-3 flex gap-1.5 overflow-x-auto pr-3 pb-0.5 [scrollbar-width:none]">
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(o.value)}
              className={`min-h-8 shrink-0 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition ${
                active
                  ? "border-sky-400 bg-sky-500 text-white"
                  : "border-white/10 bg-white/[0.04] text-white/70 hover:border-white/25 light:border-slate-200 light:bg-white light:text-slate-600"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PlayLink({ gameId, compact = false }: { gameId: string; compact?: boolean }) {
  return (
    <Link
      href={`/games/${gameId}`}
      className={`inline-flex min-h-9 shrink-0 items-center justify-center rounded-full bg-emerald-500 font-semibold whitespace-nowrap text-white transition hover:bg-emerald-400 ${
        compact ? "px-3 text-xs" : "px-4 text-sm"
      }`}
    >
      ▶ 바로 하기
    </Link>
  );
}

export default function GameGuide() {
  const [games, setGames] = useState<GameMeta[]>(ALL_GAMES);
  const [filters, setFilters] = useState<GuideFilters>(DEFAULT_GUIDE_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);

  // Admin visibility (/admin/games): drop hidden and 준비중-overridden games, same as the lobby.
  useEffect(() => {
    let cancelled = false;
    void fetchGameOverrides().then((map) => {
      if (cancelled || map.size === 0) return;
      setGames(applyGameOverrides(ALL_GAMES, map).filter((g) => g.playable));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // `/guide#<gameId>` → open that game once, after first paint.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id || !ALL_GAMES.some((g) => g.id === id)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL hash, unavailable during SSR
    setOpenId(id);
    requestAnimationFrame(() => document.getElementById(`guide-${id}`)?.scrollIntoView({ block: "start" }));
  }, []);

  const visible = useMemo(() => games.filter((g) => matchesGuideFilters(g, filters)), [games, filters]);
  const filtered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_GUIDE_FILTERS);
  const starter = STARTER_COURSE.map((s) => ({ ...s, game: games.find((g) => g.id === s.gameId) })).filter(
    (s): s is typeof s & { game: GameMeta } => !!s.game,
  );
  const friends = games.find((g) => g.id === STARTER_WITH_FRIENDS.gameId);

  function set<K extends keyof GuideFilters>(key: K, value: GuideFilters[K]) {
    setFilters((f) => ({ ...f, [key]: value }));
  }

  function openFromStarter(id: string) {
    setFilters(DEFAULT_GUIDE_FILTERS);
    setOpenId(id);
    history.replaceState(null, "", `#${id}`);
    requestAnimationFrame(() => document.getElementById(`guide-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="flex flex-col gap-6">
      {/* 처음이라면 이 순서로 */}
      {starter.length > 0 && (
        <section
          aria-labelledby="starter-title"
          className="rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.06] p-4 light:border-emerald-200 light:bg-emerald-50"
        >
          <h2 id="starter-title" className="text-base font-bold text-white light:text-slate-900">
            🌱 처음이라면 이 순서로
          </h2>
          <p className="mt-0.5 mb-3 text-xs break-keep text-white/55 light:text-slate-500">
            모두 ★1 · 혼자 또는 AI 봇과 바로 할 수 있어요. 장르가 다른 6개라 한 바퀴 돌면 사이트 전체 감이 와요(약 50분).
          </p>
          <ol className="flex flex-col gap-2">
            {starter.map((s, i) => (
              <li
                key={s.gameId}
                className="flex items-start gap-3 rounded-xl border border-white/[0.07] bg-black/20 p-3 light:border-slate-200 light:bg-white"
              >
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold text-white light:text-slate-900">
                      <span aria-hidden>{s.game.thumbnail.emoji}</span> {s.game.name}
                    </span>
                    <span className="text-[11px] text-white/45 light:text-slate-500">
                      {formatPlayers(s.game)} · {formatTime(s.game)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs break-keep text-white/65 light:text-slate-600">{s.why}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openFromStarter(s.gameId)}
                      className="inline-flex min-h-9 items-center rounded-full border border-white/15 px-3 text-xs font-medium text-white/80 transition hover:border-white/35 light:border-slate-300 light:text-slate-700"
                    >
                      📖 30초 룰
                    </button>
                    <PlayLink gameId={s.gameId} compact />
                  </div>
                </div>
              </li>
            ))}
          </ol>
          {friends && (
            <p className="mt-3 text-xs break-keep text-white/60 light:text-slate-600">
              👥 친구가 모이면:{" "}
              <button
                type="button"
                onClick={() => openFromStarter(friends.id)}
                className="font-semibold text-emerald-300 underline underline-offset-2 light:text-emerald-700"
              >
                {friends.thumbnail.emoji} {friends.name}
              </button>{" "}
              — {STARTER_WITH_FRIENDS.why}
            </p>
          )}
        </section>
      )}

      {/* 필터 */}
      <section aria-label="게임 찾기" className="flex flex-col gap-2">
        <input
          type="search"
          value={filters.query}
          onChange={(e) => set("query", e.target.value)}
          placeholder="게임 이름·태그 검색 (예: 블러핑, 협동, 주사위)"
          aria-label="게임 검색"
          className="min-h-10 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35 focus:border-sky-400 focus:outline-none light:border-slate-200 light:bg-white light:text-slate-900 light:placeholder:text-slate-400"
        />
        <ChipRow<GameGenre | "all">
          label="장르"
          value={filters.genre}
          options={[
            { value: "all", label: "전체" },
            ...GENRE_ORDER.map((g) => ({ value: g, label: `${GENRE_META[g].emoji} ${GENRE_META[g].label}` })),
          ]}
          onChange={(v) => set("genre", v)}
        />
        <ChipRow label="인원" value={filters.players} options={PLAYERS_OPTIONS} onChange={(v) => set("players", v)} />
        <ChipRow label="난이도" value={filters.level} options={LEVEL_OPTIONS} onChange={(v) => set("level", v)} />
        <ChipRow label="시간" value={filters.time} options={TIME_OPTIONS} onChange={(v) => set("time", v)} />
        <div className="flex items-center justify-between text-xs text-white/50 light:text-slate-500">
          <span aria-live="polite">
            {visible.length}개 게임{filtered ? ` (전체 ${games.length}개 중)` : ""}
          </span>
          {filtered && (
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_GUIDE_FILTERS)}
              className="min-h-8 rounded-full px-2 text-sky-300 underline underline-offset-2 light:text-sky-700"
            >
              필터 초기화
            </button>
          )}
        </div>
      </section>

      {/* 목록 */}
      <ul className="flex flex-col gap-2">
        {visible.map((g) => {
          const open = openId === g.id;
          const difficulty = getGameDifficulty(g.id);
          const hasDiffs = getOriginalDifferences(g.id).length > 0;
          const hasSummary = !!getRoomRulebookSummary(g.id);
          return (
            <li
              key={g.id}
              id={`guide-${g.id}`}
              className={`scroll-mt-20 rounded-xl border transition ${
                open
                  ? "border-sky-400/40 bg-white/[0.05] light:border-sky-300 light:bg-white"
                  : "border-white/[0.07] bg-white/[0.02] light:border-slate-200 light:bg-white/70"
              }`}
            >
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`guide-body-${g.id}`}
                onClick={() => setOpenId(open ? null : g.id)}
                className="flex w-full items-start gap-3 p-3 text-left"
              >
                <span
                  aria-hidden
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-2xl"
                  style={{ background: `linear-gradient(135deg, ${g.thumbnail.gradient[0]}, ${g.thumbnail.gradient[1]})` }}
                >
                  {g.thumbnail.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-semibold break-keep text-white light:text-slate-900">{g.name}</span>
                    {hasDiffs && (
                      <span className="text-[10px] font-semibold text-amber-300 light:text-amber-700" title="원작 보드게임과 다른 규칙이 있어요">
                        📜 원작과 다름
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-white/55 light:text-slate-500">{getPosterTagline(g)}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-white/55 light:text-slate-500">
                    <Stars value={difficulty} />
                    <span>👥 {formatPlayers(g)}</span>
                    <span>⏱ {formatTime(g)}</span>
                    {g.genres?.slice(0, 2).map((ge) => (
                      <span key={ge}>
                        {GENRE_META[ge].emoji} {GENRE_META[ge].label}
                      </span>
                    ))}
                  </span>
                </span>
                <span aria-hidden className={`mt-1 shrink-0 text-white/40 transition light:text-slate-400 ${open ? "rotate-180" : ""}`}>
                  ▾
                </span>
              </button>
              {open && (
                <div id={`guide-body-${g.id}`} className="flex flex-col gap-3 px-3 pb-3">
                  {hasSummary ? (
                    <RulebookSummaryCard gameId={g.id} />
                  ) : (
                    <p className="text-sm break-keep text-white/70 light:text-slate-600">{g.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <PlayLink gameId={g.id} />
                    <span className="text-[11px] break-keep text-white/45 light:text-slate-500">
                      게임 안에서도 📖 버튼으로 이 룰을 다시 볼 수 있어요.
                    </span>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {visible.length === 0 && (
        <p className="py-10 text-center text-sm text-white/50 light:text-slate-500">조건에 맞는 게임이 없어요. 필터를 하나 풀어 보세요.</p>
      )}
    </div>
  );
}
