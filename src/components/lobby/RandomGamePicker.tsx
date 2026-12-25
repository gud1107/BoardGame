"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { GameMeta } from "@/games/types";
import { GENRE_META } from "@/games/genres";
import { getPosterImage, getPosterKeyArt } from "@/constants/posterImages";
import { getPosterTagline } from "@/constants/posterTaglines";
import { playUiSound } from "@/lib/audio/uiSound";
import { groupFitWeight } from "@/constants/playerFilters";
import { sweetSpotHits } from "@/constants/gameSweetSpot";

/** Reel tick delays (ms): fast, then easing out into the pick — ~2.2s total. */
const TICKS = [55, 55, 60, 60, 65, 70, 75, 85, 95, 105, 120, 140, 165, 195, 235, 285, 345];

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Weighted draw — games that fit the chosen group size come up more often (`groupFitWeight`). */
function pickFrom(pool: GameMeta[], range: [number, number] | undefined, avoid?: string): GameMeta | undefined {
  const choices = pool.length > 1 && avoid ? pool.filter((g) => g.id !== avoid) : pool;
  const weights = choices.map((g) => groupFitWeight(g, range));
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return choices[Math.floor(Math.random() * choices.length)];
  let r = Math.random() * total;
  for (let i = 0; i < choices.length; i++) {
    r -= weights[i];
    if (r < 0) return choices[i];
  }
  return choices[choices.length - 1];
}

function players(g: GameMeta) {
  return g.players.min === g.players.max ? `${g.players.min}인` : `${g.players.min}~${g.players.max}인`;
}
function minutes(g: GameMeta) {
  const t = g.playTime;
  return t.minMinutes === t.maxMinutes ? `${t.minMinutes}분` : `${t.minMinutes}~${t.maxMinutes}분`;
}

function Art({ game, className = "" }: { game: GameMeta; className?: string }) {
  const src = getPosterKeyArt(game.id) ?? getPosterImage(game.id);
  const [a, b] = game.thumbnail.gradient;
  return (
    <div className={`relative overflow-hidden ${className}`} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>
      {src ? (
        <Image src={src} alt="" fill sizes="240px" className="object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-6xl">{game.thumbnail.emoji}</span>
      )}
    </div>
  );
}

const CONFETTI = ["🎉", "✨", "🎲", "⭐", "🎊", "💫", "🃏", "🎉", "✨", "⭐", "🎊", "💫"];

/**
 * 🎲 랜덤 게임 (2026-12-25 rework): a slot-machine reel over `pool` — the
 * lobby's current result list, so a "👥 2인" pick only ever lands on games
 * that seat two, weighted toward games made for exactly that size — that slows down, lands with a pop and a confetti burst, and
 * then asks: ▶ 이 게임 할래요 / 🎲 다시 뽑기 / 그만둘래요. Nothing navigates
 * until the visitor confirms. Reduced motion skips the reel.
 */
export default function RandomGamePicker({
  pool,
  label,
  range,
  onClose,
}: {
  pool: GameMeta[];
  /** Active 인원 filter shown in the heading ("2인"), if any. */
  label?: string | null;
  /** Its player range — the draw favors games made for exactly that size. */
  range?: [number, number];
  onClose: () => void;
}) {
  const router = useRouter();
  const [shown, setShown] = useState<GameMeta | undefined>(() => pool[0]);
  const [result, setResult] = useState<GameMeta | null>(null);
  const [spinKey, setSpinKey] = useState(0);
  const timers = useRef<number[]>([]);
  const playRef = useRef<HTMLButtonElement>(null);
  const lastPick = useRef<string | undefined>(undefined);

  const spin = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    const target = pickFrom(pool, range, lastPick.current);
    if (!target) return;
    lastPick.current = target.id;
    setResult(null);
    if (prefersReducedMotion() || pool.length === 1) {
      setShown(target);
      setResult(target);
      setSpinKey((k) => k + 1);
      playUiSound("select");
      return;
    }
    let at = 0;
    TICKS.forEach((delay, i) => {
      at += delay;
      timers.current.push(
        window.setTimeout(() => {
          setShown(i === TICKS.length - 1 ? target : pool[Math.floor(Math.random() * pool.length)]);
          playUiSound("move");
        }, at),
      );
    });
    timers.current.push(
      window.setTimeout(() => {
        setResult(target);
        setSpinKey((k) => k + 1);
        playUiSound("select");
      }, at + 220),
    );
  }, [pool, range]);

  useEffect(() => {
    // Opening the picker is the "pull the lever" moment — start right away.
    spin();
    const pending = timers.current;
    return () => pending.forEach((t) => window.clearTimeout(t));
  }, [spin]);

  useEffect(() => {
    if (result) playRef.current?.focus();
  }, [result]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const game = result ?? shown;
  if (!game) return null;
  const genre = game.genres?.[0] ? GENRE_META[game.genres[0]] : undefined;
  const spinning = !result;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="random-game-title"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <style>{`
        @keyframes rgp-pop { 0% { transform: scale(.82); } 55% { transform: scale(1.06); } 100% { transform: scale(1); } }
        @keyframes rgp-burst { 0% { opacity: .9; transform: scale(.2); } 100% { opacity: 0; transform: scale(2.4); } }
        @keyframes rgp-fly { 0% { opacity: 1; transform: translate(0,0) rotate(0); } 100% { opacity: 0; transform: translate(var(--dx), var(--dy)) rotate(var(--rot)); } }
        @keyframes rgp-shake { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
        @media (prefers-reduced-motion: reduce) { .rgp-anim { animation: none !important; } }
      `}</style>
      <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-amber-300/30 bg-neutral-950 p-5 text-center shadow-[0_30px_80px_-20px_rgba(245,158,11,0.45)] light:border-amber-300 light:bg-white">
        <p id="random-game-title" className="text-xs font-bold tracking-[0.2em] text-amber-300 light:text-amber-700">
          {spinning ? "🎲 두구두구…" : "🎲 오늘의 게임은!"}
          {label ? ` · ${label}` : ""}
        </p>

        <div className="relative mx-auto mt-4 w-44">
          {result && (
            <>
              <span
                key={`burst-${spinKey}`}
                aria-hidden
                className="rgp-anim pointer-events-none absolute inset-0 m-auto h-40 w-40 rounded-full bg-amber-300/40 blur-xl"
                style={{ animation: "rgp-burst 700ms ease-out forwards" }}
              />
              {CONFETTI.map((c, i) => {
                const angle = (i / CONFETTI.length) * Math.PI * 2;
                return (
                  <span
                    key={`c-${spinKey}-${i}`}
                    aria-hidden
                    className="rgp-anim pointer-events-none absolute top-1/2 left-1/2 text-xl"
                    style={
                      {
                        "--dx": `${Math.cos(angle) * 150}px`,
                        "--dy": `${Math.sin(angle) * 150 - 30}px`,
                        "--rot": `${(i % 2 ? 1 : -1) * 220}deg`,
                        animation: `rgp-fly 900ms cubic-bezier(.2,.7,.3,1) ${i * 18}ms forwards`,
                      } as React.CSSProperties
                    }
                  >
                    {c}
                  </span>
                );
              })}
            </>
          )}
          <div
            key={result ? `r-${spinKey}` : "spin"}
            className={`rgp-anim relative overflow-hidden rounded-2xl ring-2 ${result ? "ring-amber-300 shadow-[0_0_40px_rgba(251,191,36,0.55)]" : "ring-white/15"}`}
            style={{ animation: result ? "rgp-pop 480ms cubic-bezier(.2,.9,.3,1.3)" : "rgp-shake 120ms linear infinite" }}
          >
            <Art game={game} className={`aspect-[3/4] w-full transition-[filter] duration-150 ${spinning ? "blur-[1.5px] saturate-150" : ""}`} />
          </div>
        </div>

        <div aria-live="polite" className="mt-4 min-h-[5.5rem]">
          <h2 className="font-display text-2xl font-bold text-white break-keep light:text-slate-900">{game.name}</h2>
          {result && (
            <>
              <p className="mt-1 text-sm text-white/70 break-keep light:text-slate-600">{getPosterTagline(game)}</p>
              {label && range && groupFitWeight(game, range) >= 5 ? (
                <p className="mt-2 inline-block rounded-full bg-emerald-400/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 light:bg-emerald-50 light:text-emerald-700">
                  💯 {label}에 딱 맞춘 게임
                </p>
              ) : label && sweetSpotHits(game.id, range) ? (
                <p className="mt-2 inline-block rounded-full bg-sky-400/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-300 light:bg-sky-50 light:text-sky-700">
                  👍 {label}으로 하면 특히 재밌어요
                </p>
              ) : null}
              <p className="mt-2 text-xs font-semibold text-amber-300 light:text-amber-700">
                {genre ? `${genre.emoji} ${genre.label} · ` : ""}
                {players(game)} · {minutes(game)}
              </p>
            </>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <button
            ref={playRef}
            type="button"
            disabled={spinning}
            onClick={() => {
              if (!result) return;
              playUiSound("open");
              router.push(`/games/${result.id}`);
            }}
            className="min-h-12 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 text-base font-bold text-neutral-950 shadow-[0_6px_18px_-6px_rgba(245,158,11,0.7)] transition active:scale-95 disabled:opacity-40"
          >
            ▶ 이 게임 할래요
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={spinning}
              onClick={spin}
              className="min-h-11 flex-1 rounded-full border border-amber-300/40 text-sm font-semibold text-amber-100 transition active:scale-95 disabled:opacity-40 light:text-amber-900"
            >
              🎲 다시 뽑기
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 flex-1 rounded-full border border-white/15 text-sm font-semibold text-white/70 transition active:scale-95 light:border-slate-300 light:text-slate-600"
            >
              그만둘래요
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
