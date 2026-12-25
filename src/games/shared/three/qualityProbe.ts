import { addAfterEffect, addEffect } from "@react-three/fiber";
import { PROBE, activeTier, judgeWindow, median, readVerdict, recordVerdict, type Tier } from "./qualityVerdict";

/**
 * Times every frame of the shared render loop (all `useFrame` callbacks + the render itself,
 * from R3F's global before/after effects) and records the device's detail verdict once two
 * windows in a row agree — see qualityVerdict.ts for why nothing switches mid-game.
 * Started by `fastShaders`, so every 3D canvas runs it; each new canvas re-arms the settle delay.
 */
let started = false;
let armedAt = 0;
let decided = false;
let works: number[] = [];
let intervals: number[] = [];
let windowStart = 0;
let streak: { tier: Tier | null; count: number } = { tier: null, count: 0 };

function resetWindow(now: number) {
  works = [];
  intervals = [];
  windowStart = now;
}

export function startQualityProbe() {
  if (typeof window === "undefined") return;
  const now = performance.now();
  armedAt = now + PROBE.settleMs;
  decided = false;
  streak = { tier: null, count: 0 };
  resetWindow(armedAt);
  if (started) return;
  started = true;
  let frameStart = 0;
  let lastStart = 0;
  addEffect(() => {
    frameStart = performance.now();
  });
  addAfterEffect(() => {
    const end = performance.now();
    const interval = lastStart ? frameStart - lastStart : 0;
    lastStart = frameStart;
    // hidden tab / paused loop gaps and opening stalls are not the device's steady pace
    if (decided || end < armedAt || !interval || interval > 250 || document.visibilityState !== "visible") return;
    const tier = activeTier();
    if (!tier) return;
    works.push(end - frameStart);
    intervals.push(interval);
    if (end - windowStart < PROBE.windowMs) return;
    const work = median(works);
    const gap = median(intervals);
    const says = works.length >= 20 ? judgeWindow(tier, work, gap) : null;
    resetWindow(end);
    streak = says && says === streak.tier ? { tier: says, count: streak.count + 1 } : { tier: says, count: says ? 1 : 0 };
    if (streak.tier && streak.count >= 2) {
      decided = true;
      if (readVerdict() !== streak.tier) recordVerdict(streak.tier, { workMs: work, intervalMs: gap });
    }
  });
}
