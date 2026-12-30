/**
 * 밤낚시 대물 대회 — what happens under one cast (rulebook §4, §5).
 * `planBites` rolls it once when the float lands; `floatPose` draws it. The
 * float's motion is the only tell, so both live here and share the numbers.
 */

import { seededRng } from "@/lib/rng";
import { BAITS, BASE_WEIGHT, SPECIES, ZONE_TASTE, type BaitId, type SpeciesId, type Zone } from "./data";

export interface Bite {
  /** ms after the float landed: the real take starts. */
  at: number;
  /** 예신: small dips this long before it. Striking in here is too early. */
  lead: number;
  window: number;
  species: SpeciesId;
  mm: number;
}

/** The float has settled and been looked at before anything touches it. */
const SETTLE_MS = 1400;

export interface PlanContext {
  zone: Zone;
  bait: BaitId;
  /** Landed on a school (bubbles) / on the lord. */
  school: boolean;
  lord: boolean;
  dawn: boolean;
  /** Bites can't start before this (a re-rolled line). */
  after?: number;
}

export function rollFish(species: SpeciesId, u: number, curve: number): number {
  const s = SPECIES[species];
  return Math.round(s.min + (s.max - s.min) * Math.pow(u, curve));
}

export function planBites(seed: number, c: PlanContext): Bite[] {
  const rng = seededRng(seed);
  const bait = BAITS[c.bait];
  const out: Bite[] = [];
  const speed = bait.wait * (c.school ? 0.42 : 1) * (c.dawn ? 0.82 : 1);
  let t = (c.after ?? 0) + Math.round((c.lord ? 3200 + rng() * 3600 : (7200 + rng() * 5600) * speed));
  if (!c.lord) {
    const fry = bait.fry * (c.school ? 0.5 : 1);
    for (let i = 0; i < 2 && rng() < fry; i++) {
      out.push({ at: Math.round(t * (i === 0 ? 0.55 : 0.85)) + (c.after ? Math.round(c.after * (i === 0 ? 0.45 : 0.15)) : 0), lead: 0, window: SPECIES.minnow.window, species: "minnow", mm: rollFish("minnow", rng(), 1) });
      t += 900;
    }
    // small fry never overlap each other or the real thing
    if (out.length > 0) out[0].at = Math.max(out[0].at, (c.after ?? 0) + SETTLE_MS);
    for (let i = 1; i < out.length; i++) out[i].at = Math.max(out[i].at, out[i - 1].at + 1900);
    if (out.length > 0) t = Math.max(t, out[out.length - 1].at + 4600);
  }
  let species: SpeciesId = "lord";
  if (!c.lord) {
    const ids = Object.keys(BASE_WEIGHT) as SpeciesId[];
    const w = ids.map((id) => (BASE_WEIGHT[id] ?? 0) * (bait.taste[id] ?? 1) * (ZONE_TASTE[c.zone][id] ?? 1) * (id === "boot" && c.school ? 0 : 1));
    let r = rng() * w.reduce((a, b) => a + b, 0);
    species = ids[ids.length - 1];
    for (let i = 0; i < ids.length; i++) {
      r -= w[i];
      if (r < 0) {
        species = ids[i];
        break;
      }
    }
  }
  const curve = 2.7 * bait.size * (c.school ? 0.68 : 1) * (c.dawn ? 0.78 : 1);
  const lead = species === "snakehead" ? 0 : species === "lord" ? 1800 : Math.round(900 + rng() * 1500);
  t = Math.max(t, (c.after ?? 0) + SETTLE_MS + lead);
  out.push({ at: Math.round(t), lead, window: SPECIES[species].window, species, mm: rollFish(species, rng(), c.lord ? 1 : curve) });
  return out;
}

export type StrikeCall = { kind: "hook"; bite: Bite; perfect: boolean } | { kind: "early" | "blank"; bite: Bite | null };
/** A little forgiveness after the float has stopped moving. */
export const LATE_MS = 160;

export function judgeStrike(bites: readonly Bite[], ms: number): StrikeCall {
  for (const b of bites) {
    if (ms >= b.at && ms <= b.at + b.window + LATE_MS) {
      const k = (ms - b.at) / b.window;
      return { kind: "hook", bite: b, perfect: k >= 0.2 && k <= 0.68 };
    }
    if (ms >= b.at - b.lead && ms < b.at) return { kind: "early", bite: b };
  }
  return { kind: "blank", bite: null };
}
/** After this the hook is bare. */
export const bitesOver = (bites: readonly Bite[]) => {
  const b = bites[bites.length - 1];
  return b.at + b.window + LATE_MS;
};

export interface FloatPose {
  /** Height over its resting line; −1 = right under. */
  y: number;
  /** Lean in radians, and drift sideways. */
  tilt: number;
  dx: number;
  /** 0..1 how much the water around it moves. */
  stir: number;
  phase: "calm" | "lead" | "take" | "bare";
}

const smooth = (k: number) => {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
};

export function floatPose(bites: readonly Bite[], ms: number): FloatPose {
  const bob = Math.sin(ms / 620) * 0.03;
  const calm: FloatPose = { y: bob, tilt: Math.sin(ms / 900) * 0.04, dx: 0, stir: 0, phase: "calm" };
  if (ms > bitesOver(bites)) return { ...calm, y: 0.16 + bob, phase: "bare" };
  for (const b of bites) {
    if (ms >= b.at - b.lead && ms < b.at) {
      const u = (ms - b.at + b.lead) / b.lead;
      const heavy = b.species === "lord" ? 1.6 : 1;
      const dip = Math.max(0, Math.sin(u * Math.PI * (b.species === "carp" ? 4 : 6)));
      return { y: -0.13 * heavy * dip + bob, tilt: 0.1 * dip, dx: 0, stir: 0.25 * dip * heavy, phase: "lead" };
    }
    if (ms >= b.at && ms <= b.at + b.window + LATE_MS) {
      const u = (ms - b.at) / b.window;
      const p: FloatPose = { y: 0, tilt: 0, dx: 0, stir: 0.6, phase: "take" };
      switch (b.species) {
        case "minnow":
          return { ...p, y: -0.09 + Math.sin(ms / 21) * 0.08, tilt: Math.sin(ms / 17) * 0.18, stir: 0.2 };
        case "crucian":
          return { ...p, y: 0.62 * smooth(u * 1.6), tilt: 0.04 * Math.sin(ms / 90), stir: 0.3 };
        case "carp":
          return { ...p, y: -1.15 * smooth(u * 2.2), tilt: 0.1 };
        case "catfish":
          return { ...p, y: -0.32 * smooth(u * 2), tilt: 0.75 * smooth(u * 2.4), dx: 1.35 * smooth(u * 1.1) };
        case "eel":
          return { ...p, y: -0.2 * smooth(u * 2) + Math.sin(ms / 28) * 0.03, tilt: 1.15 * smooth(u * 1.8) + Math.sin(ms / 34) * 0.06, dx: 0.25 * u, stir: 0.35 };
        case "snakehead":
          return { ...p, y: -1.3 * smooth(u * 7), tilt: 0.2, stir: 1 };
        case "boot":
          return { ...p, y: -0.46 * smooth(u * 1.3), tilt: 0.03, stir: 0.05 };
        case "lord":
          return { ...p, y: u < 0.35 ? 0.5 * smooth(u / 0.3) : 0.5 - 1.9 * smooth((u - 0.35) / 0.3), stir: 1 };
      }
    }
  }
  return calm;
}
