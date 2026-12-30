import { ballLive, ballS, shoveTarget, type Env } from "./body";
import { BALL_R, LAT, SLED_R, TRICK_MS, GRAV, isSolo } from "./data";
import { running, type BotMove, type HostRuntime, type PlayerState } from "./sim";

/**
 * AI (룰북 §9). 앞을 레벨만큼 멀리 보고, 갈 수 있는 자리들을 비교해 가장 안전하고 이득인 쪽으로 핸들을 꺾는다.
 * 낮은 레벨은 늦게 보고, 자리를 어림하고, 가끔 나무 하나를 놓친다.
 */

const lerp = (lv: number, a: number, b: number) => a + ((b - a) * (Math.max(1, Math.min(10, lv)) - 1)) / 9;
const gauss = (r: () => number) => (r() + r() + r() - 1.5) / 0.75;

export function botThink(rt: HostRuntime, p: PlayerState, t: number, env: Env): BotMove {
  let b = rt.brains.get(p.seat);
  if (!b) rt.brains.set(p.seat, (b = { next: 0, target: p.x, tuck: 0, press: 0, trickFor: -1, pressAt: 0 }));
  const lv = p.level;
  const { course } = env;

  if (t >= b.next) {
    b.next = t + lerp(lv, 260, 80) * (0.8 + rt.rng() * 0.4);
    const see = p.v * lerp(lv, 0.95, 2.1);
    const chunks = course.between(p.s, p.s + see);
    const half = course.half(p.s + Math.min(see, 14));
    const blind = lerp(lv, 0.32, 0.006) * lerp(lv, 1, 0.8);
    const margin = lerp(lv, 0.25, 0.5);
    const things = chunks.flatMap((c) => c.things).filter((o) => o.s > p.s + 0.5 && o.s < p.s + see && ((o.id * 7919 + p.seat * 104729 + (rt.state.seed % 9973)) % 1000) / 1000 >= blind);
    const ramps = chunks.flatMap((c) => c.ramps).filter((r) => r.up > 7 && r.s + r.len > p.s && r.s < p.s + see);
    const snacks = lv >= 2 ? chunks.flatMap((c) => c.snacks).filter((q) => q.s > p.s + 2 && q.s < p.s + see) : [];
    const balls = env.balls.filter((q) => ballLive(q, t) && ballS(q, t) < p.s && ballS(q, t) > p.s - lerp(lv, 10, 45) && t > q.t);
    const speed = LAT * 0.85;
    // 점프대로는 미리 붙는다: 가장 가까운(덜 붐비는) 하나
    let ramp = ramps[0];
    if (ramps.length > 1 && ramps[1].s === ramps[0].s) ramp = Math.abs(ramps[1].x - p.x) < Math.abs(ramps[0].x - p.x) ? ramps[1] : ramps[0];
    let best = Infinity;
    let pick = p.x;
    const n = 26;
    for (let k = 0; k <= n; k++) {
      const x = k === n ? p.x : -half + 0.5 + (k / (n - 1)) * (half * 2 - 1);
      let cost = Math.abs(x - p.x) * 0.03 + Math.max(0, Math.abs(x) - half + 1) * 0.4;
      for (const o of things) {
        const time = Math.max(0, (o.s - p.s) / Math.max(8, p.v) - 0.08);
        const at = p.x + Math.max(-speed * time, Math.min(speed * time, x - p.x));
        const d = Math.abs(o.x - at) - o.r - SLED_R;
        const w = o.k === "snowman" ? 0.5 : 3;
        if (d < 0) cost += w * (1 + Math.min(0.5, -d * 0.3)) * (1 - Math.min(0.88, time / 1.7));
        else if (d < margin) cost += w * 0.18 * (1 - d / margin) * (1 - Math.min(0.88, time / 1.7));
      }
      if (ramp) {
        const time = Math.max(0.05, (ramp.s + 2 - p.s) / Math.max(8, p.v));
        const at = p.x + Math.max(-speed * time, Math.min(speed * time, x - p.x));
        const off = Math.abs(at - ramp.x) - ramp.half + 0.55;
        if (off > 0) cost += 1.4 + off * 0.9;
        else cost += (Math.abs(at - ramp.x) / ramp.half) * 0.12;
      }
      for (const q of snacks) if (Math.abs(q.x - x) < 1.2) cost -= lerp(lv, 0.02, 0.5) * (1 - (q.s - p.s) / (see + 10));
      for (const q of balls) if (Math.abs(q.x - x) < BALL_R + 0.9) cost += 1.6;
      for (const o of env.others) if (o.on && o.s > p.s - 1 && o.s - p.s < 5 && Math.abs(o.x - x) < 1.3) cost += 0.25;
      cost += rt.rng() * lerp(lv, 0.5, 0.015);
      if (cost < best) {
        best = cost;
        pick = x;
      }
    }
    b.target = pick + gauss(rt.rng) * lerp(lv, 1.05, 0.06);
    // 앞이 트였을 때만 웅크린다
    b.tuck = Math.abs(b.target - p.x) < lerp(lv, 0.6, 1.5) && best < lerp(lv, 0.1, 0.45) && rt.rng() < lerp(lv, 0.25, 1) ? 1 : 0;
  }

  /* ── 단추 ── */
  let push = false;
  if (t >= b.pressAt) {
    const foe = t >= p.shoveCd ? shoveTarget(p, env.others) : null;
    if (foe) {
      // 점프대 앞이나 가장자리 쪽으로 밀 수 있을 때 더 자주
      const juicy = course.between(p.s, p.s + 22).some((c) => c.gaps.some((g) => g.s > p.s && g.s < p.s + 22)) || foe.y > 0.9;
      push = rt.rng() < lerp(lv, 0.12, juicy ? 0.9 : 0.4);
      b.pressAt = t + (push ? 400 : 300);
    } else if (p.air && p.spinAt < 0 && b.trickFor !== p.jumpAt) {
      b.trickFor = p.jumpAt;
      const left = ((p.vy + Math.sqrt(Math.max(0, p.vy * p.vy + 2 * GRAV * p.y))) / GRAV) * 1000;
      // 낮은 레벨은 남은 시간을 잘못 어림한다
      push = left + gauss(rt.rng) * lerp(lv, 130, 20) > TRICK_MS + 60 && rt.rng() < lerp(lv, 0.25, 0.95);
    }
  }

  const err = b.target - p.x;
  const steer = Math.max(-1, Math.min(1, (err - p.vx * 0.1) * 0.75));
  return { steer: Math.abs(err) < 0.12 && Math.abs(p.vx) < 0.6 ? 0 : steer, tuck: b.tuck > 0, press: push };
}

/** 묻힌 봇의 눈덩이: 달리는 사람 하나를 골라 그 앞길에 */
export function botRoll(rt: HostRuntime, p: PlayerState, t: number): number | null {
  const s = rt.state;
  if (isSolo(s.options.mode)) return null;
  const alive = s.players.filter((q) => running(q) && q.s - s.avaS < 130);
  if (!alive.length) return null;
  if (rt.rng() > 0.02) return null;
  void t;
  const q = alive[Math.floor(rt.rng() * alive.length)];
  return q.x + q.vx * 0.3 + gauss(rt.rng) * lerp(p.level, 3.5, 0.9);
}
