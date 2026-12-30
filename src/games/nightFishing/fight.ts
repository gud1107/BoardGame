/**
 * 밤낚시 대물 대회 — the fight between a hand and a fish (rulebook §6).
 *
 * Runs only on the device of the angler who hooked it (bots: on the driver);
 * the outcome goes out as an action. Rolled from a seed so a bot's fight can
 * be worked out in advance and shown while it "happens".
 */

import { seededRng } from "@/lib/rng";
import { SPECIES, type SpeciesId } from "./data";

export type FishMood = "run" | "rest" | "jump";
export type Outcome = "land" | "snap" | "slip";
export interface Hands {
  reel: boolean;
  /** −1 rod to the left … +1 to the right. */
  lean: number;
}
export interface Hooked {
  species: SpeciesId;
  mm: number;
  perfect: boolean;
  /** 0..1 already tired (the lord after somebody else's try). */
  wear: number;
  /** Distance from the seat, m. */
  dist: number;
}

export const NET_DIST = 1.7;
/** Tension over 1 for this long and the line goes. */
export const SNAP_S = 0.32;
export const SLIP_S = 1.9;
/** Line left on the reel beyond where the fish was hooked. */
export const SPARE_LINE = 9;
export const SAFE_LOW = 0.38;
export const SAFE_HIGH = 0.82;
export const DT = 1 / 60;
export const MAX_FIGHT_S = 70;

export const pullOf = (species: SpeciesId, mm: number) => {
  const s = SPECIES[species];
  const k = s.max > s.min ? (mm - s.min) / (s.max - s.min) : 0;
  return s.pull[0] + (s.pull[1] - s.pull[0]) * Math.max(0, Math.min(1, k));
};

export class Fight {
  dist: number;
  tension = 0.3;
  /** 1 fresh → 0 worn out. */
  stamina: number;
  /** A stunned moment first, so nobody loses a fish before seeing the gauge. */
  mood: FishMood = "rest";
  /** Which way it is running, seen from the angler: −1 left, 1 right. */
  dir: -1 | 1;
  /** −1..1: how far off the straight line it is. */
  side = 0;
  time = 0;
  outcome: Outcome | null = null;
  /** The last burst right in front of the net. */
  lastDash = false;
  readonly pull: number;
  private left = 0;
  private over = 0;
  private slack = 0;
  private dashed = false;
  private readonly rng: () => number;
  private readonly stay: number;
  private readonly far: number;

  constructor(
    readonly fish: Hooked,
    seed: number,
  ) {
    this.rng = seededRng(seed);
    this.pull = pullOf(fish.species, fish.mm);
    this.dist = fish.dist;
    this.far = fish.dist + SPARE_LINE;
    this.stamina = Math.max(0.35, 1 - fish.wear - (fish.perfect ? 0.18 : 0));
    // seconds of good tension it takes to tire it out
    this.stay = fish.species === "lord" ? 30 : fish.species === "boot" ? 2 : 1 + this.pull * 15;
    this.dir = this.rng() < 0.5 ? -1 : 1;
    this.left = 1 + this.rng() * 0.5;
  }

  /** How close the line is to breaking / the hook to falling out, 0..1. */
  get danger() {
    return Math.min(1, this.over / SNAP_S);
  }
  get loose() {
    return Math.min(1, this.slack / SLIP_S);
  }
  /** Rod against the run: 1 right, −1 wrong, 0 neither. */
  leanCall(lean: number): -1 | 0 | 1 {
    if (this.mood !== "run" || this.fish.species === "boot") return 0;
    return lean * this.dir < -0.35 ? 1 : lean * this.dir > 0.35 ? -1 : 0;
  }

  private nextMood() {
    const s = SPECIES[this.fish.species];
    if (this.fish.species === "boot") {
      this.mood = "rest";
      this.left = 9;
      return;
    }
    if (this.mood === "rest") {
      this.mood = this.rng() < s.jumpy ? "jump" : "run";
      this.left = this.mood === "jump" ? 1.05 : 1.2 + this.rng() * 1.3 * (0.4 + 0.6 * this.stamina);
      if (this.rng() < 0.35 + s.agile * 0.5) this.dir = this.dir === 1 ? -1 : 1;
    } else if (this.mood === "run" && this.rng() < s.agile * 0.5) {
      this.dir = this.dir === 1 ? -1 : 1;
      this.left = 0.8 + this.rng() * 0.9;
    } else {
      this.mood = "rest";
      this.left = 1 + this.rng() * 1.1 + (1 - this.stamina) * 1.3;
    }
  }

  step(h: Hands): void {
    if (this.outcome) return;
    this.time += DT;
    this.left -= DT;
    if (this.left <= 0) {
      this.lastDash = false;
      this.nextMood();
    }
    const call = this.leanCall(h.lean);
    const fresh = 0.36 + 0.64 * this.stamina;
    const heat = this.mood === "run" ? 1 : this.mood === "jump" ? 0.9 : 0.36;
    const f = this.pull * heat * fresh * (this.lastDash ? 1.12 : 1) * (call === 1 ? 0.64 : call === -1 ? 1.3 : 1 + 0.2 * Math.abs(this.side));
    // jumping: a tight line flings the hook, an open hand rides it out
    const want = h.reel ? 0.3 + f * (this.mood === "jump" ? 1.5 : 1.12) : f * 0.5 + 0.03;
    this.tension += (want - this.tension) * Math.min(1, DT * (h.reel ? 4.6 : 6));
    // a fresh fish barely gives an inch
    const tired = 0.42 + 0.58 * (1 - this.stamina * Math.min(1, this.pull * 1.3));
    const go = h.reel ? -2.7 * tired * (1 - Math.min(0.94, f * 0.85)) : f * (this.mood === "run" ? 3 : 0.8);
    this.dist = Math.max(0, this.dist + go * DT);
    const want2 = this.mood === "run" ? this.dir * (call === 1 ? 0.35 : 1) : 0;
    this.side += (want2 - this.side) * DT * 1.1;

    const good = this.tension >= SAFE_LOW && this.tension <= SAFE_HIGH + 0.1;
    this.stamina = Math.max(0, this.stamina - (DT / this.stay) * ((good ? 1 : 0.35) + (call === 1 ? 0.45 : 0)));

    if (this.tension >= 1) this.over += DT;
    else this.over = Math.max(0, this.over - DT * 1.6);
    const limp = this.tension < 0.11 && this.fish.species !== "boot";
    this.slack = limp ? this.slack + DT : Math.max(0, this.slack - DT * 2);

    if (this.over >= SNAP_S || this.dist >= this.far) this.outcome = "snap";
    else if (this.slack >= SLIP_S) this.outcome = "slip";
    else if (this.dist <= NET_DIST) {
      // anything strong gives one last burst when it sees the net
      if ((!this.dashed || this.stamina > 0.42) && !this.lastDash && this.pull > 0.42 && this.fish.species !== "boot") {
        this.dashed = true;
        this.lastDash = true;
        this.mood = "run";
        this.dir = this.dir === 1 ? -1 : 1;
        this.left = 1.3 + this.pull * 0.7;
        this.stamina = Math.min(1, this.stamina + 0.08);
        this.dist = NET_DIST + 0.05;
      } else if (!this.lastDash) this.outcome = "land";
      else this.dist = NET_DIST;
    }
    if (!this.outcome && this.time >= MAX_FIGHT_S) this.outcome = "slip";
  }
}

/** A hand that isn't a person's: how fast it reacts and how greedy it reels. */
export interface HandSkill {
  /** Seconds before it notices a change of mood. */
  react: number;
  /** Chance that it leans the right way. */
  lean: number;
  /** Lets go above this tension, reels again below `ease`. */
  limit: number;
  ease: number;
  /** Seconds the eye is behind the gauge. */
  lag: number;
  /** Chance to keep winding through a whole run. */
  greed: number;
}

export interface FightTrack {
  outcome: Outcome;
  ms: number;
  stamina: number;
  /** Every 100 ms: distance, side, tension, jumping. */
  samples: { d: number; side: number; tension: number; jump: boolean }[];
}

export function autoFight(fish: Hooked, seed: number, skill: HandSkill): FightTrack {
  const f = new Fight(fish, seed);
  const rng = seededRng(seed ^ 0x5f3759df);
  const samples: FightTrack["samples"] = [];
  let seen: { mood: FishMood; dir: number } = { mood: "rest", dir: 0 };
  let changedAt = 0;
  let now = `${f.mood}${f.dir}`;
  let lean = 0;
  let reel = false;
  let greedy = false;
  const past: number[] = [];
  const behind = Math.max(1, Math.round(skill.lag * 60));
  for (let i = 0; !f.outcome && i < MAX_FIGHT_S * 60 + 5; i++) {
    const key = `${f.mood}${f.dir}`;
    if (key !== now) {
      now = key;
      changedAt = f.time;
    }
    if (f.time - changedAt >= skill.react && (seen.mood !== f.mood || seen.dir !== f.dir)) {
      seen = { mood: f.mood, dir: f.dir };
      greedy = f.mood !== "rest" && rng() < skill.greed;
      lean = f.mood === "run" ? (rng() < skill.lean ? -f.dir : rng() < 0.4 ? f.dir : 0) : 0;
    }
    past.push(f.tension);
    const felt = past[Math.max(0, past.length - behind)];
    if (greedy) reel = true;
    else if (seen.mood === "jump") reel = false;
    else if (felt > skill.limit) reel = false;
    else if (felt < skill.ease) reel = true;
    f.step({ reel, lean });
    if (i % 6 === 0) samples.push({ d: f.dist, side: f.side, tension: f.tension, jump: f.mood === "jump" });
  }
  return { outcome: f.outcome ?? "slip", ms: Math.round(f.time * 1000), stamina: f.stamina, samples };
}
