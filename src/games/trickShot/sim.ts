import { seededRng } from "@/lib/rng";
import type { Move } from "./engine";
import { KIND_INFO, type Kind, type StageSpec } from "./stages";

/**
 * 트릭샷 쇼 stage simulation (rulebook §3–§5). Pure TypeScript, no DOM: the
 * canvas component (StageCanvas.tsx) steps it with real time × slow-motion
 * and draws it (render.ts); the tests step it with a scripted shooter.
 *
 * Logical screen 360 × 640. "aim" stages hit-scan where you tap; the
 * 🍎 pipe stage has a fixed gun whose bullet actually flies.
 *
 * The sim also *directs* the show: every hit / miss / rescue pushes an
 * `FxEvent` saying which sound, text, particles, hit markers, slow motion,
 * zoom or shake it deserves; the renderer just plays them.
 */

export const W = 360;
export const H = 640;
/** Bottom-centre gun muzzle for "aim" stages. */
export const MUZZLE = { x: 180, y: 548 };

export type Burst = "spark" | "juice" | "wood" | "smoke" | "splash" | "debris" | "confetti" | "star" | "glass" | "fire";

export interface FxEvent {
  x: number;
  y: number;
  sfx?: string;
  text?: string;
  size?: "s" | "m" | "l" | "xl";
  color?: string;
  burst?: Burst;
  burstColor?: string;
  burstN?: number;
  /** Red hit-marker triangles closing in on (x, y). */
  marker?: boolean;
  /** Seconds (real time) of slow motion. */
  slow?: number;
  /** Camera pushes in on (x, y) during the slow motion. */
  zoom?: boolean;
  shake?: number;
  /** Full-screen flash colour. */
  flash?: string;
  /** Bullet-hole decal at (x, y). */
  hole?: boolean;
  /** "N Hits" combo counter. */
  combo?: number;
  /** Tracer from (tx, ty) to (x, y). */
  tracer?: { x: number; y: number };
  /** Cracked-screen decal (you got shot). */
  crack?: boolean;
}

export interface Breakdown {
  obj: number;
  acc: number;
  spd: number;
  bonus: number;
  penalty: number;
  pts: number;
}

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): { d: number; u: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const u = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return { d: dist(px, py, ax + dx * u, ay + dy * u), u };
}

/** Score formula shared by every stage (rulebook §5). */
export function scoreOf(obj: number, hits: number, shots: number, spd: number, bonus: number, penalty: number): Breakdown {
  const o = Math.round(clamp(obj, 0, 1) * 70);
  // accuracy only counts as far as you got something done — spraying at nothing isn't "accurate"
  const acc = shots ? Math.round((hits / shots) * 15 * clamp(obj * 1.5, 0, 1)) : 0;
  const s = Math.round(clamp(spd, 0, 1) * 15);
  const b = Math.round(bonus);
  const p = Math.round(penalty);
  return { obj: o, acc, spd: s, bonus: b, penalty: p, pts: clamp(o + acc + s + b - p, 0, 100) };
}

export abstract class Stage {
  readonly kind: Kind;
  readonly lv: number;
  readonly rng: () => number;
  t = 0;
  limit = 14;
  ammo = Infinity;
  maxAmmo = Infinity;
  cooldownS = 0.16;
  cooldown = 0;
  shots = 0;
  hits = 0;
  heads = 0;
  saves = 0;
  oops = 0;
  done = false;
  clear = false;
  tEnd = 0;
  /** Seconds since `done` (visual epilogue). */
  after = 0;
  events: FxEvent[] = [];
  /** Last aim point (for the gun's angle). */
  aimX = MUZZLE.x;
  aimY = 200;

  constructor(spec: StageSpec) {
    this.kind = spec.kind;
    this.lv = clamp(spec.lv, 0, 1);
    this.rng = seededRng((spec.seed ^ 0x51a9e) | 0);
  }

  get aim(): "aim" | "line" {
    return KIND_INFO[this.kind].aim;
  }

  protected emit(e: FxEvent) {
    this.events.push(e);
  }

  /** Drain the presentation events since the last call. */
  takeEvents(): FxEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  step(dt: number) {
    if (this.done) {
      this.after += dt;
      this.update(dt);
      return;
    }
    this.t += dt;
    this.cooldown -= dt;
    this.update(dt);
    if (!this.done && this.t >= this.limit) {
      this.onTimeout();
      this.finish(false);
    }
  }

  /** Pull the trigger at (x, y) (ignored by fixed-gun stages). Returns false if the gun didn't fire. */
  fire(x: number, y: number): boolean {
    if (this.done || this.cooldown > 0) return false;
    if (this.ammo <= 0) {
      this.emit({ x: MUZZLE.x, y: MUZZLE.y, sfx: "dry", text: "찰칵… 총알 없음", size: "s", color: "#fca5a5" });
      this.cooldown = 0.3;
      return false;
    }
    this.ammo--;
    this.shots++;
    this.cooldown = this.cooldownS;
    this.aimX = x;
    this.aimY = y;
    this.onFire(x, y);
    return true;
  }

  protected finish(clear: boolean) {
    if (this.done) return;
    this.done = true;
    this.clear = clear;
    this.tEnd = this.t;
    const b = this.breakdown();
    if (clear) {
      this.emit({ x: W / 2, y: H * 0.36, sfx: b.pts >= 95 ? "perfect" : "clear", text: b.pts >= 95 ? "PERFECT!" : "CLEAR!", size: "xl", color: b.pts >= 95 ? "#f0abfc" : "#fde047", burst: "confetti", burstN: 70 });
    } else {
      this.emit({ x: W / 2, y: H * 0.36, sfx: "fail", text: this.failText(), size: "l", color: "#fca5a5" });
    }
  }

  protected failText() {
    return "TIME OVER";
  }

  /** 0–1 share of the stage goal. */
  abstract objective(): number;
  bonus(): number {
    return 0;
  }
  penalty(): number {
    return this.oops * 10;
  }
  speed(): number {
    return this.clear ? clamp((this.limit - this.tEnd) / (this.limit * 0.55), 0, 1) : 0;
  }
  breakdown(): Breakdown {
    return scoreOf(this.objective(), this.hits, this.shots, this.speed(), this.bonus(), this.penalty());
  }
  result(): Move {
    return { pts: this.breakdown().pts, hits: this.hits, shots: this.shots, heads: this.heads, saves: this.saves, oops: this.oops, clear: this.done && this.clear ? 1 : 0 };
  }

  protected abstract update(dt: number): void;
  protected abstract onFire(x: number, y: number): void;
  protected onTimeout() {}

  /** Tracer + muzzle event for a hit-scan shot. */
  protected tracer(x: number, y: number) {
    this.emit({ x, y, tracer: { x: MUZZLE.x, y: MUZZLE.y - 40 }, sfx: "shot" });
  }
  protected miss(x: number, y: number, surface: Burst = "spark") {
    this.emit({ x, y, hole: y < 520, burst: surface, burstN: 6 });
  }
}

/* ── 🪢 rescue ─────────────────────────────────────────────────────── */

export const BEAM_Y = 70;
export const WATER_Y = 470;
export const RAFT_Y = 458;

export interface Friend {
  ax: number;
  L0: number;
  A: number;
  w: number;
  ph: number;
  state: "hang" | "fall" | "saved" | "lost";
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  /** Rope length left on the beam after the cut. */
  stub: number;
  tState: number;
  ouch: number;
  rideOff: number;
  color: string;
}

export class RescueStage extends Stage {
  friends: Friend[] = [];
  d: number[] = [];
  raftP: number;
  raftPh: number;
  raftW: number;
  winchStop = Infinity;
  villain = { x: 36, P: 2.7, ph: 0, up: 1.1, dead: false, tDead: 0 };

  constructor(spec: StageSpec) {
    super(spec);
    const lv = this.lv;
    const r = this.rng;
    this.limit = 14;
    const n = lv < 0.45 ? 2 : 3;
    this.ammo = this.maxAmmo = n * 2 + 3;
    this.cooldownS = 0.22;
    const xs = n === 2 ? [128, 246] : [96, 190, 284];
    const colors = ["#38bdf8", "#f472b6", "#a3e635"];
    xs.forEach((x, i) => {
      const L0 = 110 + r() * 60;
      const reach = WATER_Y - BEAM_Y - 36;
      const T = 7.2 + r() * 4 - lv * 2.2 + i * 0.4;
      this.d.push((reach - L0) / T);
      this.friends.push({
        ax: x + (r() - 0.5) * 20,
        L0,
        A: 0.2 + r() * 0.18 + lv * 0.14,
        w: TAU / (2.7 - lv * 0.7 + r() * 0.5),
        ph: r() * TAU,
        state: "hang",
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        rot: 0,
        vr: 0,
        stub: 0,
        tState: 0,
        ouch: -9,
        rideOff: 0,
        color: colors[i],
      });
    });
    this.raftP = 3.7 - lv * 0.9 + r() * 0.4;
    this.raftPh = r() * TAU;
    this.raftW = 86 - lv * 26;
    this.villain.P = 2.8 - lv * 0.5;
    this.villain.ph = r() * this.villain.P;
    this.villain.up = 1.15 - lv * 0.35;
    for (let i = 0; i < this.friends.length; i++) this.place(i);
  }

  L(i: number) {
    return this.friends[i].L0 + this.d[i] * Math.min(this.t, this.winchStop);
  }
  theta(i: number, t = this.t) {
    const f = this.friends[i];
    return f.A * Math.sin(f.w * t + f.ph);
  }
  raftX(t = this.t) {
    return W / 2 + 108 * Math.sin((TAU * t) / this.raftP + this.raftPh);
  }
  /** 0 (hidden behind the winch) – 1 (fully up). */
  villainVis(t = this.t) {
    const v = this.villain;
    if (v.dead) return 0;
    const c = (t + v.ph) % v.P;
    const rise = 0.16;
    if (c < rise) return c / rise;
    if (c < v.up) return 1;
    if (c < v.up + rise) return 1 - (c - v.up) / rise;
    return 0;
  }
  villainHead() {
    return { x: this.villain.x, y: BEAM_Y - 34 - 16 * this.villainVis() + 16 };
  }

  private place(i: number) {
    const f = this.friends[i];
    if (f.state !== "hang") return;
    const th = this.theta(i);
    const L = this.L(i) + 8;
    f.x = f.ax + L * Math.sin(th);
    f.y = BEAM_Y + L * Math.cos(th);
    f.rot = -th;
  }

  /** Points along a hanging friend: rope end, head and body centre. */
  parts(i: number) {
    const f = this.friends[i];
    if (f.state === "hang") {
      const th = this.theta(i);
      const L = this.L(i);
      const sx = Math.sin(th);
      const cy = Math.cos(th);
      return { ropeEnd: { x: f.ax + (L - 26) * sx, y: BEAM_Y + (L - 26) * cy }, head: { x: f.ax + (L - 15) * sx, y: BEAM_Y + (L - 15) * cy }, body: { x: f.ax + (L + 8) * sx, y: BEAM_Y + (L + 8) * cy } };
    }
    const s = Math.sin(-f.rot);
    const c = Math.cos(-f.rot);
    return { ropeEnd: { x: f.x - 34 * s, y: f.y - 34 * c }, head: { x: f.x - 23 * s, y: f.y - 23 * c }, body: { x: f.x, y: f.y } };
  }

  objective() {
    return this.friends.filter((f) => f.state === "saved").length / this.friends.length;
  }
  bonus() {
    return this.villain.dead ? 6 + Math.min(1, this.heads) * 4 : 0;
  }
  protected failText() {
    return this.friends.some((f) => f.state === "saved") ? "일부 구출" : "구출 실패…";
  }

  protected update(dt: number) {
    const raftX = this.raftX();
    this.friends.forEach((f, i) => {
      f.tState += dt;
      if (f.state === "hang") {
        this.place(i);
        if (!this.done && f.y + 28 >= WATER_Y) this.lose(i, "꿀꺽!");
      } else if (f.state === "fall") {
        f.vy += 1050 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.rot += f.vr * dt;
        f.x = clamp(f.x, 14, W - 14);
        if (f.y + 28 >= RAFT_Y && !this.done) {
          if (Math.abs(f.x - raftX) <= this.raftW / 2 + 6) this.save(i, raftX);
          else this.lose(i, "첨벙!");
        }
      } else if (f.state === "saved") {
        f.x = this.raftX() + f.rideOff;
        f.y = RAFT_Y - 28;
        f.rot *= Math.max(0, 1 - dt * 8);
      }
    });
    if (!this.done && this.friends.every((f) => f.state === "saved" || f.state === "lost")) this.finish(this.friends.every((f) => f.state === "saved"));
  }

  private save(i: number, raftX: number) {
    const f = this.friends[i];
    f.state = "saved";
    f.tState = 0;
    f.rideOff = clamp(f.x - raftX, -this.raftW / 2 + 12, this.raftW / 2 - 12);
    this.saves++;
    const last = this.friends.every((g) => g.state !== "hang" && g.state !== "fall");
    this.emit({ x: f.x, y: RAFT_Y - 40, sfx: "saved", text: "구출!", size: "l", color: "#86efac", burst: "star", burstColor: "#fde047", burstN: 18, slow: last ? 0.7 : 0, zoom: last });
  }

  private lose(i: number, text: string) {
    const f = this.friends[i];
    f.state = "lost";
    f.tState = 0;
    this.emit({ x: f.x, y: WATER_Y, sfx: "chomp", text, size: "l", color: "#93c5fd", burst: "splash", burstN: 26, shake: 6 });
  }

  protected onTimeout() {
    this.friends.forEach((f, i) => {
      if (f.state === "hang") this.lose(i, "시간 초과");
    });
  }

  protected onFire(x: number, y: number) {
    this.tracer(x, y);
    // the villain on the winch
    const vh = this.villainHead();
    if (!this.villain.dead && this.villainVis() > 0.45 && dist(x, y, vh.x, vh.y) <= 15) {
      this.villain.dead = true;
      this.villain.tDead = this.t;
      this.winchStop = this.t;
      this.hits++;
      this.heads++;
      this.emit({ x: vh.x, y: vh.y, sfx: "headshot", text: "헤드샷!", size: "xl", marker: true, burst: "star", burstColor: "#f87171", burstN: 16, slow: 0.55, shake: 5 });
      this.emit({ x: 120, y: BEAM_Y + 30, text: "⚙️ 윈치 정지!", size: "s", color: "#fde68a" });
      return;
    }
    // friends' bodies first (a shot at the knot can graze the head)
    for (let i = 0; i < this.friends.length; i++) {
      const f = this.friends[i];
      if (f.state !== "hang" && f.state !== "fall") continue;
      const p = this.parts(i);
      if (dist(x, y, p.head.x, p.head.y) <= 12 || dist(x, y, p.body.x, p.body.y) <= 17) {
        this.oops++;
        f.ouch = this.t;
        this.emit({ x, y, sfx: "oops", text: "아야! 아군 사격", size: "m", color: "#fca5a5", burst: "star", burstColor: "#fecaca", burstN: 8, flash: "rgba(248,113,113,.25)", shake: 4 });
        return;
      }
    }
    // ropes
    let best = -1;
    let bestD = 10;
    let bestU = 0;
    for (let i = 0; i < this.friends.length; i++) {
      const f = this.friends[i];
      if (f.state !== "hang") continue;
      const p = this.parts(i);
      const s = segDist(x, y, f.ax, BEAM_Y, p.ropeEnd.x, p.ropeEnd.y);
      if (s.d < bestD && s.u > 0.04) {
        best = i;
        bestD = s.d;
        bestU = s.u;
      }
    }
    if (best >= 0) {
      const f = this.friends[best];
      const th = this.theta(best);
      const thd = f.A * f.w * Math.cos(f.w * this.t + f.ph);
      const L = this.L(best) + 8;
      const Ld = this.t < this.winchStop ? this.d[best] : 0;
      f.vx = L * Math.cos(th) * thd + Ld * Math.sin(th);
      f.vy = -L * Math.sin(th) * thd + Ld * Math.cos(th);
      f.vr = -thd * 0.8;
      f.stub = (L - 26) * bestU;
      f.state = "fall";
      f.tState = 0;
      this.hits++;
      this.emit({ x, y, sfx: "snap", text: "툭!", size: "m", color: "#fef3c7", marker: true, burst: "wood", burstColor: "#d6a35c", burstN: 10, slow: 0.45 });
      return;
    }
    this.miss(x, y, y > WATER_Y ? "splash" : y < BEAM_Y + 4 && y > BEAM_Y - 14 ? "wood" : "spark");
  }
}

/* ── 🍎 pipes ──────────────────────────────────────────────────────── */

export const PIPE_GY = 300;
export const PIPE_GUN_X = 330;
export const PIPE_BULLET_V = 1150;
export const PIPE_HALF = 18;
export const APPLE_X = 50;
export const APPLE_R = 19;

export type AppleType = "red" | "gold" | "poison";
export interface Pipe {
  x: number;
  amp: number;
  w: number;
  ph: number;
  gap: number;
}
export interface Bullet {
  x: number;
  y: number;
  live: boolean;
  /** Stuck in pipe #, or −1 = flying / wall. */
  stuck: number;
}

export class PipesStage extends Stage {
  pipes: Pipe[] = [];
  bullets: Bullet[] = [];
  queue: AppleType[];
  cur: { type: AppleType; state: "in" | "live" | "hit" | "leave"; tState: number } | null = null;
  gapWait = 0;
  needed: number;
  got = 0;
  tAmp: number;
  tW: number;
  tPh: number;
  gold = false;

  constructor(spec: StageSpec) {
    super(spec);
    const lv = this.lv;
    const r = this.rng;
    this.limit = 13;
    this.ammo = this.maxAmmo = lv < 0.4 ? 7 : 6;
    this.cooldownS = 0.28;
    const n = lv < 0.45 ? 2 : 3;
    // One shared rhythm, phased so the openings travel with the bullet: a shot
    // that slips through the first gap finds the next ones opening in turn.
    // Harder stages knock the pipes slightly out of step (so you must read them all).
    const w = TAU / (2.1 + r() * 0.7 - lv * 0.5);
    const ph0 = r() * TAU;
    const start = PIPE_GUN_X - 30;
    const amp = 46 + lv * 50 + r() * 12;
    for (let i = 0; i < n; i++) {
      const x = n === 2 ? [140, 236][i] : [118, 186, 254][i];
      const travel = (start - (x + PIPE_HALF)) / PIPE_BULLET_V;
      this.pipes.push({ x, amp: amp + (r() - 0.5) * 10, w, ph: ph0 - w * travel + (r() - 0.5) * (0.15 + lv * 0.45), gap: 104 - lv * 30 });
    }
    this.queue = lv >= 0.3 ? ["red", "red", "poison", "gold"] : ["red", "red", "gold"];
    this.needed = this.queue.filter((q) => q !== "poison").length;
    // the apple bobs on the same beat, so every open gap can line up with it — off by a hair on harder stages
    this.tAmp = 28 + lv * 60;
    this.tW = w;
    this.tPh = ph0 - w * ((start - (APPLE_X + APPLE_R)) / PIPE_BULLET_V) + (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * lv * 0.7;
    this.spawn();
  }

  gapC(p: Pipe, t = this.t) {
    return PIPE_GY + p.amp * Math.sin(p.w * t + p.ph);
  }
  appleY(t = this.t) {
    return PIPE_GY + this.tAmp * Math.sin(this.tW * t + this.tPh);
  }

  private spawn() {
    const type = this.queue.shift();
    this.cur = type ? { type, state: "in", tState: 0 } : null;
  }

  objective() {
    return this.got / this.needed;
  }
  bonus() {
    return this.gold ? 5 : 0;
  }
  penalty() {
    return this.oops * 12;
  }
  protected failText() {
    return this.ammo <= 0 ? "탄약 소진" : "TIME OVER";
  }

  protected update(dt: number) {
    const c = this.cur;
    if (c) {
      c.tState += dt;
      if (c.state === "in" && c.tState >= 0.4) {
        c.state = "live";
        c.tState = 0;
      } else if (c.state === "live" && c.type === "poison" && c.tState >= 2.1) {
        c.state = "leave";
        c.tState = 0;
        this.emit({ x: APPLE_X, y: this.appleY(), text: "독사과 통과 👍", size: "s", color: "#d8b4fe" });
      } else if ((c.state === "hit" && c.tState >= 0.55) || (c.state === "leave" && c.tState >= 0.4)) {
        if (!this.done) this.spawn();
        else this.cur = null;
      }
    }
    for (const b of this.bullets) {
      if (!b.live) continue;
      const prev = b.x;
      b.x -= PIPE_BULLET_V * dt;
      for (let i = 0; i < this.pipes.length; i++) {
        const p = this.pipes[i];
        const edge = p.x + PIPE_HALF;
        if (prev > edge && b.x <= edge && Math.abs(b.y - this.gapC(p)) > p.gap / 2 - 4) {
          b.live = false;
          b.stuck = i;
          b.x = edge - 2;
          b.y = b.y - this.gapC(p);
          this.emit({ x: edge, y: PIPE_GY, sfx: "ting", burst: "spark", burstN: 9, text: "팅!", size: "s", color: "#e5e7eb" });
          break;
        }
      }
      if (!b.live || this.done) continue;
      const cur = this.cur;
      if (cur && cur.state === "live" && prev > APPLE_X + APPLE_R && b.x <= APPLE_X + APPLE_R && Math.abs(b.y - this.appleY()) <= APPLE_R + 3) {
        b.live = false;
        cur.state = "hit";
        cur.tState = 0;
        const y = this.appleY();
        if (cur.type === "poison") {
          this.oops++;
          this.emit({ x: APPLE_X, y, sfx: "oops", text: "독사과! -12", size: "l", color: "#d8b4fe", burst: "juice", burstColor: "#a855f7", burstN: 22, flash: "rgba(168,85,247,.25)", shake: 5 });
        } else {
          this.hits++;
          this.got++;
          const isGold = cur.type === "gold";
          if (isGold) this.gold = true;
          const last = this.got >= this.needed;
          this.emit({
            x: APPLE_X,
            y,
            sfx: isGold ? "gold" : "apple",
            text: isGold ? "황금 사과!" : "명중!",
            size: isGold ? "xl" : "l",
            color: isGold ? "#fde047" : "#fff",
            marker: true,
            burst: "juice",
            burstColor: isGold ? "#facc15" : "#ef4444",
            burstN: 24,
            slow: last ? 0.8 : 0.3,
            zoom: last,
          });
          if (last) this.finish(true);
        }
        continue;
      }
      if (b.x < 12) {
        b.live = false;
        b.stuck = -1;
        this.emit({ x: 12, y: b.y, hole: true, burst: "debris", burstN: 6, sfx: "thunk" });
      }
    }
    if (!this.done && this.ammo <= 0 && !this.bullets.some((b) => b.live)) this.finish(false);
  }

  protected onFire() {
    this.bullets.push({ x: PIPE_GUN_X - 30, y: PIPE_GY, live: true, stuck: -1 });
    this.emit({ x: PIPE_GUN_X - 34, y: PIPE_GY, sfx: "shotHeavy", shake: 2 });
  }
}

/* ── 🥫 juggle ─────────────────────────────────────────────────────── */

export const GROUND_Y = 492;

export class JuggleStage extends Stage {
  can = { x: W / 2, y: GROUND_Y - 18, vx: 0, vy: 0, rot: 0, vr: 0, up: false, down: false, tDown: 0 };
  goal: number;
  combo = 0;
  g: number;

  constructor(spec: StageSpec) {
    super(spec);
    this.limit = 12;
    this.cooldownS = 0.12;
    this.goal = 8 + Math.round(this.lv * 5);
    this.g = 1000 + this.lv * 320;
  }

  objective() {
    return Math.min(1, this.hits / this.goal);
  }
  bonus() {
    return Math.min(10, Math.max(0, this.hits - this.goal) * 2) + Math.min(5, this.heads);
  }
  speed() {
    // survival instead of speed: still juggling at the bell
    if (this.hits < this.goal) return 0;
    return this.can.down ? 0.4 : 1;
  }
  protected failText() {
    return this.hits >= this.goal ? "깡통 착지" : "깡!… 떨어졌다";
  }

  protected update(dt: number) {
    const c = this.can;
    if (!c.up && !c.down && this.t >= 0.5) {
      c.up = true;
      c.vx = (this.rng() - 0.5) * 90;
      c.vy = -920;
      c.vr = (this.rng() - 0.5) * 8;
      this.emit({ x: c.x, y: c.y, sfx: "toss", text: "던졌다!", size: "s", color: "#e5e7eb" });
    }
    if (!c.up || c.down) return;
    c.vy += this.g * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.rot += c.vr * dt;
    if (c.x < 22 || c.x > W - 22) {
      c.x = clamp(c.x, 22, W - 22);
      c.vx = -c.vx * 0.8;
      this.emit({ x: c.x, y: c.y, sfx: "clank", burst: "spark", burstN: 5 });
    }
    if (c.y < 34) {
      c.y = 34;
      c.vy = Math.abs(c.vy) * 0.4;
    }
    if (c.y >= GROUND_Y - 18) {
      c.y = GROUND_Y - 18;
      c.down = true;
      c.tDown = this.t;
      c.vy = 0;
      this.emit({ x: c.x, y: GROUND_Y, sfx: "clank", burst: "debris", burstN: 10, shake: 3 });
      if (!this.done) this.finish(this.hits >= this.goal);
    }
  }

  protected onTimeout() {
    // ringing out while the can is still up = survived
    if (this.hits >= this.goal && !this.can.down) this.finish(true);
  }

  protected onFire(x: number, y: number) {
    this.tracer(x, y);
    const c = this.can;
    if (c.up && !c.down && dist(x, y, c.x, c.y) <= 26) {
      this.hits++;
      this.combo++;
      const center = dist(x, y, c.x, c.y) <= 7;
      if (center) this.heads++;
      // kick it up to just under the top of the screen — a low hit gives a big lift
      c.vy = -Math.sqrt(2 * this.g * Math.max(110, Math.min(250, c.y - 70)));
      c.vx = clamp(c.vx * 0.4 + (c.x - x) * 11 + (this.rng() - 0.5) * 50, -280, 280);
      c.vr = (c.x - x) * 0.6 + (this.rng() - 0.5) * 6;
      const goalNow = this.hits === this.goal;
      this.emit({
        x,
        y,
        sfx: center ? "headshot" : "can",
        combo: this.hits,
        text: goalNow ? "목표 달성!" : center ? "정중앙!" : undefined,
        size: goalNow ? "l" : "m",
        color: goalNow ? "#86efac" : "#fde047",
        marker: true,
        burst: "spark",
        burstColor: "#fde68a",
        burstN: 10,
        slow: goalNow ? 0.4 : 0,
      });
      return;
    }
    this.miss(x, y);
  }
}

/* ── 🤠 saloon ─────────────────────────────────────────────────────── */

export const WINDOWS = [
  { x: 72, y: 196 },
  { x: 180, y: 196 },
  { x: 288, y: 196 },
  { x: 72, y: 352 },
  { x: 180, y: 352 },
  { x: 288, y: 352 },
];

export type PopType = "bandit" | "civilian" | "hostage";
export interface Pop {
  w: number;
  type: PopType;
  t0: number;
  dur: number;
  state: "wait" | "up" | "down" | "gone" | "fled";
  tState: number;
  look: number;
  /** Hostage pairs: bandit's peek phase. */
  peek: number;
}

export class SaloonStage extends Stage {
  pops: Pop[] = [];
  down = 0;
  bandits = 0;
  hurt = 0;

  constructor(spec: StageSpec) {
    super(spec);
    const lv = this.lv;
    const r = this.rng;
    this.limit = 14;
    this.cooldownS = 0.17;
    const count = 11 + Math.round(lv * 3);
    this.ammo = this.maxAmmo = count + 6;
    const span = this.limit - 2.4;
    const busy: number[] = WINDOWS.map(() => -9);
    for (let i = 0; i < count; i++) {
      const t0 = 0.6 + (span * i) / count + (r() - 0.5) * 0.35;
      const dur = 1.75 - lv * 0.55 + r() * 0.2;
      const free = WINDOWS.map((_, w) => w).filter((w) => busy[w] < t0 - 0.2);
      const w = free.length ? free[Math.floor(r() * free.length)] : Math.floor(r() * WINDOWS.length);
      busy[w] = t0 + dur + 0.3;
      const roll = r();
      const type: PopType = i === 0 ? "bandit" : roll < (lv >= 0.25 ? 0.14 : 0) ? "hostage" : roll < 0.4 ? "civilian" : "bandit";
      if (type !== "civilian") this.bandits++;
      this.pops.push({ w, type, t0, dur, state: "wait", tState: 0, look: r(), peek: r() * TAU });
    }
  }

  /** 0–1 how far a pop has risen into its window. */
  rise(p: Pop) {
    if (p.state === "up") return Math.min(1, p.tState / 0.16);
    if (p.state === "down" || p.state === "fled") return Math.max(0, 1 - p.tState / 0.25);
    return 0;
  }
  /** Hostage pair: bandit head x offset from the window centre. */
  peekX(p: Pop, t = this.t) {
    return 21 * Math.sin(p.peek + (t - p.t0) * 4.2);
  }

  objective() {
    return this.bandits ? this.down / this.bandits : 1;
  }
  bonus() {
    return Math.min(6, this.heads);
  }
  penalty() {
    return this.oops * 10 + this.hurt * 4;
  }
  protected failText() {
    return this.hurt ? `${this.hurt}명 놓침` : "TIME OVER";
  }

  protected update(dt: number) {
    for (const p of this.pops) {
      p.tState += dt;
      if (p.state === "wait" && this.t >= p.t0 && !this.done) {
        p.state = "up";
        p.tState = 0;
        if (p.type === "hostage") this.emit({ x: WINDOWS[p.w].x, y: WINDOWS[p.w].y - 64, text: "인질!", size: "s", color: "#fcd34d", sfx: "gasp" });
        else this.emit({ x: WINDOWS[p.w].x, y: WINDOWS[p.w].y, sfx: "shutter" });
      } else if (p.state === "up" && p.tState >= p.dur) {
        if (p.type === "civilian") {
          p.state = "gone";
          p.tState = 0;
        } else {
          p.state = "fled";
          p.tState = 0;
          this.hurt++;
          this.emit({ x: WINDOWS[p.w].x, y: WINDOWS[p.w].y, sfx: "enemyShot", text: "탕! 반격", size: "m", color: "#f87171", flash: "rgba(239,68,68,.3)", shake: 7, crack: true });
        }
      }
    }
    if (!this.done && this.pops.every((p) => p.state !== "wait" && p.state !== "up")) this.finish(this.down === this.bandits && this.oops === 0);
  }

  protected onTimeout() {
    for (const p of this.pops) if (p.state === "wait") p.state = "gone";
  }

  protected onFire(x: number, y: number) {
    this.tracer(x, y);
    for (const p of this.pops) {
      if (p.state !== "up" || this.rise(p) < 0.6) continue;
      const wx = WINDOWS[p.w].x;
      const wy = WINDOWS[p.w].y;
      if (Math.abs(x - wx) > 40 || y < wy - 50 || y > wy + 48) continue;
      if (p.type === "hostage") {
        const hx = wx + this.peekX(p);
        const hy = wy - 24;
        const onHostage = dist(x, y, wx, wy - 16) <= 12 || (Math.abs(x - wx) <= 17 && y > wy - 4 && y < wy + 44);
        if (dist(x, y, hx, hy) <= 10 && !onHostage) {
          this.knock(p, true, x, y);
          this.saves++;
          this.emit({ x: wx, y: wy + 30, text: "인질 구출!", size: "m", color: "#86efac", sfx: "saved" });
          return;
        }
        if (onHostage) {
          this.oops++;
          this.emit({ x, y, sfx: "oops", text: "인질이에요!", size: "m", color: "#fca5a5", flash: "rgba(248,113,113,.25)", shake: 4, burst: "star", burstColor: "#fecaca", burstN: 8 });
          return;
        }
        continue;
      }
      const head = dist(x, y, wx, wy - 18) <= 13;
      const body = Math.abs(x - wx) <= 19 && y >= wy - 6 && y <= wy + 44;
      if (!head && !body) continue;
      if (p.type === "civilian") {
        this.oops++;
        p.state = "down";
        p.tState = 0;
        this.emit({ x, y, sfx: "oops", text: "시민이에요!", size: "m", color: "#fca5a5", flash: "rgba(248,113,113,.25)", shake: 4, burst: "star", burstColor: "#fecaca", burstN: 8 });
        return;
      }
      this.knock(p, head, x, y);
      return;
    }
    this.miss(x, y, "wood");
  }

  private knock(p: Pop, head: boolean, x: number, y: number) {
    p.state = "down";
    p.tState = 0;
    this.hits++;
    this.down++;
    if (head) this.heads++;
    const last = this.down === this.bandits;
    this.emit({
      x,
      y,
      sfx: head ? "headshot" : "hit",
      text: head ? "헤드샷!" : "명중!",
      size: head ? "xl" : "m",
      color: "#fff",
      marker: true,
      burst: "star",
      burstColor: head ? "#f87171" : "#fde68a",
      burstN: head ? 16 : 9,
      slow: last ? 0.8 : head ? 0.35 : 0,
      zoom: last,
      shake: head ? 4 : 2,
    });
  }
}

/* ── 🍉 fruit ──────────────────────────────────────────────────────── */

export type FruitType = "melon" | "orange" | "apple" | "kiwi" | "bomb" | "golden";
export interface Fruit {
  type: FruitType;
  t0: number;
  x0: number;
  vx: number;
  vy: number;
  state: "wait" | "fly" | "hit" | "gone";
  x: number;
  y: number;
  tHit: number;
  r: number;
}
export const FRUIT_G = 900;
export const FRUIT_R: Record<FruitType, number> = { melon: 27, orange: 21, apple: 21, kiwi: 19, bomb: 21, golden: 20 };
export const FRUIT_COLOR: Record<FruitType, string> = { melon: "#ef4444", orange: "#fb923c", apple: "#fde68a", kiwi: "#84cc16", bomb: "#94a3b8", golden: "#facc15" };

export class FruitStage extends Stage {
  fruits: Fruit[] = [];
  total = 0;
  got = 0;
  bombs = 0;
  combo = 0;
  maxCombo = 0;
  lastHitT = -9;
  gold = false;

  constructor(spec: StageSpec) {
    super(spec);
    const lv = this.lv;
    const r = this.rng;
    this.limit = 13;
    this.cooldownS = 0.13;
    const n = 11 + Math.round(lv * 5);
    const span = this.limit - 2.8;
    const kinds: FruitType[] = ["melon", "orange", "apple", "kiwi"];
    const goldAt = 3 + Math.floor(r() * (n - 4));
    let t = 0.5;
    for (let i = 0; i < n; i++) {
      const pair = lv > 0.4 && r() < 0.25 && i > 0;
      if (!pair) t = 0.5 + (span * i) / n + (r() - 0.5) * 0.25;
      const x0 = 40 + r() * 280;
      const apex = 170 + r() * 130;
      const vy = -Math.sqrt(2 * FRUIT_G * (H + 20 - apex));
      const type: FruitType = i === goldAt ? "golden" : i > 1 && r() < 0.12 + lv * 0.12 ? "bomb" : kinds[Math.floor(r() * kinds.length)];
      if (type !== "bomb") this.total++;
      this.fruits.push({ type, t0: t, x0, vx: (W / 2 - x0) / 1.9 + (r() - 0.5) * 60, vy, state: "wait", x: x0, y: H + 20, tHit: 0, r: FRUIT_R[type] });
    }
    this.ammo = this.maxAmmo = this.total + 5;
  }

  objective() {
    return this.total ? this.got / this.total : 1;
  }
  bonus() {
    return (this.gold ? 5 : 0) + (this.maxCombo >= 3 ? 3 : 0);
  }
  penalty() {
    return this.oops * 12;
  }
  protected failText() {
    return `${this.got}/${this.total} 명중`;
  }

  protected update(dt: number) {
    for (const f of this.fruits) {
      if (f.state === "wait" && this.t >= f.t0 && !this.done) {
        f.state = "fly";
        if (f.type === "bomb") this.emit({ x: f.x0, y: H - 30, sfx: "fuse" });
        else this.emit({ x: f.x0, y: H - 30, sfx: "toss" });
      }
      if (f.state === "fly" || f.state === "hit") {
        const tt = this.t - f.t0;
        if (f.state === "fly") {
          f.x = f.x0 + f.vx * tt;
          f.y = H + 20 + f.vy * tt + 0.5 * FRUIT_G * tt * tt;
          if (tt > 0.3 && f.y > H + 30) f.state = "gone";
        } else {
          f.tHit += dt;
        }
      }
    }
    if (!this.done && this.fruits.every((f) => f.state === "gone" || f.state === "hit")) this.finish(this.got === this.total && this.oops === 0);
  }

  protected onTimeout() {
    for (const f of this.fruits) if (f.state === "wait") f.state = "gone";
  }

  protected onFire(x: number, y: number) {
    this.tracer(x, y);
    // topmost (latest launched) first
    for (let i = this.fruits.length - 1; i >= 0; i--) {
      const f = this.fruits[i];
      if (f.state !== "fly" || dist(x, y, f.x, f.y) > f.r + 2) continue;
      f.state = "hit";
      f.tHit = 0;
      if (f.type === "bomb") {
        this.oops++;
        this.bombs++;
        this.combo = 0;
        this.emit({ x: f.x, y: f.y, sfx: "boom", text: "펑! 폭탄", size: "l", color: "#fca5a5", burst: "fire", burstN: 34, flash: "rgba(255,255,255,.55)", shake: 12 });
        return;
      }
      this.hits++;
      this.got++;
      this.combo = this.t - this.lastHitT <= 0.75 ? this.combo + 1 : 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.lastHitT = this.t;
      const gold = f.type === "golden";
      if (gold) this.gold = true;
      if (dist(x, y, f.x, f.y) <= 6) this.heads++;
      const last = this.got === this.total;
      this.emit({
        x: f.x,
        y: f.y,
        sfx: gold ? "gold" : "splat",
        text: gold ? "황금 과일!" : this.combo >= 2 ? `${this.combo}연속!` : undefined,
        size: gold ? "l" : "m",
        color: gold ? "#fde047" : "#fff",
        combo: this.combo >= 2 ? this.combo : undefined,
        marker: true,
        burst: "juice",
        burstColor: FRUIT_COLOR[f.type],
        burstN: 20,
        slow: last ? 0.7 : gold ? 0.4 : 0,
        zoom: last,
      });
      return;
    }
    this.miss(x, y, "spark");
  }
}

/* ── 🛸 ufo ────────────────────────────────────────────────────────── */

export class UfoStage extends Stage {
  ufo = { x: W / 2, y: 120, hp: 5, maxHp: 5, state: "fly" as "fly" | "boom" | "away", tState: 0, hitFlash: -9 };
  cow = { x: W / 2, y: 452, state: "beam" as "beam" | "fall" | "safe" | "taken", vy: 0, rot: 0, tState: 0 };
  w1: number;
  w2: number;
  ph1: number;
  ph2: number;
  tAbduct: number;
  shieldP: number;
  shieldOn: number;
  shieldPh: number;

  constructor(spec: StageSpec) {
    super(spec);
    const lv = this.lv;
    const r = this.rng;
    this.limit = 14;
    this.cooldownS = 0.18;
    this.ufo.hp = this.ufo.maxHp = 4 + Math.round(lv * 2);
    this.ammo = this.maxAmmo = this.ufo.maxHp + 8;
    this.w1 = TAU / (3.4 - lv * 1.1 + r() * 0.4);
    this.w2 = TAU / (1.3 + r() * 0.5);
    this.ph1 = r() * TAU;
    this.ph2 = r() * TAU;
    this.tAbduct = 10.5 - lv * 2.2 + r();
    this.shieldP = 2.3 - lv * 0.3;
    this.shieldOn = 0.5 + lv * 0.4;
    this.shieldPh = r() * 2;
    this.placeUfo();
    this.cow.x = this.ufo.x;
  }

  /** Where the flying saucer is at time t. */
  ufoAt(t = this.t) {
    return { x: W / 2 + 112 * Math.sin(this.w1 * t + this.ph1) + 22 * Math.sin(this.w2 * t + this.ph2), y: 118 + 16 * Math.sin(this.w2 * 0.7 * t + this.ph1) };
  }
  private placeUfo() {
    if (this.ufo.state !== "fly") return;
    const p = this.ufoAt();
    this.ufo.x = p.x;
    this.ufo.y = p.y;
  }
  shielded(t = this.t) {
    return this.ufo.state === "fly" && (t + this.shieldPh) % this.shieldP < this.shieldOn;
  }
  core() {
    return { x: this.ufo.x, y: this.ufo.y - 15 };
  }
  cowLift(t = this.t) {
    return clamp((t - 0.8) / this.tAbduct, 0, 1);
  }

  objective() {
    if (this.ufo.state === "boom" && this.cow.state !== "taken") return 1;
    return (0.6 * (this.ufo.maxHp - this.ufo.hp)) / this.ufo.maxHp;
  }
  protected failText() {
    return this.cow.state === "taken" ? "납치당했다…" : "TIME OVER";
  }

  protected update(dt: number) {
    const u = this.ufo;
    const c = this.cow;
    u.tState += dt;
    c.tState += dt;
    if (u.state === "fly") this.placeUfo();
    else if (u.state === "away") {
      u.y -= 520 * dt;
      u.x += 160 * dt;
    }
    if (c.state === "beam") {
      c.x += (u.x - c.x) * Math.min(1, dt * 2.6);
      c.y = lerp(452, u.y + 34, Math.pow(this.cowLift(), 1.15));
      c.rot = Math.sin(this.t * 3) * 0.25;
      if (!this.done && this.cowLift() >= 1) {
        c.state = "taken";
        u.state = "away";
        u.tState = 0;
        this.emit({ x: u.x, y: u.y, sfx: "ufoAway", text: "음메에~ (납치)", size: "m", color: "#c4b5fd" });
        this.finish(false);
      }
    } else if (c.state === "fall") {
      c.vy += 900 * dt;
      c.y += c.vy * dt;
      c.rot += dt * 5;
      if (c.y >= 452) {
        c.y = 452;
        c.state = "safe";
        c.tState = 0;
        c.rot = 0;
        this.saves++;
        this.emit({ x: c.x, y: 440, sfx: "moo", text: "음메~ 무사!", size: "m", color: "#86efac", burst: "star", burstColor: "#fde68a", burstN: 14 });
        if (!this.done) this.finish(true);
      }
    } else if (c.state === "taken") {
      c.x = u.x;
      c.y = u.y + 20;
    }
  }

  protected onFire(x: number, y: number) {
    this.tracer(x, y);
    const u = this.ufo;
    const c = this.cow;
    if (u.state !== "fly") return;
    const core = this.core();
    if (c.state === "beam" && Math.abs(x - c.x) <= 24 && Math.abs(y - c.y) <= 18) {
      this.oops++;
      this.emit({ x, y, sfx: "oops", text: "음메?! 아군 사격", size: "m", color: "#fca5a5", flash: "rgba(248,113,113,.25)", shake: 4, burst: "star", burstColor: "#fecaca", burstN: 8 });
      return;
    }
    if (dist(x, y, core.x, core.y) <= 14) {
      if (this.shielded()) {
        this.emit({ x, y, sfx: "ting", text: "보호막!", size: "s", color: "#a5f3fc", burst: "spark", burstColor: "#67e8f9", burstN: 8 });
        return;
      }
      this.hits++;
      if (dist(x, y, core.x, core.y) <= 6) this.heads++;
      u.hp--;
      u.hitFlash = this.t;
      if (u.hp <= 0) {
        u.state = "boom";
        u.tState = 0;
        c.state = "fall";
        c.vy = 0;
        this.emit({ x: u.x, y: u.y, sfx: "ufoBoom", text: "격추!", size: "xl", color: "#fde047", marker: true, burst: "fire", burstN: 46, flash: "rgba(255,255,255,.6)", shake: 14, slow: 0.9, zoom: true });
        this.emit({ x: u.x, y: u.y, burst: "debris", burstColor: "#cbd5e1", burstN: 18 });
        return;
      }
      this.emit({ x, y, sfx: "zap", text: `크리티컬! ${u.maxHp - u.hp}/${u.maxHp}`, size: "m", color: "#a5f3fc", marker: true, burst: "spark", burstColor: "#67e8f9", burstN: 12, shake: 3 });
      return;
    }
    if (Math.abs(x - u.x) <= 60 && Math.abs(y - u.y) <= 18) {
      this.emit({ x, y, sfx: "ting", burst: "spark", burstN: 7 });
      return;
    }
    this.miss(x, y, y > 452 ? "debris" : "spark");
  }
}

export function makeStage(spec: StageSpec): Stage {
  switch (spec.kind) {
    case "rescue":
      return new RescueStage(spec);
    case "pipes":
      return new PipesStage(spec);
    case "juggle":
      return new JuggleStage(spec);
    case "saloon":
      return new SaloonStage(spec);
    case "fruit":
      return new FruitStage(spec);
    default:
      return new UfoStage(spec);
  }
}

/** Fixed sim step. */
export const SIM_DT = 1 / 120;
