"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GameMeta } from "@/games/types";
import { GENRE_META } from "@/games/genres";
import { getGameDifficulty } from "@/constants/gameDifficulty";
import { getPosterImage } from "@/constants/posterImages";
import { getPosterTagline } from "@/constants/posterTaglines";
import { getPosterVideo } from "@/constants/posterVideos";
import { trackGameEvent } from "@/lib/analytics/gameEvents";
import { PlayCountLabel } from "./GameCardStatusBadges";
import { Chevron } from "./LobbySections";

export interface HeroPick {
  game: GameMeta;
  /** Why it's here: "🔥 인기 1위", "⭐ 운영진 추천", "🆕 새로 나온 게임". */
  reason: string;
}

const ROTATE_MS = 7000;
/** After a swipe / arrow / tab, leave the reader alone this long before auto-advancing again. */
const RESUME_AFTER_TOUCH_MS = 15000;

function formatPlayers(g: GameMeta) {
  const { min, max } = g.players;
  return min === max ? `${min}인` : `${min}~${max}인`;
}

function formatTime(g: GameMeta) {
  const { minMinutes, maxMinutes } = g.playTime;
  return minMinutes === maxMinutes ? `${minMinutes}분` : `${minMinutes}~${maxMinutes}분`;
}

/** Autoplaying clips: off for reduced motion and data saver (they keep the still). */
function canAutoplayClips() {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !conn?.saveData;
}

/**
 * 보드게임허브 spotlight carousel (2026-11-28, swipe + clips 2026-11-29) —
 * the top picks (featured → most played → newest) as a horizontal
 * scroll-snap strip: swipe on touch, trackpad/‹ › on desktop, tabs below.
 * The slide on screen plays its game's short silent highlight clip
 * (`posterVideos.ts`, the same loops the poster cards play on hover); only
 * that one slide's video is mounted, so the lobby loads one ~140KB clip at a
 * time. Phones see the next slide's edge so the swipe is discoverable.
 * Stays dark in light mode, like the poster cards. Browse view only.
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
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState(false);
  // A manual move holds auto-advance for a while; `touchSeq` re-arms the hold on every move.
  const [held, setHeld] = useState(false);
  const [touchSeq, setTouchSeq] = useState(0);
  const hold = useCallback(() => {
    setHeld(true);
    setTouchSeq((n) => n + 1);
  }, []);
  const [clipsOk, setClipsOk] = useState(false);
  const count = picks.length;
  const dashboard = variant === "dashboard";

  useEffect(() => {
    // Client-only capability check; the first render has no clips either way.
    // Both heroes are mounted (the xl+ dashboard one and the phone/tablet one,
    // each CSS-hidden on the other side), so only the one on screen may play —
    // otherwise every phone downloaded and decoded the same clip twice
    // (measured 2026-12-25). Re-checked when the window crosses xl.
    const wide = window.matchMedia("(min-width: 1280px)");
    const update = () => setClipsOk(canAutoplayClips() && wide.matches === dashboard);
    update();
    wide.addEventListener("change", update);
    return () => wide.removeEventListener("change", update);
  }, [dashboard]);

  const slideLeft = useCallback((i: number) => {
    const track = trackRef.current;
    const slide = track?.children[i] as HTMLElement | undefined;
    return slide ? slide.offsetLeft - (track?.children[0] as HTMLElement).offsetLeft : 0;
  }, []);

  const goTo = useCallback(
    (i: number, byUser: boolean) => {
      const track = trackRef.current;
      if (!track || count === 0) return;
      const next = ((i % count) + count) % count;
      if (byUser) hold();
      track.scrollTo({ left: slideLeft(next), behavior: "smooth" });
    },
    [count, slideLeft, hold],
  );

  // Which slide is on screen = the one whose left edge is nearest the scroll position.
  const onScroll = () => {
    const track = trackRef.current;
    if (!track) return;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < track.children.length; i++) {
      const d = Math.abs(slideLeft(i) - track.scrollLeft);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    if (best !== active) setActive(best);
  };

  useEffect(() => {
    if (!held) return;
    const id = window.setTimeout(() => setHeld(false), RESUME_AFTER_TOUCH_MS);
    return () => window.clearTimeout(id);
  }, [held, touchSeq]);

  // Auto-advance, paused while hovered and for a while after any manual move.
  const paused = hovered || held;
  useEffect(() => {
    if (count < 2 || paused) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setTimeout(() => goTo(active + 1, false), ROTATE_MS);
    return () => window.clearTimeout(id);
  }, [active, count, paused, goTo]);

  if (count === 0) return <HeroSkeleton variant={variant} />;

  const heightCls = dashboard ? "h-[260px] 2xl:h-[290px]" : "h-[268px] sm:h-[290px]";

  return (
    <section
      aria-label="오늘의 추천 게임"
      aria-roledescription="carousel"
      className="relative"
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <div
        ref={trackRef}
        onScroll={onScroll}
        onTouchStart={hold}
        onWheel={(e) => {
          if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) hold();
        }}
        className="no-scrollbar relative flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain scroll-smooth sm:gap-4"
      >
        {picks.map((pick, i) => (
          <div
            key={pick.game.id}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} / ${count}: ${pick.game.name}`}
            aria-hidden={i !== active}
            className={`w-[88%] shrink-0 snap-start sm:w-full ${heightCls}`}
          >
            <Slide
              pick={pick}
              isActive={i === active}
              near={Math.abs(i - active) <= 1}
              playClip={clipsOk && i === active}
              monthPlays={monthPlays}
              now={now}
              dashboard={dashboard}
            />
          </div>
        ))}
      </div>

      {count > 1 && (
        <>
          {/* ‹ › for mouse users (touch swipes) — bottom-right, clear of the copy. */}
          <div className="absolute right-4 bottom-3 hidden gap-2 sm:[@media(hover:hover)]:flex">
            {([
              ["이전 추천 게임", "‹", -1],
              ["다음 추천 게임", "›", 1],
            ] as const).map(([label, glyph, step]) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                onClick={() => goTo(active + step, true)}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white/90 shadow-lg ring-1 ring-white/20 backdrop-blur transition hover:scale-105 hover:bg-black/75 hover:text-white active:scale-95"
              >
                <Chevron dir={glyph === "‹" ? -1 : 1} className="h-6 w-6" />
              </button>
            ))}
          </div>
          {/* Tabs: each a 24px-tall hit area around a thin bar; the active one fills. */}
          <div
            role="tablist"
            aria-label="추천 게임 고르기"
            className={`absolute bottom-0.5 flex ${dashboard ? "left-6" : "left-2 sm:left-6"}`}
          >
            {picks.map((p, i) => (
              <button
                key={p.game.id}
                type="button"
                role="tab"
                aria-selected={i === active}
                aria-label={`${i + 1}번째 추천: ${p.game.name}`}
                onClick={() => goTo(i, true)}
                className="group/tab flex h-8 items-center px-1.5"
              >
                <span
                  className={`relative block h-1.5 overflow-hidden rounded-full bg-white/25 transition-all duration-300 group-hover/tab:bg-white/40 ${
                    i === active ? "w-9" : "w-3.5"
                  }`}
                >
                  {i === active && (
                    <span
                      key={`${p.game.id}-${paused ? "hold" : "run"}`}
                      className={`absolute inset-y-0 left-0 rounded-full bg-white ${paused ? "w-full" : "lobby-hero-progress"}`}
                      style={{ animationDuration: `${ROTATE_MS}ms` }}
                    />
                  )}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Slide({
  pick,
  isActive,
  near,
  playClip,
  monthPlays,
  now,
  dashboard,
}: {
  pick: HeroPick;
  isActive: boolean;
  /** On screen or one swipe away — only these paint the heavy blurred backdrop. */
  near: boolean;
  playClip: boolean;
  monthPlays: ReadonlyMap<string, number>;
  now: number;
  dashboard: boolean;
}) {
  const { game, reason } = pick;
  const [colorA, colorB] = game.thumbnail.gradient;
  const poster = getPosterImage(game.id);
  const clip = poster ? getPosterVideo(game.id) : null;
  const difficulty = getGameDifficulty(game.id);
  const genre = game.genres?.[0];
  const [clipReady, setClipReady] = useState(false);
  const tabIndex = isActive ? 0 : -1;

  return (
    <div
      className="relative isolate h-full overflow-hidden rounded-3xl bg-neutral-950 text-white ring-1 ring-white/10 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)] light:ring-black/10 light:shadow-[0_24px_48px_-26px_rgba(15,23,42,0.45)]"
      style={{ "--hero-a": colorA } as React.CSSProperties}
    >
      {/* Backdrop: poster blurred + game colors, then the art itself fading in from the right. */}
      <div className="absolute inset-0 -z-10">
        {poster && near && (
          <Image src={poster} alt="" fill sizes="100vw" className="scale-125 object-cover opacity-55 blur-2xl saturate-150" />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(90% 120% at 85% 40%, ${colorA}cc 0%, ${colorB}88 40%, transparent 75%)`,
            opacity: poster ? 0.55 : 0.9,
          }}
        />
        {poster && (
          <div
            className="absolute inset-y-0 right-0 w-full sm:w-[72%]"
            style={{
              maskImage: "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.55) 35%, black 70%)",
              WebkitMaskImage: "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.55) 35%, black 70%)",
            }}
          >
            <Image src={poster} alt="" fill sizes="(min-width: 640px) 72vw, 90vw" className="object-cover object-center opacity-45 saturate-[1.2] sm:opacity-60" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-neutral-950 via-neutral-950/70 to-neutral-950/30" />
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-neutral-950/90 to-transparent" />
      </div>
      <div aria-hidden className="lobby-hero-grain pointer-events-none absolute inset-0 -z-10 opacity-[0.07] mix-blend-overlay" />
      <div aria-hidden className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />

      {/* Game clip / poster frame. Phones: a faded layer behind the copy.
          sm+: a tilted portrait "screen" on the right. One element either way. */}
      <Link
        href={`/games/${game.id}`}
        tabIndex={-1}
        aria-hidden
        onClick={() => trackGameEvent(game.id, "hub_click")}
        className={`absolute inset-y-0 right-0 w-[78%] overflow-hidden [mask-image:linear-gradient(90deg,transparent_0%,black_55%)] sm:inset-y-auto sm:top-1/2 sm:aspect-[3/4] sm:w-auto sm:-translate-y-1/2 sm:rotate-[2.5deg] sm:rounded-2xl sm:shadow-[0_20px_40px_-12px_rgba(0,0,0,0.85),0_0_40px_-8px_var(--hero-a)] sm:ring-1 sm:ring-white/25 sm:transition-transform sm:duration-500 sm:[mask-image:none] sm:hover:rotate-0 ${
          dashboard ? "sm:right-28 sm:h-[212px] 2xl:right-32 2xl:h-[236px]" : "sm:right-24 sm:h-[218px] md:right-28"
        } ${clip ? "opacity-70 sm:opacity-100" : "hidden sm:block"}`}
        style={{ background: `radial-gradient(120% 90% at 50% 30%, ${colorA}, ${colorB} 60%, #050505)` }}
      >
        {poster ? (
          <Image src={poster} alt="" fill sizes="220px" className="scale-110 object-cover saturate-[1.25]" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-7xl drop-shadow-[0_10px_24px_rgba(0,0,0,0.55)]">
            {game.thumbnail.emoji}
          </span>
        )}
        {clip && playClip && (
          <video
            ref={(el) => {
              if (el) {
                el.defaultMuted = true;
                el.muted = true;
              }
            }}
            muted
            loop
            playsInline
            autoPlay
            preload="auto"
            tabIndex={-1}
            onPlaying={() => setClipReady(true)}
            onError={() => setClipReady(false)}
            className={`absolute inset-0 h-full w-full scale-110 object-cover transition-opacity duration-500 ${clipReady ? "opacity-100" : "opacity-0"}`}
          >
            <source src={clip.webm} type="video/webm" />
            <source src={clip.mp4} type="video/mp4" />
          </video>
        )}
        <span className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-white/10" />
        {clip && (
          <span className="absolute top-2 right-2 hidden items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold text-white/90 sm:flex">
            <span className={`h-1.5 w-1.5 rounded-full ${playClip && clipReady ? "animate-pulse bg-rose-500" : "bg-white/50"}`} />
            플레이 영상
          </span>
        )}
      </Link>

      {/* Copy. */}
      <div
        key={isActive ? "on" : "off"}
        className={`relative flex h-full flex-col justify-center gap-2 ${isActive ? "lobby-hero-rise" : ""} ${
          dashboard ? "max-w-[58%] px-8 pt-5 pb-12" : "max-w-[86%] px-5 pt-5 pb-12 sm:max-w-[60%] sm:px-8"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-black/40 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-amber-200 ring-1 ring-amber-200/30">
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
            dashboard ? "text-[40px] 2xl:text-[46px]" : "text-[28px] sm:text-[40px]"
          }`}
          style={{ textShadow: `0 2px 24px ${colorA}66, 0 2px 8px rgba(0,0,0,0.8)` }}
        >
          {game.name}
        </h2>
        <p
          className={`line-clamp-2 leading-snug font-medium text-white/85 break-keep ${dashboard ? "text-base" : "text-[14px] sm:text-base"}`}
          style={{ textShadow: "0 1px 6px rgba(0,0,0,0.8)" }}
        >
          {getPosterTagline(game)}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-semibold text-white/80">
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
            tabIndex={tabIndex}
            onClick={() => trackGameEvent(game.id, "hub_click")}
            className="group/cta inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-extrabold text-white shadow-[0_10px_24px_-10px_var(--hero-a)] ring-1 ring-white/20 transition hover:brightness-110 active:scale-95"
            style={{ background: `linear-gradient(100deg, ${colorA}, ${colorB})` }}
          >
            <span className="transition-transform group-hover/cta:translate-x-0.5">▶</span> 지금 플레이
          </Link>
        </div>
      </div>
    </div>
  );
}

function HeroSkeleton({ variant }: { variant: "hub" | "dashboard" }) {
  return (
    <div
      aria-hidden
      className={`skeleton-shimmer rounded-3xl bg-white/[0.04] ring-1 ring-white/[0.06] light:bg-slate-200/60 light:ring-slate-900/[0.06] ${
        variant === "dashboard" ? "h-[260px] 2xl:h-[290px]" : "h-[268px] sm:h-[290px]"
      }`}
    />
  );
}
