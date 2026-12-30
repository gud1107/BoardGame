/**
 * 밤낚시 대물 대회 — my own hands (rulebook §8). Lives outside React: the
 * board steps it every frame, the stages read it, and only a finished cast,
 * strike or fight becomes an action.
 */

import { bitesOver, floatPose, judgeStrike, type FloatPose } from "./bite";
import { AIM_MAX, castSpot, seatPos, type BaitId, type Pt } from "./data";
import { fishDist } from "./bot";
import { lineSeed, type EngineAction, type FishingState, type Line, type Seat } from "./engine";
import { DT, Fight } from "./fight";

/** What the fingers are doing right now (buttons and keys write here). */
export const hands = { left: false, right: false, main: false };
export function setHands(next: Partial<typeof hands>) {
  Object.assign(hands, next);
}
export const leanOf = () => (hands.right ? 1 : 0) - (hands.left ? 1 : 0);

export type Mode = "watch" | "idle" | "charge" | "fly" | "wait" | "bare" | "struck" | "fight" | "over";
export const FLY_MS = 750;
const CHARGE_S = 1.35;
const ECHO_MS = 3500;

export type AnglerEvent =
  | { kind: "cast"; power: number }
  | { kind: "splash" }
  | { kind: "strike"; call: "hook" | "early" | "blank"; perfect: boolean }
  | { kind: "hooked" }
  | { kind: "mood" }
  | { kind: "dash" }
  | { kind: "end"; outcome: "land" | "snap" | "slip" };

export interface LiveFight {
  cast: number;
  d: number;
  side: number;
  tension: number;
  jump: boolean;
  at: number;
}

/** Where a fish on the line is, seen from its angler. */
export function fishPoint(seat: Seat, count: number, hook: Pt, d: number, side: number): Pt {
  const s = seatPos(seat, count);
  const a = Math.atan2(hook.x - s.x, hook.z - s.z) - side * 0.34;
  // drawn short of the deck: a big one would swim under the boards on its way to the net
  const out = d < 5 ? 3.4 + (Math.max(0, d - 1.7) / 3.3) * 1.6 : d;
  return { x: s.x + Math.sin(a) * out, z: s.z + Math.cos(a) * out };
}

export class Angler {
  mode: Mode = "watch";
  aim = 0;
  power = 0;
  target: Pt | null = null;
  bait: BaitId = "worm";
  fight: Fight | null = null;
  pose: FloatPose = { y: 0, tilt: 0, dx: 0, stir: 0, phase: "calm" };
  /** The clock when my float left the rod. */
  castAt = 0;
  /** 0..1 recoil of a strike, for the rod. */
  jerk = 0;
  private up = false;
  private held = false;
  private splashed = false;
  private sent: { cast: number; at: number; kind: "cast" | "strike" | "fight" } | null = null;
  private fightCast = -1;
  private carry = 0;
  private mood = "";
  private dash = false;

  setBait(b: BaitId) {
    this.bait = b;
  }

  /** A fresh game or another seat. */
  reset() {
    this.mode = "watch";
    this.aim = this.power = this.jerk = 0;
    this.target = null;
    this.fight = null;
    this.sent = null;
    this.fightCast = -1;
  }

  step(s: FishingState, seat: Seat, t: number, dtRaw: number, act: (a: EngineAction) => void, emit: (e: AnglerEvent) => void): void {
    const dt = Math.min(dtRaw, 0.1);
    this.jerk = Math.max(0, this.jerk - dt * 2.6);
    const pressed = hands.main && !this.held;
    const released = !hands.main && this.held;
    this.held = hands.main;
    if (seat < 0 || seat >= s.playerCount) {
      this.mode = "watch";
      return;
    }
    const l = s.lines[seat];
    const cast = s.casts[seat];
    if (this.sent && t - this.sent.at > ECHO_MS) this.sent = null; // lost on the way: try again
    if (s.phase === "ended" || (t >= s.length && l.phase !== "fight")) {
      this.mode = "over";
      this.fight = null;
      this.target = null;
      return;
    }
    if (l.phase !== "fight") {
      this.fight = null;
      this.fightCast = -1;
    }
    if (l.phase === "idle") this.idle(s, seat, cast, t, dt, pressed, released, act, emit);
    else if (l.phase === "wait") this.wait(l, seat, cast, t, pressed, act, emit);
    else this.play(s, l, seat, cast, t, dt, act, emit);
  }

  private idle(s: FishingState, seat: Seat, cast: number, t: number, dt: number, pressed: boolean, released: boolean, act: (a: EngineAction) => void, emit: (e: AnglerEvent) => void) {
    if (this.sent?.kind === "cast" && this.sent.cast === cast + 1) {
      this.mode = "fly";
      this.splash(t, emit);
      return;
    }
    if (this.mode !== "charge") this.mode = "idle";
    this.aim = Math.max(-AIM_MAX, Math.min(AIM_MAX, this.aim + leanOf() * dt * (this.mode === "charge" ? 0.45 : 0.85)));
    if (pressed && t >= 0) {
      this.mode = "charge";
      this.power = 0;
      this.up = true;
    }
    if (this.mode === "charge") {
      this.power += ((this.up ? 1 : -1) * dt) / CHARGE_S;
      if (this.power >= 1) this.up = false;
      if (this.power <= 0) this.up = true;
      this.power = Math.max(0, Math.min(1, this.power));
    }
    this.target = castSpot(seat, s.playerCount, this.aim, this.mode === "charge" ? this.power : 0.5);
    if (released && this.mode === "charge") {
      const p = castSpot(seat, s.playerCount, this.aim, this.power);
      this.mode = "fly";
      this.castAt = t;
      this.splashed = false;
      this.target = p;
      this.sent = { cast: cast + 1, at: t, kind: "cast" };
      act({ type: "cast", seat, cast: cast + 1, t: Math.round(t), x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, bait: this.bait });
      emit({ kind: "cast", power: this.power });
    }
  }

  private splash(t: number, emit: (e: AnglerEvent) => void) {
    if (this.splashed || t - this.castAt < FLY_MS) return;
    this.splashed = true;
    emit({ kind: "splash" });
  }

  private wait(l: Extract<Line, { phase: "wait" }>, seat: Seat, cast: number, t: number, pressed: boolean, act: (a: EngineAction) => void, emit: (e: AnglerEvent) => void) {
    const ms = t - l.at;
    this.castAt = l.at;
    this.target = { x: l.x, z: l.z };
    this.pose = floatPose(l.bites, ms);
    if (ms < FLY_MS) {
      this.mode = "fly";
      return;
    }
    this.splash(t, emit);
    if (this.sent?.kind === "strike" && this.sent.cast === cast) {
      this.mode = "struck";
      return;
    }
    this.mode = ms > bitesOver(l.bites) ? "bare" : "wait";
    if (!pressed) return;
    const call = judgeStrike(l.bites, ms);
    this.jerk = 1;
    this.mode = "struck";
    this.sent = { cast, at: t, kind: "strike" };
    act({ type: "strike", seat, cast, t: Math.round(t), ms: Math.round(ms) });
    emit({ kind: "strike", call: call.kind, perfect: call.kind === "hook" && call.perfect });
  }

  private play(s: FishingState, l: Extract<Line, { phase: "fight" }>, seat: Seat, cast: number, t: number, dt: number, act: (a: EngineAction) => void, emit: (e: AnglerEvent) => void) {
    this.mode = "fight";
    this.target = { x: l.x, z: l.z };
    if (!this.fight || this.fightCast !== cast) {
      this.fight = new Fight({ species: l.species, mm: l.mm, perfect: l.perfect, wear: l.wear, dist: fishDist(s, seat, l) }, lineSeed(s, seat, cast, 3));
      this.fightCast = cast;
      this.carry = 0;
      this.mood = "";
      this.dash = false;
      emit({ kind: "hooked" });
    }
    const f = this.fight;
    this.carry += dt;
    while (this.carry >= DT && !f.outcome) {
      this.carry -= DT;
      f.step({ reel: hands.main, lean: leanOf() });
    }
    const mood = `${f.mood}${f.mood === "run" ? f.dir : ""}`;
    if (mood !== this.mood) {
      this.mood = mood;
      emit({ kind: "mood" });
    }
    if (f.lastDash !== this.dash) {
      this.dash = f.lastDash;
      if (this.dash) emit({ kind: "dash" });
    }
    if (f.outcome && !(this.sent?.kind === "fight" && this.sent.cast === cast)) {
      const first = this.sent?.kind !== "fight";
      this.sent = { cast, at: t, kind: "fight" };
      act({ type: "fight", seat, cast, t: Math.round(t), outcome: f.outcome, tired: Math.round((1 - f.stamina) * 100) / 100 });
      if (first) emit({ kind: "end", outcome: f.outcome });
    }
  }
}

/* ── everybody's line, for drawing ── */

export interface RodView {
  phase: "idle" | "fly" | "wait" | "fight";
  /** Float or fish. */
  p: Pt;
  /** 0..1 of the throw. */
  fly: number;
  pose: FloatPose;
  tension: number;
  jump: boolean;
}
const STILL: FloatPose = { y: 0, tilt: 0, dx: 0, stir: 0, phase: "calm" };

export function rodView(s: FishingState, seat: Seat, t: number, live: LiveFight | null, me: Angler | null): RodView {
  const l = s.lines[seat];
  if (me && me.mode === "fly" && me.target) return { phase: "fly", p: me.target, fly: Math.min(1, (t - me.castAt) / FLY_MS), pose: STILL, tension: 0.1, jump: false };
  if (l.phase === "wait") {
    const ms = t - l.at;
    if (ms < FLY_MS) return { phase: "fly", p: l, fly: Math.max(0, ms / FLY_MS), pose: STILL, tension: 0.1, jump: false };
    return { phase: "wait", p: l, fly: 1, pose: floatPose(l.bites, ms), tension: 0.1, jump: false };
  }
  if (l.phase === "fight") {
    const f = me?.fight;
    if (f) return { phase: "fight", p: fishPoint(seat, s.playerCount, l, f.dist, f.side), fly: 1, pose: STILL, tension: f.tension, jump: f.mood === "jump" };
    const v = live && live.cast === s.casts[seat] ? live : null;
    return { phase: "fight", p: v ? fishPoint(seat, s.playerCount, l, v.d, v.side) : l, fly: 1, pose: STILL, tension: v?.tension ?? 0.5, jump: v?.jump ?? false };
  }
  return { phase: "idle", p: seatPos(seat, s.playerCount), fly: 0, pose: STILL, tension: 0, jump: false };
}
