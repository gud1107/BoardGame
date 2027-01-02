"use client";

import { useRef, useState, type CSSProperties } from "react";
import type { GameMeta } from "@/games/types";
import type { LobbySection } from "./buildLobbySections";

/**
 * Per-layout grid + "two rows" cut-off. The cut-off is pure CSS (children
 * past the 2nd row get `display:none` per breakpoint), so the section never
 * has to measure its own column count.
 *
 * - `hub`: the phone/tablet layout in `page.tsx` (`xl:hidden`) — 2 cols,
 *   3 from `md`, 4 from `lg`.
 * - `dashboard`: the xl+ desktop dashboard — 5 cols, 6 from `2xl`.
 */
const LAYOUTS = {
  hub: {
    grid: "grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4",
    collapsed:
      "max-md:[&>*:nth-child(n+5)]:hidden md:max-lg:[&>*:nth-child(n+7)]:hidden lg:[&>*:nth-child(n+9)]:hidden",
    /** Hide the "더 보기" button where everything already fits in two rows. */
    moreHidden: (n: number) =>
      `${n > 4 ? "" : "max-md:hidden"} ${n > 6 ? "" : "md:max-lg:hidden"} ${n > 8 ? "" : "lg:hidden"}`,
  },
  dashboard: {
    grid: "grid grid-cols-5 gap-4 2xl:grid-cols-6",
    collapsed: "max-2xl:[&>*:nth-child(n+11)]:hidden 2xl:[&>*:nth-child(n+13)]:hidden",
    moreHidden: (n: number) => `${n > 10 ? "" : "max-2xl:hidden"} ${n > 12 ? "" : "2xl:hidden"}`,
  },
} as const;

/**
 * 보드게임허브 browse view (2026-11-22): the catalog split into titled
 * sections (`buildLobbySections`) instead of one 81-card wall. Each section
 * shows two rows; "더 보기" expands it in place.
 */
export default function LobbySections({
  sections,
  layout,
  renderCard,
}: {
  sections: LobbySection[];
  layout: keyof typeof LAYOUTS;
  renderCard: (game: GameMeta) => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-11 xl:gap-10">
      {sections.map((section) => (
        <Section key={section.id} section={section} layout={layout} renderCard={renderCard} />
      ))}
    </div>
  );
}

function Section({
  section,
  layout,
  renderCard,
}: {
  section: LobbySection;
  layout: keyof typeof LAYOUTS;
  renderCard: (game: GameMeta) => React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const spec = LAYOUTS[layout];
  const count = section.games.length;

  const toggle = () => {
    if (expanded) {
      // Folding a long section back up would otherwise leave the reader far
      // below it — bring its header back on screen (no-op if it's visible).
      headerRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    setExpanded(!expanded);
  };

  return (
    // content-visibility: the browser skips style/layout/paint for sections far off screen
    // (the catalog is 400+ cards); `auto` keeps each section's last real height once seen.
    // The -m-4/p-4 pair widens the paint-containment box so hover lift + glow aren't clipped.
    <section
      aria-labelledby={`lobby-section-${layout}-${section.id}`}
      className="-m-4 p-4 [contain-intrinsic-size:auto_820px] [content-visibility:auto]"
    >
      {/* scroll-mt clears the phone layout's sticky header + search bar. */}
      <header ref={headerRef} className="mb-4 flex scroll-mt-64 items-center gap-3 xl:scroll-mt-4">
        <span
          aria-hidden
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[22px]"
          style={{
            background: `linear-gradient(145deg, ${section.accent}40, ${section.accent}12)`,
            boxShadow: `inset 0 0 0 1px ${section.accent}66, 0 8px 20px -10px ${section.accent}`,
          }}
        >
          {section.emoji}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-3">
            <h2
              id={`lobby-section-${layout}-${section.id}`}
              className="flex shrink-0 items-center gap-2 font-display text-lg leading-tight font-bold tracking-[-0.01em] text-white break-keep sm:text-[22px] light:text-slate-900"
            >
              {section.title}
              <span
                className={`rounded-full px-2 py-0.5 font-sans text-xs font-bold tabular-nums text-(--accent) light:text-[color-mix(in_srgb,var(--accent)_42%,#0f172a)] ${section.placeholder ? "invisible" : ""}`}
                style={{ "--accent": section.accent, backgroundColor: `${section.accent}1f` } as CSSProperties}
              >
                {count}
              </span>
            </h2>
            {/* Accent hairline running out to the right edge. */}
            <span
              aria-hidden
              className="hidden h-px min-w-6 flex-1 sm:block"
              style={{ background: `linear-gradient(90deg, ${section.accent}70, transparent)` }}
            />
          </div>
          <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-white/60 break-keep sm:text-sm light:text-slate-600">
            {section.description}
          </p>
        </div>
      </header>

      {section.placeholder ? (
        <SkeletonRail layout={layout} />
      ) : section.featured && !expanded ? (
        <FeaturedRail section={section} layout={layout} renderCard={renderCard} />
      ) : (
        <div className={`${spec.grid} ${expanded ? "" : spec.collapsed}`}>
          {section.games.map((game) => (
            <div key={game.id} className="min-w-0">
              {renderCard(game)}
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={toggle}
        aria-expanded={expanded}
        disabled={section.placeholder}
        className={`mx-auto mt-4 flex w-full items-center justify-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-6 py-2.5 text-sm font-semibold text-white/80 transition hover:border-white/25 hover:bg-white/[0.06] hover:text-white sm:w-fit light:border-slate-200 light:bg-white light:text-slate-700 light:hover:border-slate-300 ${
          section.placeholder
            ? "invisible"
            : expanded
              ? ""
              : section.featured
                ? count > 3
                  ? ""
                  : "hidden"
                : spec.moreHidden(count)
        }`}
      >
        {expanded ? "▴ 접기" : `▾ ${section.title} ${count}개 모두 보기`}
      </button>
    </section>
  );
}

/**
 * Card widths for the 🔥/🆕 highlight rail — each a step bigger than the
 * same layout's regular grid column, with the next card peeking in so the
 * row reads as swipeable.
 */
const RAIL_CARD = {
  hub: "w-[62%] sm:w-[44%] md:w-[38%] lg:w-[30%]",
  dashboard: "w-[26%] 2xl:w-[21.5%]",
} as const;

/**
 * Stand-in for a featured rail whose games are still loading: same card
 * width, 3:4 cards and bottom padding as `FeaturedRail`, so swapping in the
 * real rail doesn't move anything below it (2026-12-11 lobby CLS fix).
 */
function SkeletonRail({ layout }: { layout: keyof typeof LAYOUTS }) {
  return (
    <div aria-hidden className="flex gap-3 overflow-hidden pb-1 sm:gap-4">
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className={`skeleton-shimmer aspect-[3/4] shrink-0 rounded-2xl bg-white/[0.04] ring-1 ring-white/[0.06] light:bg-slate-200/60 light:ring-slate-900/[0.06] ${RAIL_CARD[layout]}`}
        />
      ))}
    </div>
  );
}

/**
 * 2026-12-05: the 인기 / 신작 highlight sections render as one row of bigger
 * swipeable cards instead of the regular two-row grid, so they stand out
 * from the genre sections below (which still use the grid). "모두 보기"
 * swaps the rail for the full grid.
 */
function FeaturedRail({
  section,
  layout,
  renderCard,
}: {
  section: LobbySection;
  layout: keyof typeof LAYOUTS;
  renderCard: (game: GameMeta) => React.ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const onScroll = () => {
    const el = trackRef.current;
    if (!el) return;
    setEdges({
      start: el.scrollLeft <= 4,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4,
    });
  };
  const page = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  return (
    <div className="relative">
      <div
        ref={trackRef}
        onScroll={onScroll}
        className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-1 sm:gap-4"
      >
        {section.games.map((game) => (
          <div key={game.id} className={`min-w-0 shrink-0 snap-start ${RAIL_CARD[layout]}`}>
            {renderCard(game)}
          </div>
        ))}
      </div>
      {/* ‹ › for mouse users; touch just swipes. */}
      {([
        ["이전", "‹", -1, edges.start, "left-2"],
        ["다음", "›", 1, edges.end, "right-2"],
      ] as const).map(([label, glyph, dir, atEdge, side]) => (
        <button
          key={label}
          type="button"
          aria-label={`${section.title} ${label}`}
          onClick={() => page(dir)}
          className={`absolute top-1/2 ${side} z-10 hidden h-14 w-14 -translate-y-1/2 items-center justify-center rounded-full bg-black/65 text-white/90 shadow-xl ring-1 ring-white/25 backdrop-blur transition hover:scale-105 hover:bg-black/85 hover:text-white active:scale-95 [@media(hover:hover)]:flex ${
            atEdge ? "pointer-events-none !opacity-0" : ""
          }`}
        >
          <Chevron dir={glyph === "‹" ? -1 : 1} className="h-7 w-7" />
        </button>
      ))}
    </div>
  );
}

/** Bold chevron for the PC carousel arrows (a text ‹ › looks thin and off-centre when large). */
export function Chevron({ dir, className }: { dir: -1 | 1; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d={dir < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
    </svg>
  );
}
