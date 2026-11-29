import type { Move } from "./engine";
import {
  APPLE_R,
  APPLE_X,
  BEAM_Y,
  FruitStage,
  JuggleStage,
  makeStage,
  PIPE_BULLET_V,
  PIPE_HALF,
  PIPE_GUN_X,
  PIPE_GY,
  PipesStage,
  RAFT_Y,
  RescueStage,
  SaloonStage,
  SIM_DT,
  UfoStage,
  WINDOWS,
  type Stage,
} from "./sim";
import type { StageSpec } from "./stages";

/**
 * A scripted shooter that plays a real stage (rulebook §7). Bots use it with
 * a skill below 1 — they really play the same seeded stage you do, with a
 * human-like reaction delay, aim wobble, timing error and the odd panic shot
 * at a civilian or a bomb — and the tests use skill 1 as an "oracle" to
 * prove every stage can be cleared.
 */

export interface Shooter {
  /** 0 (Lv.1) – 1 (oracle). */
  skill: number;
  rng: () => number;
}

function gauss(rng: () => number): number {
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface Knobs {
  aim: number;
  think: number;
  react: number;
  timing: number;
  misId: number;
  margin: number;
  impatient: number;
  /** Seconds the tap lands behind a moving target (touch + motor latency). */
  lag: number;
}

export function knobsFor(skill: number): Knobs {
  const s = Math.max(0, Math.min(1, skill));
  const perfect = s >= 1;
  return {
    aim: perfect ? 0 : lerp(11, 2.6, s),
    think: perfect ? SIM_DT : lerp(0.34, 0.07, s),
    react: perfect ? 0 : lerp(0.62, 0.2, s),
    timing: perfect ? 0 : lerp(0.24, 0.03, s),
    misId: perfect ? 0 : lerp(0.2, 0.012, s),
    margin: perfect ? 3 : lerp(-2, 5, s),
    impatient: perfect ? 0 : lerp(0.2, 0.015, s),
    lag: perfect ? 0 : lerp(0.075, 0.018, s),
  };
}

/** Run one stage start to finish with a scripted shooter. */
export function playStage(spec: StageSpec, sh: Shooter): Move {
  const st = makeStage(spec);
  const k = knobsFor(sh.skill);
  let nextThink = k.think * sh.rng();
  const seen = new Map<unknown, number>();
  for (let i = 0; i < 20 * 120 && !st.done; i++) {
    st.step(SIM_DT);
    st.takeEvents();
    if (st.t < nextThink || st.cooldown > 0 || st.done) continue;
    nextThink = st.t + k.think * (0.6 + 0.8 * sh.rng());
    const lag = Math.abs(gauss(sh.rng)) * k.lag;
    const shot = decide(st, k, sh.rng, seen, lag);
    if (shot) st.fire(shot.x + gauss(sh.rng) * k.aim, shot.y + gauss(sh.rng) * k.aim);
  }
  return st.result();
}

type Aim = { x: number; y: number } | null;

/** First time this target was noticed; true once the reaction delay has passed. */
function reacted(seen: Map<unknown, number>, key: unknown, t: number, react: number): boolean {
  if (!seen.has(key)) seen.set(key, t);
  return t - seen.get(key)! >= react;
}

function decide(st: Stage, k: Knobs, rng: () => number, seen: Map<unknown, number>, lag: number): Aim {
  if (st instanceof RescueStage) return rescue(st, k, rng, seen, lag);
  if (st instanceof PipesStage) return pipes(st, k, rng);
  if (st instanceof JuggleStage) return juggle(st, rng, lag);
  if (st instanceof SaloonStage) return saloon(st, k, rng, seen, lag);
  if (st instanceof FruitStage) return fruit(st, k, rng, seen, lag);
  if (st instanceof UfoStage) return ufo(st, k, rng, seen, lag);
  return null;
}

function rescue(st: RescueStage, k: Knobs, rng: () => number, seen: Map<unknown, number>, lag: number): Aim {
  if (!st.villain.dead && st.villainVis() > 0.9 && reacted(seen, `v${Math.floor((st.t + st.villain.ph) / st.villain.P)}`, st.t, k.react)) {
    const h = st.villainHead();
    return { x: h.x, y: h.y };
  }
  const h = 1e-3;
  for (let i = 0; i < st.friends.length; i++) {
    const f = st.friends[i];
    if (f.state !== "hang") continue;
    const p = st.parts(i);
    // release velocity by finite difference of the hanging position
    const th0 = st.theta(i);
    const th1 = st.theta(i, st.t + h);
    const L = st.L(i) + 8;
    const vx = (L * (Math.sin(th1) - Math.sin(th0))) / h;
    const vy = (L * (Math.cos(th1) - Math.cos(th0))) / h;
    const drop = RAFT_Y - 28 - p.body.y;
    const tau = (-vy + Math.sqrt(Math.max(0, vy * vy + 2 * 1050 * drop))) / 1050;
    const xl = p.body.x + vx * tau;
    const raft = st.raftX(st.t + tau + gauss(rng) * k.timing);
    const urgent = p.body.y + 28 > RAFT_Y - 50;
    if (Math.abs(xl - raft) <= st.raftW / 2 - k.margin || (urgent && rng() < k.impatient * 3)) {
      // where the rope *was* when the finger landed
      const thl = st.theta(i, st.t - lag);
      const r = (st.L(i) - 26) * 0.55;
      return { x: f.ax + r * Math.sin(thl), y: BEAM_Y + r * Math.cos(thl) };
    }
  }
  return null;
}

function pipes(st: PipesStage, k: Knobs, rng: () => number): Aim {
  const c = st.cur;
  if (!c || st.bullets.some((b) => b.live)) return null;
  const start = PIPE_GUN_X - 30;
  const err = gauss(rng) * k.timing;
  const clearPipes = st.pipes.every((p) => {
    const tp = st.t + (start - (p.x + PIPE_HALF)) / PIPE_BULLET_V + err;
    return Math.abs(PIPE_GY - st.gapC(p, tp)) <= p.gap / 2 - 4 - k.margin;
  });
  const ta = st.t + (start - (APPLE_X + APPLE_R)) / PIPE_BULLET_V + err;
  const appleOk = c.state === "live" && Math.abs(PIPE_GY - st.appleY(ta)) <= APPLE_R - Math.max(0, k.margin);
  const wantIt = c.type !== "poison" || rng() < k.misId;
  if ((clearPipes && appleOk && wantIt) || rng() < k.impatient * 0.25) return { x: 0, y: 0 };
  return null;
}

function juggle(st: JuggleStage, rng: () => number, lag: number): Aim {
  const c = st.can;
  if (!c.up || c.down) return null;
  if (c.vy > -60 && c.y > 100 + rng() * 90) return { x: c.x - c.vx * lag, y: c.y - c.vy * lag };
  return null;
}

function saloon(st: SaloonStage, k: Knobs, rng: () => number, seen: Map<unknown, number>, lag: number): Aim {
  for (const p of st.pops) {
    if (p.state !== "up" || st.rise(p) < 1 || !reacted(seen, p, st.t, k.react)) continue;
    const w = WINDOWS[p.w];
    if (p.type === "civilian") {
      if (!seen.has(`c${p.t0}`)) {
        seen.set(`c${p.t0}`, 1);
        if (rng() < k.misId * 2) return { x: w.x, y: w.y + 10 };
      }
      continue;
    }
    if (p.type === "hostage") {
      const px = st.peekX(p);
      if (Math.abs(px) >= 17) {
        const was = st.peekX(p, st.t - lag);
        return { x: w.x + was + Math.sign(was) * 1.5, y: w.y - 24 };
      }
      continue;
    }
    return k.aim < 5 ? { x: w.x, y: w.y - 18 } : { x: w.x, y: w.y + 12 };
  }
  return null;
}

function fruit(st: FruitStage, k: Knobs, rng: () => number, seen: Map<unknown, number>, lag: number): Aim {
  let best: Aim = null;
  let bestY = Infinity;
  for (const f of st.fruits) {
    if (f.state !== "fly" || f.y > 600 || !reacted(seen, f, st.t, k.react * 0.8)) continue;
    if (f.type === "bomb") {
      if (!seen.has(`b${f.t0}`)) {
        seen.set(`b${f.t0}`, 1);
        if (rng() < k.misId) return { x: f.x, y: f.y };
      }
      continue;
    }
    // the one closest to falling out first
    const tt = st.t - f.t0;
    const falling = f.vy + 900 * tt > 0;
    const key = falling ? -f.y : f.y + 1000;
    if (key < bestY) {
      bestY = key;
      const tl = tt - lag;
      best = { x: f.x0 + f.vx * tl, y: 660 + f.vy * tl + 0.5 * 900 * tl * tl };
    }
  }
  return best;
}

function ufo(st: UfoStage, k: Knobs, rng: () => number, seen: Map<unknown, number>, lag: number): Aim {
  if (st.ufo.state !== "fly" || !reacted(seen, "ufo", st.t, k.react)) return null;
  const willShield = st.shielded(st.t + 0.05);
  if (willShield && rng() > k.impatient * 2) return null;
  if (rng() < k.misId * 0.5) return { x: st.cow.x, y: st.cow.y };
  const was = st.ufoAt(st.t - lag);
  return { x: was.x, y: was.y - 15 };
}
