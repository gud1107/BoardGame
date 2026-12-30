/**
 * Plays the machine on screen (rulebook §6). Every client steps the same
 * deterministic simulation the engine uses:
 *
 * - my own coin runs in real time here, and my 꽉 잡기 press is written into
 *   the running simulation;
 * - somebody else's coin runs only as far as their last "beat" (they send how
 *   far they are ~10×/s), so nobody sees a future that isn't decided yet, and
 *   runs freely once the `finish` action has arrived;
 * - refills are played the same way, as a pile with new plushes in the air.
 */

import { CARRY_Y, HOME_X, HOME_Z, NP, OPEN_R, TROLLEY_X, TROLLEY_Z, type KindId } from "./data";
import type { AttemptRecord, ClawState, Seat } from "./engine";
import { clampDrop, PileSim, SWAY_W2, TICK, type DropInput, type Plush, type SimEvent, type Stage } from "./sim";

/** Somebody aiming: trolley spot and sway. Cosmetic until the drop. */
export interface LiveAim {
  turn: number;
  x: number;
  z: number;
  sx: number;
  sz: number;
  at: number;
  remote?: boolean;
}
/** How far the active player's own run has got. */
export interface LiveBeat {
  turn: number;
  tick: number;
}

export type ReplayEvent =
  | (SimEvent & { seat: Seat; turn: number; mine: boolean })
  | { kind: "start"; seat: Seat; turn: number; strong: boolean; mine: boolean }
  | { kind: "decided"; turn: number; squeezeAt: number | null }
  | { kind: "beat"; turn: number; tick: number }
  | { kind: "refill"; count: number; gold: boolean }
  | { kind: "done"; turn: number; seat: Seat };

interface Job {
  kind: "attempt" | "refill";
  turn: number;
  seat: Seat;
  drop: DropInput | null;
  before: Plush[];
  /** No more input can come: free to run. */
  final: boolean;
  squeezeAt: number | null;
  refill: Plush[];
  mine: boolean;
}

export interface ClawView {
  tx: number;
  tz: number;
  hx: number;
  hz: number;
  cy: number;
  prong: number;
  stage: Stage | "aim" | "idle";
  busy: boolean;
  /** An attempt (not a refill) is on. */
  running: boolean;
  mine: boolean;
  strong: boolean;
  grip: number;
  swing: number;
  held: number;
  canSqueeze: boolean;
  /** The first-time helper is slowing the needle down: press now. */
  now: boolean;
}

/** 처음 몇 번만: my own run slows down as the needle nears the middle. Only the pace on screen changes, never the result. */
const HELP_SPEED = 0.35;
const HELP_NEAR = 0.5;
/** Extra slow only while there is grip worth getting back, and never for longer than this in one run. */
const HELP_GRIP = 0.62;
const HELP_MS = 2600;

/** The claw under the player's stick: trolley speed + a pendulum (feel only; the drop is what counts). */
export class AimRig {
  x = HOME_X;
  z = HOME_Z;
  vx = 0;
  vz = 0;
  sx = 0;
  sz = 0;
  svx = 0;
  svz = 0;

  reset(x: number, z: number) {
    this.x = Math.max(-TROLLEY_X, Math.min(TROLLEY_X, x));
    this.z = Math.max(-TROLLEY_Z, Math.min(TROLLEY_Z, z));
    this.vx = this.vz = this.sx = this.sz = this.svx = this.svz = 0;
  }

  step(dt: number, ix: number, iz: number) {
    const len = Math.hypot(ix, iz);
    const k = len > 1 ? 1 / len : 1;
    for (let left = Math.min(dt, 0.1); left > 1e-4; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      const pvx = this.vx;
      const pvz = this.vz;
      const move = 14 * h;
      this.vx += Math.max(-move, Math.min(move, ix * k * 3.4 - this.vx));
      this.vz += Math.max(-move, Math.min(move, iz * k * 3.4 - this.vz));
      let x = this.x + this.vx * h;
      let z = this.z + this.vz * h;
      if (Math.abs(x) > TROLLEY_X) {
        x = Math.sign(x) * TROLLEY_X;
        this.vx = 0;
      }
      if (Math.abs(z) > TROLLEY_Z) {
        z = Math.sign(z) * TROLLEY_Z;
        this.vz = 0;
      }
      this.x = x;
      this.z = z;
      this.svx += (-SWAY_W2 * this.sx - 1.3 * this.svx - ((this.vx - pvx) / h) * 0.5) * h;
      this.svz += (-SWAY_W2 * this.sz - 1.3 * this.svz - ((this.vz - pvz) / h) * 0.5) * h;
      this.sx += this.svx * h;
      this.sz += this.svz * h;
    }
  }

  /** The trolley locks where it is; the swing it had goes down with the claw. */
  drop(strong: boolean): DropInput {
    return clampDrop({ x: this.x * 1000, z: this.z * 1000, sx: this.sx * 1000, sz: this.sz * 1000, vx: (this.svx + this.vx * 0.5) * 1000, vz: (this.svz + this.vz * 0.5) * 1000, strong });
  }
}

const near = (from: number, to: number, step: number) => (Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step);

export class RunPlayer {
  private queue: Job[] = [];
  private job: Job | null = null;
  private sim: PileSim | null = null;
  private acc = 0;
  private seen = -1;
  private seed: number | null = null;
  private lastNow = 0;
  private eventIdx = 0;
  private decidedSent = false;
  private beatAt = 0;
  private lead = false;
  /** Set by the board while this player is new to 꽉 잡기. */
  private help = false;
  private helped = 0;
  /** Drawn claw (survives between runs so it never jumps). */
  private c = { tx: HOME_X, tz: HOME_Z, sx: 0, sz: 0, cy: CARRY_Y, prong: OPEN_R };
  private rest: Plush[] = [];

  get busy(): boolean {
    return this.job !== null || this.queue.length > 0;
  }
  /** Where the claw is drawn right now (a new aim starts from here). */
  get spot(): { x: number; z: number } {
    return { x: this.c.tx, z: this.c.tz };
  }

  setHelp(on: boolean) {
    this.help = on;
  }

  private find(turn: number): Job | null {
    if (this.job?.kind === "attempt" && this.job.turn === turn) return this.job;
    return this.queue.find((j) => j.kind === "attempt" && j.turn === turn) ?? null;
  }

  private sync(s: ClawState, viewer: Seat) {
    if (this.seed !== s.seed) {
      this.seed = s.seed;
      this.queue = [];
      this.job = null;
      this.sim = null;
      this.seen = s.last?.turn ?? -1;
    }
    this.rest = s.pile;
    const rec = s.last;
    if (rec && rec.turn > this.seen) {
      this.seen = rec.turn;
      this.arrive(rec, viewer);
    }
    if (s.phase === "run" && s.run && s.run.turn > this.seen && !this.find(s.run.turn)) {
      this.queue.push({ kind: "attempt", turn: s.run.turn, seat: s.run.seat, drop: s.run.drop, before: s.pile, final: false, squeezeAt: null, refill: [], mine: s.run.seat === viewer });
    }
  }

  private arrive(rec: AttemptRecord, viewer: Seat) {
    if (rec.passed) {
      this.queue.push(this.refillJob(rec, rec.before));
      return;
    }
    const known = this.find(rec.turn);
    if (known) {
      known.final = true;
      known.refill = rec.refill;
      known.squeezeAt = rec.squeezeAt;
      if (known === this.job && this.sim && !this.sim.squeezed) this.sim.squeezeAt = rec.squeezeAt;
      return;
    }
    this.queue.push({ kind: "attempt", turn: rec.turn, seat: rec.seat, drop: rec.drop, before: rec.before, final: true, squeezeAt: rec.squeezeAt, refill: rec.refill, mine: rec.seat === viewer });
  }

  private refillJob(rec: { turn: number; seat: Seat; refill: Plush[] }, before: Plush[]): Job {
    return { kind: "refill", turn: rec.turn, seat: rec.seat, drop: null, before: [...before, ...rec.refill], final: true, squeezeAt: null, refill: rec.refill, mine: false };
  }

  /** My 꽉 잡기. False when it can't count right now. */
  squeeze(): boolean {
    const sim = this.sim;
    if (!sim || !this.job?.mine || this.job.final || !sim.canSqueeze) return false;
    sim.squeezeAt = sim.tick + 1;
    return true;
  }

  private begin(job: Job, emit?: (e: ReplayEvent) => void) {
    this.job = job;
    this.sim = new PileSim(job.before, job.drop);
    this.sim.squeezeAt = job.squeezeAt;
    this.acc = 0;
    this.eventIdx = 0;
    this.decidedSent = false;
    this.helped = 0;
    this.lead = job.kind === "attempt";
    if (job.kind === "refill") emit?.({ kind: "refill", count: job.refill.length, gold: job.refill.some((d) => d.kind === "goldpig") });
  }

  sample(s: ClawState, viewer: Seat, now: number, aim: LiveAim | null, beat: LiveBeat | null, emit?: (e: ReplayEvent) => void): ClawView {
    const dt = this.lastNow === 0 ? 0 : Math.min(0.1, (now - this.lastNow) / 1000);
    this.lastNow = now;
    this.sync(s, viewer);
    if (!this.job && this.queue.length > 0) this.begin(this.queue.shift()!, emit);

    const c = this.c;
    const job = this.job;
    const sim = this.sim;
    let stage: ClawView["stage"] = "idle";
    let slow = false;
    if (job && sim) {
      if (this.lead && job.drop) {
        // travel to where it was dropped (already there for my own coin)
        const step = (this.queue.length > 0 ? 14 : 7) * dt;
        c.tx = near(c.tx, job.drop.x / 1000, step);
        c.tz = near(c.tz, job.drop.z / 1000, step);
        c.cy = near(c.cy, CARRY_Y, 8 * dt);
        c.sx += (job.drop.sx / 1000 - c.sx) * Math.min(1, dt * 12);
        c.sz += (job.drop.sz / 1000 - c.sz) * Math.min(1, dt * 12);
        if (job.mine || (Math.abs(c.tx - job.drop.x / 1000) < 0.02 && Math.abs(c.tz - job.drop.z / 1000) < 0.02 && c.cy >= CARRY_Y - 0.01)) {
          this.lead = false;
          emit?.({ kind: "start", seat: job.seat, turn: job.turn, strong: job.drop.strong, mine: job.mine });
        }
        stage = "aim";
      } else {
        const limit = job.final || job.mine ? Infinity : beat && beat.turn === job.turn ? beat.tick : 0;
        const behind = job.mine || limit === Infinity ? 0 : limit - sim.tick;
        slow = this.help && job.mine && !job.final && sim.canSqueeze && sim.grip < HELP_GRIP && Math.abs(sim.swing) < HELP_NEAR && this.helped < HELP_MS;
        if (slow) this.helped += dt * 1000;
        const speed = slow ? HELP_SPEED : this.queue.length > 0 ? 2.5 : behind > 24 ? 1.35 : 1;
        this.acc += dt * speed;
        while (this.acc >= TICK && !sim.done) {
          if (sim.tick >= limit) {
            this.acc = 0;
            break;
          }
          this.acc -= TICK;
          sim.step();
        }
        for (; this.eventIdx < sim.events.length; this.eventIdx++) emit?.({ ...sim.events[this.eventIdx], seat: job.seat, turn: job.turn, mine: job.mine });
        if (job.kind === "attempt") {
          c.tx = sim.tx;
          c.tz = sim.tz;
          c.sx = sim.sx;
          c.sz = sim.sz;
          c.cy = sim.cy;
          c.prong = sim.prong;
          stage = sim.stage;
          if (job.mine && !job.final) {
            if (now - this.beatAt > 95) {
              this.beatAt = now;
              emit?.({ kind: "beat", turn: job.turn, tick: sim.tick });
            }
            // everything I could press is settled: tell the table
            if (!this.decidedSent && sim.decided && (sim.squeezeAt === null || sim.squeezed)) {
              this.decidedSent = true;
              emit?.({ kind: "decided", turn: job.turn, squeezeAt: sim.squeezeAt });
            }
          }
        }
        if (sim.done && job.final) {
          this.job = null;
          this.sim = null;
          if (job.kind === "attempt") {
            emit?.({ kind: "done", turn: job.turn, seat: job.seat });
            if (job.refill.length > 0) this.queue.unshift(this.refillJob(job, sim.result()));
          }
        }
      }
    }
    if (!this.job || this.job.kind === "refill") {
      const live = !this.busy && aim && aim.turn === s.turn && s.phase === "aim" ? aim : null;
      c.cy = near(c.cy, CARRY_Y, 6 * dt);
      c.prong += (OPEN_R - c.prong) * Math.min(1, dt * 8);
      if (live) {
        const k = live.remote ? Math.min(1, dt * 11) : 1;
        c.tx += (live.x - c.tx) * k;
        c.tz += (live.z - c.tz) * k;
        c.sx += (live.sx - c.sx) * k;
        c.sz += (live.sz - c.sz) * k;
        stage = "aim";
      } else {
        c.tx = near(c.tx, HOME_X, 4 * dt);
        c.tz = near(c.tz, HOME_Z, 4 * dt);
        c.sx *= 1 - Math.min(1, dt * 3);
        c.sz *= 1 - Math.min(1, dt * 3);
      }
    }
    const on = this.job?.kind === "attempt" ? this.sim : null;
    return {
      tx: c.tx,
      tz: c.tz,
      hx: c.tx + c.sx,
      hz: c.tz + c.sz,
      cy: c.cy,
      prong: c.prong,
      stage,
      busy: this.busy,
      running: !!on && !this.lead,
      mine: !!on && !!this.job?.mine,
      strong: !!on && on.strong,
      grip: on?.grip ?? 0,
      swing: on ? Math.max(-1.25, Math.min(1.25, on.swing)) : 0,
      held: on?.held.length ?? 0,
      canSqueeze: !!on && on.canSqueeze,
      now: slow && !!on && on.canSqueeze,
    };
  }

  /** Calls back with every plush's 12 numbers (smoothed between ticks). The array is reused. */
  eachPlush(fn: (id: number, kind: KindId, p: ArrayLike<number>, awake: boolean) => void) {
    const sim = this.sim;
    if (!sim) {
      for (const d of this.rest) fn(d.id, d.kind, d.p, false);
      return;
    }
    const k = Math.min(1, this.acc / TICK);
    for (let i = 0; i < sim.n; i++) {
      const b = sim.bodies[i];
      if (!b.alive) continue;
      for (let q = 0; q < NP; q++) {
        const j = i * NP + q;
        BUF[q * 3] = sim.ox[j] + (sim.x[j] - sim.ox[j]) * k;
        BUF[q * 3 + 1] = sim.oy[j] + (sim.y[j] - sim.oy[j]) * k;
        BUF[q * 3 + 2] = sim.oz[j] + (sim.z[j] - sim.oz[j]) * k;
      }
      fn(b.id, b.kind, BUF, !b.asleep);
    }
  }
}
const BUF = new Float64Array(NP * 3);
