"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { GameMeta } from "@/games/types";
import { GENRE_META } from "@/games/genres";
import { getGameDifficulty } from "@/constants/gameDifficulty";
import { getPosterImage } from "@/constants/posterImages";
import { getPosterTagline } from "@/constants/posterTaglines";
import { trackGameEvent } from "@/lib/analytics/gameEvents";
import { PlayCountLabel } from "./GameCardStatusBadges";

export interface HeroPick {
  game: GameMeta;
  /** Why it's here: "🔥 인기 1위", "⭐ 운영진 추천", "🆕 새로 나온 게임". */
  reason: string;
}

const ROTATE_MS = 7000;

function formatPlayers(g: GameMeta) {
  const { min, max } = g.players;
  return min === max ? `${min}인` : `${min}~${max}인`;
}

function formatTime(g: GameMeta) {
  const { minMinutes, maxMinutes } = g.playTime;
  return minMinutes === maxMinutes ? `${minMinutes}분` : `${minMinutes}~${maxMinutes}분`;
}

/**
 * 보드게임허브 spotlight banner (2026-11-28) — one big focal point above the
 * sections: the top picks (featured → most played → newest) rotate every
 * 7s, each with its poster art blown up behind it, a one-line hook and a
 * direct ▶ 지금 플레이. Like the poster cards it stays dark in light mode
 * (it's artwork). Shown only in the browse view, never over search results.
 */
export default function LobbyHero({
  picks,
  monthPlays,
  now,
  variant,
}: {
  picks: HeroPick[];
  monthPlays: ReadonlyMap<string, number>;
  now: number;
  variant: "hub" | "dashboard";
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = picks.length;
  const active = count > 0 ? index % count : 0;

  useEffect(() => {
    if (count < 2 || paused) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setTimeout(() => setIndex((i) => (i + 1) % count), ROTATE_MS);
    return () => window.clearTimeout(id);
  }, [active, count, paused]);

  if (count === 0) return <HeroSkeleton variant={variant} />;

  const { game, reason } = picks[active];
  const [colorA, colorB] = game.thumbnail.gradient;
  const poster = getPosterImage(game.id);
  const difficulty = getGameDifficulty(game.id);
  const genre = game.genres?.[0];
  const dashboard = variant === "dashboard";

  return (
    <section
      aria-label="오늘의 추천 게임"
      aria-roledescription="carousel"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className={`lobby-hero relative isolate overflow-hidden rounded-3xl bg-neutral-950 text-white ring-1 ring-white/10 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)] light:ring-black/10 light:shadow-[0_24px_48px_-26px_rgba(15,23,42,0.45)] ${
        dashboard ? "h-[248px] 2xl:h-[280px]" : "min-h-[248px] sm:h-[280px]"
      }`}
      style={{ "--hero-a": colorA, "--hero-b": colorB } as React.CSSProperties}
    >
      {/* Backdrop: the poster blown up and blurred, tinted in the game's colors. */}
      <div key={`bg-${game.id}`} className="lobby-hero-fade absolute inset-0 -z-10">
        {poster ? (
          <Image src={poster} alt="" fill sizes="100vw" className="scale-125 object-cover opacity-55 blur-2xl saturate-150" />
        ) : null}
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(90% 120% at 85% 40%, ${colorA}cc 0%, ${colorB}88 40%, transparent 75%)`,
            opacity: poster ? 0.55 : 0.9,
          }}
        />
        {/* The art itself, sharp, fading in from the right so the middle of a
            wide banner (and the whole phone banner) isn't an empty dark field. */}
        {poster && (
          <div
            className="absolute inset-y-0 right-0 w-full sm:w-[72%]"
            style={{
              maskImage: "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.55) 35%, black 70%)",
              WebkitMaskImage: "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.55) 35%, black 70%)",
            }}
          >
            <Image src={poster} alt="" fill sizes="(min-width: 640px) 72vw, 100vw" className="object-cover object-center opacity-45 saturate-[1.2] sm:opacity-60" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-neutral-950 via-neutral-950/70 to-neutral-950/30" />
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-neutral-950/90 to-transparent" />
      </div>
      {/* Fine grain + top hairline so it reads as a lit glass panel. */}
      <div aria-hidden className="lobby-hero-grain pointer-events-none absolute inset-0 -z-10 opacity-[0.07] mix-blend-overlay" />
      <div aria-hidden className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />

      {/* Poster portrait on the right, with the next picks fanned behind it. */}
      <div
        aria-hidden
        className={`absolute top-1/2 hidden -translate-y-1/2 sm:block ${dashboard ? "right-10 h-[200px] 2xl:right-14 2xl:h-[228px]" : "right-6 h-[210px] md:right-10"}`}
      >
        {[2, 1].map((offset) => {
          if (count <= offset) return null;
          const behind = picks[(active + offset) % count].game;
          const behindPoster = getPosterImage(behind.id);
          return (
            <div
              key={`ghost-${offset}`}
              className="absolute top-0 aspect-[3/4] h-full overflow-hidden rounded-2xl ring-1 ring-white/15 transition-transform duration-700"
              style={{
                transform: `translateX(${offset * -34}px) rotate(${offset * -5}deg) scale(${1 - offset * 0.06})`,
                opacity: 0.55 - offset * 0.15,
                background: `linear-gradient(150deg, ${behind.thumbnail.gradient[0]}, ${behind.thumbnail.gradient[1]})`,
              }}
            >
              {behindPoster && <Image src={behindPoster} alt="" fill sizes="180px" className="object-cover brightness-75" />}
            </div>
          );
        })}
        <Link
          key={`front-${game.id}`}
          href={`/games/${game.id}`}
          tabIndex={-1}
          onClick={() => trackGameEvent(game.id, "hub_click")}
          className="lobby-hero-pop relative block aspect-[3/4] h-full overflow-hidden rounded-2xl shadow-[0_20px_40px_-12px_rgba(0,0,0,0.85),0_0_40px_-8px_var(--hero-a)] ring-1 ring-white/25 transition-transform duration-500 hover:-translate-y-1 hover:rotate-0"
          style={{ transform: "rotate(3deg)", background: `radial-gradient(120% 90% at 50% 30%, ${colorA}, ${colorB} 60%, #050505)` }}
        >
          {poster ? (
            <Image src={poster} alt="" fill sizes="200px" className="scale-110 object-cover saturate-[1.25]" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-7xl drop-shadow-[0_10px_24px_rgba(0,0,0,0.55)]">
              {game.thumbnail.emoji}
            </span>
          )}
          <span className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-white/10" />
        </Link>
      </div>

      {/* Copy. */}
      <div
        key={`copy-${game.id}`}
        className={`lobby-hero-rise relative flex h-full flex-col justify-center gap-2 ${
          dashboard ? "max-w-[58%] px-8 pt-5 pb-12" : "px-5 pt-5 pb-14 sm:max-w-[62%] sm:px-8"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-amber-200 ring-1 ring-amber-200/30 backdrop-blur">
            {reason}
          </span>
          {genre && (
            <span className="text-[12px] font-semibold text-white/70">
              {GENRE_META[genre].emoji} {GENRE_META[genre].label}
            </span>
          )}
        </div>
        <h2
          className={`font-display leading-[1.08] font-black tracking-[-0.02em] break-keep ${
            dashboard ? "text-[40px] 2xl:text-[46px]" : "text-[30px] sm:text-[40px]"
          }`}
          style={{ textShadow: `0 2px 24px ${colorA}66` }}
        >
          {game.name}
        </h2>
        <p className={`line-clamp-2 leading-snug font-medium text-white/85 break-keep ${dashboard ? "text-base" : "text-[14px] sm:text-base"}`}>
          {getPosterTagline(game)}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-semibold text-white/75">
          <span>👥 {formatPlayers(game)}</span>
          <span>⏱ {formatTime(game)}</span>
          {difficulty && (
            <span className="text-amber-300" title={`체감 난이도 ${difficulty}/5`}>
              {"★".repeat(difficulty)}
              <span className="text-white/25">{"★".repeat(5 - difficulty)}</span>
            </span>
          )}
          <PlayCountLabel plays={monthPlays.get(game.id) ?? 0} now={now} className="text-orange-300! light:text-orange-300!" />
        </div>
        <div className="mt-2 flex items-center gap-2">
          <Link
            href={`/games/${game.id}`}
            onClick={() => trackGameEvent(game.id, "hub_click")}
            className="group/cta inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-extrabold text-white shadow-[0_10px_24px_-10px_var(--hero-a)] ring-1 ring-white/20 transition hover:brightness-110 active:scale-95"
            style={{ background: `linear-gradient(100deg, ${colorA}, ${colorB})` }}
          >
            <span className="transition-transform group-hover/cta:translate-x-0.5">▶</span> 지금 플레이
          </Link>
        </div>
      </div>

      {/* Pick switcher: one tab per pick, the active one fills as it plays. */}
      {count > 1 && (
        <div
          role="tablist"
          aria-label="추천 게임 고르기"
          className={`absolute bottom-3.5 flex gap-1.5 ${dashboard ? "left-8" : "left-5 sm:left-8"}`}
        >
          {picks.map((p, i) => (
            <button
              key={p.game.id}
              type="button"
              role="tab"
              aria-selected={i === active}
              aria-label={`${i + 1}번째 추천: ${p.game.name}`}
              onClick={() => setIndex(i)}
              className={`relative h-1.5 overflow-hidden rounded-full bg-white/20 transition-all duration-300 hover:bg-white/35 ${
                i === active ? "w-10" : "w-4"
              }`}
            >
              {i === active && (
                <span
                  key={`${p.game.id}-${paused ? "p" : "r"}`}
                  className={`absolute inset-y-0 left-0 rounded-full bg-white ${paused ? "w-full" : "lobby-hero-progress"}`}
                  style={{ animationDuration: `${ROTATE_MS}ms` }}
                />
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function HeroSkeleton({ variant }: { variant: "hub" | "dashboard" }) {
  return (
    <div
      aria-hidden
      className={`animate-pulse rounded-3xl bg-white/[0.04] ring-1 ring-white/[0.06] light:bg-slate-200/60 light:ring-slate-900/[0.06] ${
        variant === "dashboard" ? "h-[248px] 2xl:h-[280px]" : "min-h-[248px] sm:h-[280px]"
      }`}
    />
  );
}
