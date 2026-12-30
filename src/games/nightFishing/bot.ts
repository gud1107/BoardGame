/**
 * 밤낚시 대물 대회 — AI anglers (Lv.1–10, rulebook §10).
 *
 * Every choice is a pure function of the state, the seat, its level and the
 * clock, so whichever client drives the bots can take over mid-cast.
 */

import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { seededRng } from "@/lib/rng";
import { bitesOver } from "./bite";
import { clampToLake, dist, seatPos, type BaitId, type Pt } from "./data";
import { canFlash, isDawn, lineSeed, lordOut, schoolsAt, totalOf, type EngineAction, type FishingState, type Seat } from "./engine";
import { autoFight, type FightTrack, type HandSkill } from "./fight";

/** 0 (Lv.1) … 1 (Lv.10). */
const skillOf = (level: number) => (Math.max(1, Math.min(10, level)) - 1) / 9;

export function handOf(level: number): HandSkill {
  const k = skillOf(level);
  return { react: 0.8 - 0.52 * k, lean: 0.25 + 0.68 * k, limit: 0.92 - 0.1 * k, ease: 0.45 + 0.17 * k, lag: 0.36 - 0.24 * k, greed: 0.34 * (1 - k) * (1 - k) + 0.02 };
}

export const fishDist = (s: FishingState, seat: Seat, p: Pt) => dist(seatPos(seat, s.playerCount), p);

// one fight is asked about many times a second; a line object is never changed in place
const tracks = new WeakMap<object, { level: number; track: FightTrack }>();
/** The whole fight, worked out from the moment it was hooked. */
export function botFight(s: FishingState, seat: Seat, level: number): FightTrack | null {
  const l = s.lines[seat];
  if (l.phase !== "fight") return null;
  const known = tracks.get(l);
  if (known && known.level === level) return known.track;
  const track = autoFight({ species: l.species, mm: l.mm, perfect: l.perfect, wear: l.wear, dist: fishDist(s, seat, l) }, lineSeed(s, seat, s.casts[seat], 3), handOf(level));
  tracks.set(l, { level, track });
  return track;
}

function whereTo(s: FishingState, seat: Seat, k: number, t: number, rng: () => number): { p: Pt; bait: BaitId } {
  const late = isDawn(s, t);
  const miss = 2.6 - 2.1 * k;
  const near = (p: Pt) => clampToLake({ x: p.x + (rng() - 0.5) * miss * 1.6, z: p.z + (rng() - 0.5) * miss * 1.6 });
  const patient: BaitId = late || rng() < 0.3 + 0.4 * k ? "shrimp" : rng() < 0.5 ? "worm" : "paste";
  if (lordOut(s, t) && s.lord.until - t > 9000 && rng() < 0.45 + 0.5 * k) return { p: near(s.lord), bait: "shrimp" };
  const open = schoolsAt(s, t).filter((o) => o.until - t > 7000);
  if (open.length > 0 && rng() < 0.4 + 0.55 * k) {
    const here = seatPos(seat, s.playerCount);
    open.sort((a, b) => b.stock - a.stock || dist(a, here) - dist(b, here));
    return { p: near(open[rng() < 0.7 ? 0 : open.length - 1]), bait: k > 0.5 ? "shrimp" : patient };
  }
  if (rng() < 0.3 + 0.3 * k) return rng() < 0.5 ? { p: near(s.lilies[Math.floor(rng() * 3)]), bait: "shrimp" } : { p: near({ x: 0, z: 0 }), bait: rng() < 0.6 ? "paste" : "worm" };
  return { p: clampToLake({ x: (rng() * 2 - 1) * 9, z: (rng() * 2 - 1) * 9 }), bait: patient };
}

/** What this bot wants to do at `t`, or null to keep waiting. */
export function botAct(s: FishingState, seat: Seat, level: BotLevel, t: number): EngineAction | null {
  if (s.phase !== "night" || t < 0) return null;
  const k = skillOf(level);
  const cast = s.casts[seat];
  const l = s.lines[seat];
  if (l.phase === "idle") {
    if (t >= s.length) return null;
    const rng = seededRng(lineSeed(s, seat, cast, 5));
    if (t < l.since + 1500 + (1 - k) * 1700 + rng() * 1400) return null;
    const { p, bait } = whereTo(s, seat, k, t, rng);
    return { type: "cast", seat, cast: cast + 1, t, x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, bait };
  }
  if (l.phase === "wait") {
    if (t >= s.length) return null;
    const ms = t - l.at;
    const rng = seededRng(lineSeed(s, seat, cast, 7) ^ l.bites[l.bites.length - 1].at);
    const strike = (at: number): EngineAction => ({ type: "strike", seat, cast, t, ms: Math.round(at) });
    for (const b of l.bites) {
      const fooled = rng();
      const slow = rng();
      const jumpy = rng();
      if (b.species === "minnow") {
        if (fooled < 0.42 * (1 - k) * (1 - k) && ms >= b.at + 450) return strike(b.at + 450);
        continue;
      }
      if (b.lead > 0 && jumpy < 0.2 * (1 - k) && ms >= b.at - b.lead * 0.4) return strike(b.at - b.lead * 0.4);
      if (slow < 0.24 * (1 - k)) continue; // not looking
      const react = 0.62 - 0.36 * k + (slow - 0.5) * (0.5 - 0.42 * k);
      const at = b.at + Math.max(180, b.window * Math.max(0.16, react));
      if (ms >= at) return strike(Math.min(at, b.at + b.window));
    }
    if (ms > bitesOver(l.bites) + 700 + (1 - k) * 2500) return strike(ms);
    // 🔦 at whoever is ahead, once, somewhere in the second half
    if (s.flashes[seat] > 0 && level >= 3 && t > s.length * (0.4 + 0.35 * (seat / s.playerCount))) {
      const ahead = Array.from({ length: s.playerCount }, (_, i) => i)
        .filter((i) => i !== seat && totalOf(s, i) > totalOf(s, seat) && canFlash(s, seat, i, t))
        .sort((a, b) => totalOf(s, b) - totalOf(s, a))[0];
      if (ahead !== undefined) return { type: "flash", seat, target: ahead, t };
    }
    return null;
  }
  const track = botFight(s, seat, level);
  if (track && t - l.at >= track.ms + 300) return { type: "fight", seat, cast, t, outcome: track.outcome, tired: Math.round((1 - track.stamina) * 100) / 100 };
  return null;
}
