/**
 * 인형뽑기 한판 — the plush pile and the claw (rulebook §3·§4).
 *
 * Deterministic: only + − × ÷ and Math.sqrt (exact in every JS engine), so
 * every device that runs the same attempt gets the same result to the last
 * bit. Never use Math.hypot / sin / cos / pow in here.
 *
 * Each plush is four soft balls (body, head, two feet) tied together; the
 * claw is a pendulum on a trolley. A caught plush hangs on a `grip` 0..1 that
 * wears away with weight, sway and strain — at 0 it falls, wherever it is.
 */

import {
  CARRY_Y,
  CHUTE_X,
  CHUTE_Z,
  GUARD_H,
  HALF_D,
  HALF_W,
  HOME_X,
  HOME_Z,
  KIND,
  NP,
  OPEN_R,
  PARTS,
  PRONG,
  SHUT_R,
  TROLLEY_X,
  TROLLEY_Z,
  type KindId,
} from "./data";

/** A plush at rest: 4 particles × xyz, rounded to 0.001. */
export interface Plush {
  id: number;
  kind: KindId;
  p: number[];
}

/** Everything the player decided by pressing 내리기 (ints, ×1000). */
export interface DropInput {
  x: number;
  z: number;
  /** Claw offset from the trolley and its speed (the sway you dropped with). */
  sx: number;
  sz: number;
  vx: number;
  vz: number;
  /** 🔥 힘 코인. */
  strong: boolean;
}

export const TICK = 1 / 60;
const SUB = 2;
const H = TICK / SUB;
const ITER = 5;
const G = 30;
const VMAX = 20;

/** Pendulum: ω² and damping while travelling / dropping / braking. */
export const SWAY_W2 = 20;
const C_CARRY = 0.35;
const C_DROP = 1.7;
const C_BRAKE = 7;
/** Sideways kick when the prongs close, and the sway size the gauge calls 1. */
const GRAB_KICK = 2.1;
export const SWAY_UNIT = 0.47;

/** Grip loss per second. */
export const SLIP_BASE = 0.36;
const SLIP_SWAY = 0.06;
const SLIP_STRAIN = 1.1;
const STRONG_SLIP = 0.6;
const MIN_GRIP = 0.16;
const GRAB_R = 1.25;

/** 꽉 잡기 (one per attempt): how close to the middle of the swing, and what it gives. */
export const SQUEEZE_PERFECT = 0.3;
export const SQUEEZE_GOOD = 0.62;
export const SQUEEZE_GAIN = { perfect: 0.4, good: 0.2, miss: -0.08 } as const;
export type SqueezeGrade = keyof typeof SQUEEZE_GAIN;

/** A plush slower than this (units per tick, squared) for STILL_TICKS falls asleep. */
const STILL_V2 = 0.006 * 0.006;
const STILL_TICKS = 10;
/** Speed at which a touch wakes the neighbour. */
const WAKE_V2 = 0.008 * 0.008;

const DROP_V = 5.4;
const LIFT_V = 4.2;
const TROLLEY_V = 3.5;
const TROLLEY_A = 9;
const PRONG_R = 0.2;
const DIRS: readonly [number, number][] = [
  [0, 1],
  [0.8660254, -0.5],
  [-0.8660254, -0.5],
];

export type Stage = "drop" | "close" | "lift" | "carry" | "brake" | "open" | "settle" | "done";

export type SimEvent =
  | { tick: number; kind: "touch" }
  | { tick: number; kind: "grab"; ids: number[]; grip: number }
  | { tick: number; kind: "empty" }
  | { tick: number; kind: "squeeze"; grade: SqueezeGrade }
  | { tick: number; kind: "slip"; id: number; near: boolean }
  | { tick: number; kind: "release"; ids: number[] }
  | { tick: number; kind: "land"; id: number; v: number }
  | { tick: number; kind: "collect"; id: number };

interface Body {
  id: number;
  kind: KindId;
  weight: number;
  alive: boolean;
  held: boolean;
  /** Has fallen freely since the last landing (for the thud). */
  air: number;
  /** Lying still: skipped by the solver until something moving touches it. */
  asleep: boolean;
  still: number;
  /** Fastest particle last tick, squared (units per tick). */
  v2: number;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000 + 0;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Rest lengths between the four particles at scale 1. */
const REST: { a: number; b: number; d: number }[] = [];
for (let a = 0; a < NP; a++)
  for (let b = a + 1; b < NP; b++) {
    const dx = PARTS[a].x - PARTS[b].x;
    const dy = PARTS[a].y - PARTS[b].y;
    const dz = PARTS[a].z - PARTS[b].z;
    REST.push({ a, b, d: Math.sqrt(dx * dx + dy * dy + dz * dz) });
  }

export function clampDrop(d: DropInput): DropInput {
  const int = (v: number, m: number) => clamp(Number.isFinite(v) ? Math.round(v) : 0, -m, m);
  return { x: int(d.x, TROLLEY_X * 1000), z: int(d.z, TROLLEY_Z * 1000), sx: int(d.sx, 900), sz: int(d.sz, 900), vx: int(d.vx, 4000), vz: int(d.vz, 4000), strong: d.strong === true };
}

export class PileSim {
  readonly bodies: Body[];
  readonly n: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  /** Positions one tick ago (for smooth drawing between ticks). */
  readonly ox: Float64Array;
  readonly oy: Float64Array;
  readonly oz: Float64Array;
  private readonly px: Float64Array;
  private readonly py: Float64Array;
  private readonly pz: Float64Array;
  private readonly r: Float64Array;
  private readonly w: Float64Array;
  private readonly scale: Float64Array;
  private pairs: number[] = [];

  tick = 0;
  stage: Stage;
  private stageTick = 0;
  events: SimEvent[] = [];

  // claw
  readonly claw: boolean;
  readonly strong: boolean;
  tx = HOME_X;
  tz = HOME_Z;
  private tvx = 0;
  private tvz = 0;
  sx = 0;
  sz = 0;
  svx = 0;
  svz = 0;
  cy = CARRY_Y;
  prong = OPEN_R;
  /** Direction the grab kicked the swing (toward the chute). */
  dirX = 0;
  dirZ = 1;
  grip = 0;
  /** Highest-graded held plush first. */
  held: number[] = [];
  private hold: { b: number; off: number[]; cx: number; cz: number }[] = [];
  /** Tick at which 꽉 잡기 fires (set before that tick runs), or null. */
  squeezeAt: number | null = null;
  squeezed: SqueezeGrade | null = null;
  private readonly sealed: boolean;

  constructor(pile: readonly Plush[], drop: DropInput | null, sealed = false) {
    this.n = pile.length;
    const m = this.n * NP;
    const f = () => new Float64Array(m);
    this.x = f();
    this.y = f();
    this.z = f();
    this.ox = f();
    this.oy = f();
    this.oz = f();
    this.px = f();
    this.py = f();
    this.pz = f();
    this.r = f();
    this.w = f();
    this.scale = new Float64Array(this.n);
    this.bodies = pile.map((d) => ({ id: d.id, kind: d.kind, weight: KIND[d.kind].weight, alive: true, held: false, air: 0, asleep: drop !== null || (!sealed && d.p[1] < 5), still: 0, v2: 0 }));
    pile.forEach((d, i) => {
      const s = KIND[d.kind].scale;
      this.scale[i] = s;
      for (let k = 0; k < NP; k++) {
        const j = i * NP + k;
        this.x[j] = this.px[j] = this.ox[j] = d.p[k * 3];
        this.y[j] = this.py[j] = this.oy[j] = d.p[k * 3 + 1];
        this.z[j] = this.pz[j] = this.oz[j] = d.p[k * 3 + 2];
        this.r[j] = PARTS[k].r * s;
        this.w[j] = PARTS[k].w / (s * s * s);
      }
    });
    this.sealed = sealed;
    this.claw = drop !== null;
    this.strong = !!drop?.strong;
    this.stage = drop ? "drop" : "settle";
    if (drop) {
      this.tx = drop.x / 1000;
      this.tz = drop.z / 1000;
      this.sx = drop.sx / 1000;
      this.sz = drop.sz / 1000;
      this.svx = drop.vx / 1000;
      this.svz = drop.vz / 1000;
    }
  }

  get done(): boolean {
    return this.stage === "done";
  }
  /** Nothing the player presses can matter any more. */
  get decided(): boolean {
    if (this.squeezed || this.squeezeAt !== null) return true;
    if (this.stage === "drop" || this.stage === "close") return false;
    return this.held.length === 0;
  }
  get canSqueeze(): boolean {
    return this.held.length > 0 && this.squeezeAt === null && (this.stage === "lift" || this.stage === "carry" || this.stage === "brake");
  }
  /** Where the claw is in its swing, −1..1 along the kick (0 = middle, best time to squeeze). */
  get swing(): number {
    return (this.sx * this.dirX + this.sz * this.dirZ) / SWAY_UNIT;
  }
  get hookX(): number {
    return this.tx + this.sx;
  }
  get hookZ(): number {
    return this.tz + this.sz;
  }

  result(): Plush[] {
    const out: Plush[] = [];
    this.bodies.forEach((b, i) => {
      if (!b.alive) return;
      const p: number[] = [];
      for (let k = 0; k < NP; k++) {
        const j = i * NP + k;
        p.push(r3(this.x[j]), r3(this.y[j]), r3(this.z[j]));
      }
      out.push({ id: b.id, kind: b.kind, p });
    });
    return out;
  }

  /** Run to the end (engine and bots). */
  finish(maxTicks = 1500): this {
    while (!this.done && this.tick < maxTicks) this.step();
    return this;
  }

  private to(stage: Stage) {
    this.stage = stage;
    this.stageTick = 0;
  }

  step() {
    if (this.done) return;
    this.tick++;
    this.stageTick++;
    this.ox.set(this.x);
    this.oy.set(this.y);
    this.oz.set(this.z);
    if (this.claw) this.stepClaw();
    this.broadphase();
    for (let s = 0; s < SUB; s++) this.substep();
    this.collect();
    this.rest();
    if (this.stage === "settle") {
      const calm = this.bodies.every((b) => !b.alive || b.asleep);
      const min = this.claw ? 30 : 20;
      const cap = this.claw ? 130 : 260;
      if ((this.stageTick >= min && calm) || this.stageTick >= cap) this.to("done");
    }
  }

  private rest() {
    for (let i = 0; i < this.n; i++) {
      const b = this.bodies[i];
      if (!b.alive || b.asleep) continue;
      let v2 = 0;
      for (let j = i * NP; j < i * NP + NP; j++) {
        const dx = this.x[j] - this.ox[j];
        const dy = this.y[j] - this.oy[j];
        const dz = this.z[j] - this.oz[j];
        const v = dx * dx + dy * dy + dz * dz;
        if (v > v2) v2 = v;
      }
      b.v2 = v2;
      b.still = v2 < STILL_V2 && !b.held ? b.still + 1 : 0;
      if (b.still < STILL_TICKS) continue;
      b.asleep = true;
      for (let j = i * NP; j < i * NP + NP; j++) {
        this.px[j] = this.x[j];
        this.py[j] = this.y[j];
        this.pz[j] = this.z[j];
      }
    }
  }

  private wake(i: number) {
    const b = this.bodies[i];
    b.asleep = false;
    b.still = 0;
  }

  /* ── claw ─────────────────────────────────────────────────────────── */

  private stepClaw() {
    let ax = 0;
    let az = 0;
    let c = C_CARRY;
    switch (this.stage) {
      case "drop": {
        c = C_DROP;
        const v = DROP_V * Math.min(1, 0.25 + this.stageTick / 24);
        this.cy -= v * TICK;
        const min = PRONG + 0.12;
        let stop = this.cy <= min;
        if (stop) this.cy = min;
        // the palm rests on the first plush right under it
        const hx = this.hookX;
        const hz = this.hookZ;
        for (let i = 0; i < this.n && !stop; i++) {
          if (!this.bodies[i].alive) continue;
          for (let k = 0; k < NP; k++) {
            const j = i * NP + k;
            const dx = this.x[j] - hx;
            const dz = this.z[j] - hz;
            const reach = this.r[j] * 0.75 + 0.35;
            if (dx * dx + dz * dz < reach * reach && this.y[j] + this.r[j] > this.cy - 0.42) {
              stop = true;
              break;
            }
          }
        }
        if (stop) {
          this.events.push({ tick: this.tick, kind: "touch" });
          this.grab();
          this.to("close");
        }
        break;
      }
      case "close": {
        c = C_DROP;
        this.prong += (SHUT_R + (this.held.length > 0 ? 0.28 : 0) - this.prong) * 0.16;
        if (this.stageTick >= 26) {
          if (this.held.length > 0) {
            this.svx += this.dirX * GRAB_KICK;
            this.svz += this.dirZ * GRAB_KICK;
          }
          this.to("lift");
        }
        break;
      }
      case "lift": {
        this.cy += LIFT_V * Math.min(1, 0.2 + this.stageTick / 20) * TICK;
        if (this.cy >= CARRY_Y) {
          this.cy = CARRY_Y;
          this.to(this.held.length > 0 ? "carry" : "settle");
        }
        break;
      }
      case "carry": {
        const dx = HOME_X - this.tx;
        const dz = HOME_Z - this.tz;
        const d = Math.sqrt(dx * dx + dz * dz);
        const v = Math.sqrt(this.tvx * this.tvx + this.tvz * this.tvz);
        // speed that can still stop in the distance left
        const want = Math.min(TROLLEY_V, Math.sqrt(2 * TROLLEY_A * 0.8 * d));
        const nv = clamp(want, v - TROLLEY_A * TICK, v + TROLLEY_A * TICK);
        if (d < 0.04 || this.held.length === 0) {
          ax = -this.tvx / TICK;
          az = -this.tvz / TICK;
          this.tvx = 0;
          this.tvz = 0;
          this.to(this.held.length > 0 ? "brake" : "settle");
        } else {
          const nx = (dx / d) * nv;
          const nz = (dz / d) * nv;
          ax = (nx - this.tvx) / TICK;
          az = (nz - this.tvz) / TICK;
          this.tvx = nx;
          this.tvz = nz;
        }
        break;
      }
      case "brake": {
        c = C_BRAKE;
        if (this.held.length === 0) this.to("settle");
        else if (this.stageTick >= 34) {
          this.events.push({ tick: this.tick, kind: "release", ids: this.held.slice() });
          this.letGo();
          this.to("open");
        }
        break;
      }
      case "open": {
        c = C_BRAKE;
        this.prong += (OPEN_R - this.prong) * 0.22;
        if (this.stageTick >= 24) this.to("settle");
        break;
      }
      default:
        c = C_BRAKE;
        this.prong += (OPEN_R - this.prong) * 0.12;
        this.tvx = 0;
        this.tvz = 0;
    }
    this.tx += this.tvx * TICK;
    this.tz += this.tvz * TICK;
    // braking hard at the end of the rail must not throw the claw across the box
    ax = clamp(ax, -TROLLEY_A, TROLLEY_A);
    az = clamp(az, -TROLLEY_A, TROLLEY_A);
    this.svx += (-SWAY_W2 * this.sx - c * this.svx - ax) * TICK;
    this.svz += (-SWAY_W2 * this.sz - c * this.svz - az) * TICK;
    this.sx = clamp(this.sx + this.svx * TICK, -1.1, 1.1);
    this.sz = clamp(this.sz + this.svz * TICK, -1.1, 1.1);

    if (this.squeezeAt !== null && !this.squeezed && this.tick >= this.squeezeAt) {
      const lift = this.stage === "lift" || this.stage === "carry" || this.stage === "brake";
      if (this.held.length > 0 && lift) {
        const s = Math.abs(this.swing);
        const grade: SqueezeGrade = s < SQUEEZE_PERFECT ? "perfect" : s < SQUEEZE_GOOD ? "good" : "miss";
        this.squeezed = grade;
        this.grip = clamp(this.grip + SQUEEZE_GAIN[grade], 0, 1);
        this.events.push({ tick: this.tick, kind: "squeeze", grade });
      } else this.squeezed = "miss";
    }
    if (this.held.length > 0 && this.stage !== "close") this.wear();
  }

  /** The prongs close: which plush do they catch, and how well (§4). */
  private grab() {
    const hx = this.hookX;
    const hz = this.hookZ;
    const tip = this.cy - PRONG;
    const found: { i: number; q: number; cx: number; cz: number }[] = [];
    for (let i = 0; i < this.n; i++) {
      if (!this.bodies[i].alive) continue;
      const b = i * NP;
      const h = b + 1;
      const pts: [number, number, number, number][] = [
        [(this.x[b] + this.x[h]) / 2, (this.y[b] + this.y[h]) / 2, (this.z[b] + this.z[h]) / 2, 1],
        [this.x[b], this.y[b], this.z[b], 0.9],
        [this.x[h], this.y[h], this.z[h], 0.82],
      ];
      let best = { i, q: 0, cx: 0, cz: 0 };
      for (const [x, y, z, mult] of pts) {
        const dx = x - hx;
        const dz = z - hz;
        const d2 = (dx * dx + dz * dz) / (GRAB_R * GRAB_R);
        if (d2 >= 1 || y > this.cy) continue;
        const depth = clamp((y - tip) / 0.42, 0, 1);
        const q = mult * (1 - d2) * depth;
        if (q > best.q) best = { i, q, cx: dx, cz: dz };
      }
      if (best.q >= MIN_GRIP) found.push(best);
    }
    found.sort((a, b) => b.q - a.q || a.i - b.i);
    const dx = HOME_X - this.tx;
    const dz = HOME_Z - this.tz;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > 0.01) {
      this.dirX = dx / d;
      this.dirZ = dz / d;
    }
    if (found.length === 0) {
      this.events.push({ tick: this.tick, kind: "empty" });
      return;
    }
    const take = [found[0]];
    // two at once: only when a second one is also well inside the prongs
    if (found.length > 1 && found[1].q >= 0.42) take.push(found[1]);
    this.grip = clamp(take[0].q * (take.length > 1 ? 0.86 : 1), 0, 1);
    for (const t of take) {
      this.bodies[t.i].held = true;
      this.wake(t.i);
      // whatever leaned on it is about to lose its support
      for (let i = 0; i < this.n; i++) {
        const ex = this.x[i * NP] - this.x[t.i * NP];
        const ey = this.y[i * NP] - this.y[t.i * NP];
        const ez = this.z[i * NP] - this.z[t.i * NP];
        if (this.bodies[i].alive && ex * ex + ey * ey + ez * ez < 7) this.wake(i);
      }
      this.held.push(this.bodies[t.i].id);
      const off: number[] = [];
      const hookY = this.cy - PRONG;
      for (let k = 0; k < NP; k++) {
        const j = t.i * NP + k;
        off.push(this.x[j] - hx, this.y[j] - hookY, this.z[j] - hz);
      }
      // two plushes share the claw side by side; one alone is pulled to the middle
      const pull = take.length > 1 ? 0.35 : 0.8;
      this.hold.push({ b: t.i, off, cx: t.cx * pull, cz: t.cz * pull });
    }
    this.events.push({ tick: this.tick, kind: "grab", ids: this.held.slice(), grip: this.grip });
  }

  private wear() {
    let weight = 0;
    let strain = 0;
    for (const h of this.hold) {
      weight = Math.max(weight, this.bodies[h.b].weight) + (weight > 0 ? 0.35 : 0);
      const t = this.holdTarget(h, 1);
      const j = h.b * NP + 1;
      const dx = this.x[j] - t[0];
      const dy = this.y[j] - t[1];
      const dz = this.z[j] - t[2];
      strain = Math.max(strain, Math.sqrt(dx * dx + dy * dy + dz * dz) - 0.22);
    }
    const sv = Math.sqrt(this.svx * this.svx + this.svz * this.svz);
    const loss = (SLIP_BASE * weight + SLIP_SWAY * sv) * (this.strong ? STRONG_SLIP : 1) + SLIP_STRAIN * Math.max(0, strain);
    this.grip -= loss * TICK;
    if (this.grip <= 0) {
      this.grip = 0;
      const near = (this.hookX - HOME_X) * (this.hookX - HOME_X) + (this.hookZ - HOME_Z) * (this.hookZ - HOME_Z) < 9;
      for (const id of this.held) this.events.push({ tick: this.tick, kind: "slip", id, near });
      this.letGo();
    }
  }

  private letGo() {
    for (const h of this.hold) {
      this.bodies[h.b].held = false;
      this.bodies[h.b].air = 1;
    }
    this.hold = [];
    this.held = [];
  }

  private holdTarget(h: { off: number[]; cx: number; cz: number }, k: number): [number, number, number] {
    const ease = this.stage === "close" ? this.stageTick / 26 : 1;
    const sag = this.stage === "close" ? 0 : (1 - this.grip) * 0.5;
    return [this.hookX + h.off[k * 3] - h.cx * ease, this.cy - PRONG + h.off[k * 3 + 1] - sag, this.hookZ + h.off[k * 3 + 2] - h.cz * ease];
  }

  /* ── soft bodies ──────────────────────────────────────────────────── */

  private broadphase() {
    this.pairs.length = 0;
    for (let a = 0; a < this.n; a++) {
      if (!this.bodies[a].alive) continue;
      const ja = a * NP;
      const ax = (this.x[ja] + this.x[ja + 1]) / 2;
      const ay = (this.y[ja] + this.y[ja + 1]) / 2;
      const az = (this.z[ja] + this.z[ja + 1]) / 2;
      for (let b = a + 1; b < this.n; b++) {
        if (!this.bodies[b].alive) continue;
        const jb = b * NP;
        const dx = (this.x[jb] + this.x[jb + 1]) / 2 - ax;
        const dy = (this.y[jb] + this.y[jb + 1]) / 2 - ay;
        const dz = (this.z[jb] + this.z[jb + 1]) / 2 - az;
        if (this.bodies[a].asleep && this.bodies[b].asleep) continue;
        const reach = 1.35 * (this.scale[a] + this.scale[b]);
        if (dx * dx + dy * dy + dz * dz < reach * reach) this.pairs.push(a, b);
      }
    }
  }

  private substep() {
    const { x, y, z, px, py, pz, n } = this;
    for (let i = 0; i < n; i++) {
      if (!this.bodies[i].alive || this.bodies[i].asleep) continue;
      for (let k = 0; k < NP; k++) {
        const j = i * NP + k;
        let vx = (x[j] - px[j]) / H;
        let vy = (y[j] - py[j]) / H - G * H;
        let vz = (z[j] - pz[j]) / H;
        const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
        // soft drag; almost-still plushes calm down instead of shivering
        let f = sp < 0.45 ? 0.9 : 0.996;
        if (sp > VMAX) f = VMAX / sp;
        vx *= f;
        vy *= f;
        vz *= f;
        px[j] = x[j];
        py[j] = y[j];
        pz[j] = z[j];
        x[j] += vx * H;
        y[j] += vy * H;
        z[j] += vz * H;
      }
    }
    for (const h of this.hold) {
      for (let k = 0; k < 2; k++) {
        const j = h.b * NP + k;
        const t = this.holdTarget(h, k);
        x[j] += (t[0] - x[j]) * 0.5;
        y[j] += (t[1] - y[j]) * 0.5;
        z[j] += (t[2] - z[j]) * 0.5;
      }
    }
    for (let it = 0; it < ITER; it++) {
      this.solveShape();
      this.solvePairs();
      if (this.claw) this.solveProngs();
      this.solveWalls();
    }
  }

  private solveShape() {
    const { x, y, z, w } = this;
    for (let i = 0; i < this.n; i++) {
      if (!this.bodies[i].alive || this.bodies[i].asleep) continue;
      const base = i * NP;
      const s = this.scale[i];
      for (const c of REST) {
        const a = base + c.a;
        const b = base + c.b;
        const dx = x[b] - x[a];
        const dy = y[b] - y[a];
        const dz = z[b] - z[a];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const k = ((d - c.d * s) / d / (w[a] + w[b])) * 0.7;
        x[a] += dx * k * w[a];
        y[a] += dy * k * w[a];
        z[a] += dz * k * w[a];
        x[b] -= dx * k * w[b];
        y[b] -= dy * k * w[b];
        z[b] -= dz * k * w[b];
      }
    }
  }

  private solvePairs() {
    const { x, y, z, px, py, pz, r, w } = this;
    for (let q = 0; q < this.pairs.length; q += 2) {
      const ba = this.bodies[this.pairs[q]];
      const bb = this.bodies[this.pairs[q + 1]];
      if (ba.asleep && bb.asleep) continue;
      const A = this.pairs[q] * NP;
      const B = this.pairs[q + 1] * NP;
      for (let a = A; a < A + NP; a++)
        for (let b = B; b < B + NP; b++) {
          const dx = x[b] - x[a];
          const dy = y[b] - y[a];
          const dz = z[b] - z[a];
          const min = r[a] + r[b];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= min * min) continue;
          if (ba.asleep && bb.v2 > WAKE_V2) this.wake(this.pairs[q]);
          if (bb.asleep && ba.v2 > WAKE_V2) this.wake(this.pairs[q + 1]);
          const d = Math.sqrt(d2) || 1e-6;
          // a sleeper that was only brushed stands firm
          const wa = ba.asleep ? 0 : w[a];
          const wb = bb.asleep ? 0 : w[b];
          const ws = wa + wb;
          const pen = (min - d) * 0.6;
          const nx = dx / d;
          const ny = dy / d;
          const nz = dz / d;
          const k = pen / ws;
          x[a] -= nx * k * wa;
          y[a] -= ny * k * wa;
          z[a] -= nz * k * wa;
          x[b] += nx * k * wb;
          y[b] += ny * k * wb;
          z[b] += nz * k * wb;
          // friction: undo part of the sliding this substep
          const rx = x[b] - px[b] - (x[a] - px[a]);
          const ry = y[b] - py[b] - (y[a] - py[a]);
          const rz = z[b] - pz[b] - (z[a] - pz[a]);
          const rn = rx * nx + ry * ny + rz * nz;
          const tx = rx - nx * rn;
          const ty = ry - ny * rn;
          const tz = rz - nz * rn;
          const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
          if (tl < 1e-9) continue;
          const f = Math.min(1, (pen * 0.55) / tl) / ws;
          x[a] += tx * f * wa;
          y[a] += ty * f * wa;
          z[a] += tz * f * wa;
          x[b] -= tx * f * wb;
          y[b] -= ty * f * wb;
          z[b] -= tz * f * wb;
        }
    }
  }

  private solveProngs() {
    if (this.cy > CARRY_Y - 0.6) return;
    const hx = this.hookX;
    const hz = this.hookZ;
    const tipY = this.cy - PRONG;
    const midR = 0.5 + this.prong * 0.55;
    for (const [dx0, dz0] of DIRS) {
      for (let part = 0; part < 2; part++) {
        const cx = hx + dx0 * (part === 0 ? this.prong : midR);
        const cz = hz + dz0 * (part === 0 ? this.prong : midR);
        const cy = part === 0 ? tipY + 0.1 : tipY + PRONG * 0.5;
        for (let i = 0; i < this.n; i++) {
          const b = this.bodies[i];
          if (!b.alive || b.held) continue;
          for (let k = 0; k < NP; k++) {
            const j = i * NP + k;
            const dx = this.x[j] - cx;
            const dy = this.y[j] - cy;
            const dz = this.z[j] - cz;
            const min = this.r[j] + PRONG_R;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= min * min) continue;
            const d = Math.sqrt(d2) || 1e-6;
            if (b.asleep) this.wake(i);
            const push = Math.min(0.03, (min - d) * 0.5) / d;
            this.x[j] += dx * push;
            this.y[j] += dy * push;
            this.z[j] += dz * push;
          }
        }
      }
    }
  }

  private inChute(j: number): boolean {
    return !this.sealed && this.x[j] < CHUTE_X && this.z[j] > CHUTE_Z;
  }

  private solveWalls() {
    const { x, y, z, px, py, pz, r } = this;
    const top = this.sealed ? 1e6 : GUARD_H;
    for (let i = 0; i < this.n; i++) {
      const body = this.bodies[i];
      if (!body.alive || body.asleep) continue;
      for (let k = 0; k < NP; k++) {
        const j = i * NP + k;
        const rr = r[j];
        if (x[j] < -HALF_W + rr) x[j] = -HALF_W + rr;
        else if (x[j] > HALF_W - rr) x[j] = HALF_W - rr;
        if (z[j] < -HALF_D + rr) z[j] = -HALF_D + rr;
        else if (z[j] > HALF_D - rr) z[j] = HALF_D - rr;
        if (y[j] < rr && !this.inChute(j)) {
          const pen = rr - y[j];
          if (body.air && y[j] < py[j]) {
            const v = (py[j] - y[j]) / H;
            if (v > 2.5) this.events.push({ tick: this.tick, kind: "land", id: body.id, v });
            body.air = 0;
          }
          y[j] = rr;
          const dx = x[j] - px[j];
          const dz = z[j] - pz[j];
          const tl = Math.sqrt(dx * dx + dz * dz);
          if (tl > 1e-9) {
            const f = Math.min(1, (pen * 0.7 + 0.0006) / tl);
            x[j] -= dx * f;
            z[j] -= dz * f;
          }
        }
        // the two guard panes around the chute (nearest point on each pane)
        const rg = rr + 0.05;
        const qy = y[j] < top ? y[j] : top;
        {
          const qz = z[j] < CHUTE_Z ? CHUTE_Z : z[j];
          this.pane(j, rg, CHUTE_X, qy, qz);
        }
        {
          const qx = x[j] > CHUTE_X ? CHUTE_X : x[j];
          this.pane(j, rg, qx, qy, CHUTE_Z);
        }
      }
    }
  }

  private pane(j: number, rg: number, qx: number, qy: number, qz: number) {
    const dx = this.x[j] - qx;
    const dy = this.y[j] - qy;
    const dz = this.z[j] - qz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= rg * rg || d2 < 1e-12) return;
    const d = Math.sqrt(d2);
    const k = (rg - d) / d;
    this.x[j] += dx * k;
    this.y[j] += dy * k;
    this.z[j] += dz * k;
  }

  private collect() {
    for (let i = 0; i < this.n; i++) {
      const b = this.bodies[i];
      if (!b.alive || this.y[i * NP] > -2.6) continue;
      b.alive = false;
      this.events.push({ tick: this.tick, kind: "collect", id: b.id });
    }
  }
}

/** A plush dropped in upright-ish pose at (x, y, z), turned by the unit vectors given. */
export function posed(kind: KindId, x: number, y: number, z: number, rng: () => number): number[] {
  const s = KIND[kind].scale;
  // random orthonormal frame without trig, leaning towards upright and facing the glass — the faces are the point (§3)
  const unit = (): [number, number, number] => {
    for (let i = 0; i < 20; i++) {
      const a = rng() * 2 - 1;
      const b = rng() * 2 - 1;
      const c = rng() * 2 - 1;
      const l = a * a + b * b + c * c;
      if (l > 0.05 && l <= 1) {
        const q = Math.sqrt(l);
        return [a / q, b / q, c / q];
      }
    }
    return [0, 1, 0];
  };
  const lean = (v: [number, number, number], by: number, bz: number): [number, number, number] => {
    const y = v[1] + by;
    const z = v[2] + bz;
    const l = Math.sqrt(v[0] * v[0] + y * y + z * z) || 1;
    return [v[0] / l, y / l, z / l];
  };
  const u = lean(unit(), 1.15, 0);
  let f = lean(unit(), 0.1, 1.5);
  let dot = u[0] * f[0] + u[1] * f[1] + u[2] * f[2];
  if (dot > 0.95 || dot < -0.95) {
    f = [u[1], u[2], u[0]];
    dot = u[0] * f[0] + u[1] * f[1] + u[2] * f[2];
  }
  f = [f[0] - u[0] * dot, f[1] - u[1] * dot, f[2] - u[2] * dot];
  const fl = Math.sqrt(f[0] * f[0] + f[1] * f[1] + f[2] * f[2]) || 1;
  f = [f[0] / fl, f[1] / fl, f[2] / fl];
  const rt = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  const out: number[] = [];
  for (const p of PARTS) {
    const lx = p.x * s;
    const ly = (p.y - 1) * s;
    const lz = p.z * s;
    out.push(r3(x + rt[0] * lx + u[0] * ly + f[0] * lz), r3(y + rt[1] * lx + u[1] * ly + f[1] * lz), r3(z + rt[2] * lx + u[2] * ly + f[2] * lz));
  }
  return out;
}

/** Let a pile with new plushes in the air fall and settle (chute covered). */
export function settlePile(pile: readonly Plush[]): Plush[] {
  return new PileSim(pile, null, true).finish(400).result();
}
