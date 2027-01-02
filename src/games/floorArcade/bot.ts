import { CELL, SHOVE, SPEED } from "./data";
import { cycleAt, goneAt, gridOf, isPad, legAt, lightAt, planOf, segAt, tileAt, tileX, tileZ, warnAt, type World } from "./floor";
import type { MoveInput } from "./body";
import { ballAt, isOut, rnd, worldOf, type BotMemory, type HostRuntime, type PlayerState } from "./sim";

/**
 * 바닥 오락실 봇 (룰북 §8). 사람과 같은 몸 · 같은 속도로 움직이고, 화면에 보이는 것만 쓴다.
 * 레벨이 낮으면 늦게 알아채고, 가끔 발밑을 못 보고, 길을 잘못 외운다.
 */

const HOLD = { mx: 0, mz: 0, jump: false, shove: false };
const DIRS = Array.from({ length: 16 }, (_, k) => [Math.cos((k / 16) * Math.PI * 2), Math.sin((k / 16) * Math.PI * 2)] as const);

export function botThink(rt: HostRuntime, seat: number): MoveInput & { shove: boolean } {
  const s = rt.state;
  const p = s.players[seat];
  const m = rt.bots[seat];
  const w = worldOf(s);
  const seg = segAt(w, s.t);
  if (!seg) {
    // 준비 시간엔 가운데 쪽에서 어슬렁
    if (s.t > m.thinkAt) {
      m.thinkAt = s.t + 500 + rnd(rt.botRng) * 900;
      const a = rnd(rt.botRng) * 6.283;
      const go = rnd(rt.botRng) < 0.4 && s.segs[0]?.m !== "path";
      m.dirX = go ? Math.cos(a) * 0.6 - p.x * 0.08 : 0;
      m.dirZ = go ? Math.sin(a) * 0.6 - p.z * 0.08 : 0;
    }
    return { ...HOLD, mx: m.dirX, mz: m.dirZ };
  }
  const skill = (p.lv - 1) / 9;
  const u = (s.t - seg.from) / 1000;
  const plan = planOf(seg, s.seatCount);
  const g = gridOf(s.seatCount);

  // 보고 알아채는 데 걸리는 시간만큼 생각을 드문드문 한다
  if (s.t >= m.thinkAt) {
    m.thinkAt = s.t + 90 + (1 - skill) * 170 + rnd(rt.botRng) * 60;
    m.blind = rnd(rt.botRng) < (1 - skill) * 0.16;
    m.shove = rnd(rt.botRng) < 0.25 + skill * 0.6;
    decide(rt, p, m, w, skill);
  }

  if (seg.m === "freeze") {
    const l = lightAt(plan, u);
    const key = plan.lights.findIndex((x) => x.t0 === u - l.since || (u >= x.t0 && u < x.end));
    if (m.scene !== key) {
      m.scene = key;
      m.slip = rnd(rt.botRng) < (1 - skill) * 0.2;
      m.greedy = 0.1 + (1 - skill) * 0.42 + rnd(rt.botRng) * 0.28;
    }
    if (l.color === "yellow" ? l.since > m.greedy : l.color === "red" && !(m.slip && l.since < 0.8)) return { ...HOLD, shove: l.color === "red" && wantShove(s.players, p, s.t, 1.3) && m.shove };
    if (l.color === "green" && l.since < 0.12 + (1 - skill) * 0.3) return HOLD;
  }
  if (seg.m === "path") return pathMove(rt, p, m, w, skill, u);

  const goal = m.goal >= 0 ? { x: tileX(g, m.goal) + m.offX, z: tileZ(g, m.goal) + m.offZ } : null;
  // 걸음은 0.05초마다 고른다 (점프는 고른 순간에만)
  if (s.t >= m.moveAt) {
    m.moveAt = s.t + 50;
    m.move = steer(rt, p, m, w, goal);
  } else if (m.move.jump) m.move = { ...m.move, jump: false };
  const move = m.move;
  let shove = false;
  if (seg.m === "ball") {
    for (const b of s.balls) {
      const q = ballAt(s, b, s.t + 90);
      if (b.s !== seat && Math.hypot(q.x - p.x, q.z - p.z) < SHOVE.ballRange - 0.15 && m.shove) {
        const foe = nearest(s.players, p, s.t);
        if (foe) p.face = Math.atan2(foe.z - p.z, foe.x - p.x);
        shove = true;
      }
    }
  } else if (seg.m === "drop") {
    const c = cycleAt(plan, u);
    const v = c ? u - c.t0 - c.collect : -1;
    if (c && v > c.warn - 0.9 && v < c.warn + c.gone - 0.2 && m.shove) shove = aimShove(s.players, p, s.t, 1.35);
  } else if (m.shove && p.lv >= 4 && warnNear(w, p, s.t)) shove = aimShove(s.players, p, s.t, 1.2);
  return { ...move, shove };
}

function nearest(players: PlayerState[], p: PlayerState, t: number): PlayerState | null {
  let best: PlayerState | null = null;
  let d = 99;
  for (const q of players) {
    if (q === p || isOut(q, t) || q.fall) continue;
    const e = Math.hypot(q.x - p.x, q.z - p.z);
    if (e < d) {
      d = e;
      best = q;
    }
  }
  return best;
}
const wantShove = (players: PlayerState[], p: PlayerState, t: number, r: number) => aimShove(players, p, t, r);
function aimShove(players: PlayerState[], p: PlayerState, t: number, r: number): boolean {
  if (t < p.shoveAt + SHOVE.cd) return false;
  const q = nearest(players, p, t);
  if (!q || Math.hypot(q.x - p.x, q.z - p.z) > r || Math.abs(q.y - p.y) > 0.9) return false;
  p.face = Math.atan2(q.z - p.z, q.x - p.x);
  return true;
}
const warnNear = (w: World, p: PlayerState, t: number) => {
  const g = gridOf(w.seatCount);
  return DIRS.some(([x, z], k) => k % 4 === 0 && warnAt(w, tileAt(g, p.x + x * 1.6, p.z + z * 1.6), t) > 0);
};

/** 어디로 갈지 */
function decide(rt: HostRuntime, p: PlayerState, m: BotMemory, w: World, skill: number) {
  const s = rt.state;
  const g = gridOf(s.seatCount);
  const seg = segAt(w, s.t)!;
  const plan = planOf(seg, s.seatCount);
  const u = (s.t - seg.from) / 1000;
  const r = () => rnd(rt.botRng);
  const score = (i: number) => Math.hypot(tileX(g, i) - p.x, tileZ(g, i) - p.z);
  m.offX = m.offZ = 0;
  if (seg.m === "drop") {
    const c = cycleAt(plan, u);
    const k = c ? plan.cycles.indexOf(c) : 0;
    if (c && m.scene !== k) {
      m.scene = k;
      // 얼마나 욕심을 부리나: 카운트다운이 이만큼 남을 때까지 줍는다
      m.greedy = 0.5 + skill * 0.35 + r() * (0.5 + (1 - skill) * 0.5) - (r() < (1 - skill) * 0.35 ? 0.9 : 0);
    }
    if (c) {
      const left = c.collect + c.warn - (u - c.t0);
      const pads = [...c.pads].filter((i) => isPad(w, i, s.t));
      if (pads.length > 0 && left < c.warn + 0.2) {
        const crowd = (i: number) => s.players.filter((q) => q !== p && !isOut(q, s.t) && Math.hypot(q.x - tileX(g, i), q.z - tileZ(g, i)) < 0.95).length;
        const best = pads.reduce((a, b) => (score(a) + crowd(a) * 1.3 <= score(b) + crowd(b) * 1.3 ? a : b));
        if (left < 0 || left < score(best) / SPEED + m.greedy) {
          m.goal = best;
          return;
        }
      } else if (left < 0) {
        m.goal = -1;
        return;
      }
    }
  }
  let best = -1;
  let val = 1e9;
  for (const q of s.marks) {
    if (q.k === 4 || (q.k === 1 && q.s !== p.seat)) continue;
    let d = score(q.i) - (q.k === 3 ? 4 : 0);
    if (q.until - s.t < (score(q.i) / SPEED) * 1000) continue;
    // 남이 더 가까우면 덜 끌린다
    if (q.k !== 1) for (const o of s.players) if (o !== p && !isOut(o, s.t) && Math.hypot(o.x - tileX(g, q.i), o.z - tileZ(g, q.i)) < d * 0.8) d += 1 + skill * 1.2;
    if (warnAt(w, q.i, s.t) > 0) d += 4;
    if (q.i === m.goal) d -= 0.8;
    d += r() * (1 - skill) * 2;
    if (d < val) {
      val = d;
      best = q.i;
    }
  }
  m.goal = best;
}

/** 목표로 가되 구멍 · 폭탄 · 공을 피한다. 피할 곳이 없으면 뛴다 */
function steer(rt: HostRuntime, p: PlayerState, m: BotMemory, w: World, goal: { x: number; z: number } | null): MoveInput {
  const s = rt.state;
  const g = gridOf(s.seatCount);
  const t = s.t;
  const bombs = s.marks.length > 0 ? new Set(s.marks.filter((q) => q.k === 4).map((q) => q.i)) : new Set<number>();
  const risk = (x: number, z: number, at: number) => {
    const i = tileAt(g, x, z);
    if (i < 0) return 0.6;
    let v = 0;
    if (!m.blind && (goneAt(w, i, at) || goneAt(w, i, at + 160))) v += 3;
    if (bombs.has(i) && !m.blind) v += 1.6;
    for (const b of s.balls) {
      if (b.s === p.seat) continue;
      const q = ballAt(s, b, at);
      const d = Math.hypot(q.x - x, q.z - z);
      if (d < 1.25) v += (1.25 - d) * 2.2;
    }
    return v;
  };
  const gx = goal ? goal.x - p.x : 0;
  const gz = goal ? goal.z - p.z : 0;
  const gd = Math.hypot(gx, gz);
  const air = !p.gr;
  const stay = risk(p.x, p.z, t + 120) + risk(p.x, p.z, t + 380);
  let best = -stay - (gd > 0.22 ? 0.35 : 0);
  let bx = 0;
  let bz = 0;
  for (const [x, z] of DIRS) {
    const toward = gd > 0.22 ? (x * gx + z * gz) / gd : -0.25;
    const a = air ? 0.55 : 0.72;
    const v = toward - risk(p.x + x * a, p.z + z * a, t + 150) - risk(p.x + x * 1.45, p.z + z * 1.45, t + 320) * 0.7;
    if (v > best) {
      best = v;
      bx = x;
      bz = z;
    }
  }
  const k = gd < 0.7 && gd > 0.22 && best > 0.5 ? Math.max(0.35, gd / 0.7) : 1;
  // 발밑이 곧 사라지고 옆도 위험하면 뛴다
  let jump = false;
  if (p.gr && !m.blind) {
    const here = tileAt(g, p.x, p.z);
    const ahead = tileAt(g, p.x + bx * 0.55, p.z + bz * 0.55);
    const soon = goneAt(w, here, t + 90) || (bx !== 0 || bz !== 0 ? goneAt(w, ahead, t + 110) : false);
    if (soon && best < 0.2) {
      const land = tileAt(g, p.x + bx * 2.2, p.z + bz * 2.2);
      const still = tileAt(g, p.x, p.z);
      jump = !goneAt(w, land, t + 740) || !goneAt(w, still, t + 740);
      if (jump && goneAt(w, land, t + 740)) bx = bz = 0;
    }
  }
  return { mx: bx * k, mz: bz * k, jump };
}

/** 길 외우기: 외운 길을 칸 가운데로 따라간다 */
function pathMove(rt: HostRuntime, p: PlayerState, m: BotMemory, w: World, skill: number, u: number): MoveInput & { shove: boolean } {
  const s = rt.state;
  const g = gridOf(s.seatCount);
  const l = legAt(planOf(segAt(w, s.t)!, s.seatCount), u);
  if (!l) return HOLD;
  const { leg, k } = l;
  const r = () => rnd(rt.botRng);
  if (m.scene !== k) {
    m.scene = k;
    m.step = 0;
    m.wrong = new Set(leg.path.map((_, j) => j).filter((j) => j > 1 && r() < (1 - skill) * 0.17 + 0.012));
    m.reactAt = leg.t0 + leg.show + 0.1 + r() * (0.9 - skill * 0.5);
  }
  if (u < m.reactAt) return HOLD;
  const at = tileAt(g, p.x, p.z);
  const side = leg.dir > 0 ? p.x < -g.hw + 2 * CELL : p.x > g.hw - 2 * CELL;
  const end = leg.dir > 0 ? p.x > g.hw - 2 * CELL + 0.25 : p.x < -g.hw + 2 * CELL - 0.25;
  if (end) return HOLD;
  if (side && m.step > 1) m.step = 0;
  const idx = leg.path.indexOf(at);
  const c = idx >= 0 ? Math.hypot(tileX(g, at) - p.x, tileZ(g, at) - p.z) : 9;
  if (idx >= m.step && c < 0.3) m.step = idx + 1;
  let to = leg.path[m.step];
  if (m.step >= leg.path.length) to = (at >= 0 ? at : leg.path[leg.path.length - 1]) + leg.dir;
  else if (m.wrong.has(m.step) && !side) {
    // 잘못 외운 칸: 앞 칸에서 곧장 가로지르려 한다 (이미 꺼져 있으면 바로 깨닫는다)
    const prev = leg.path[m.step - 1];
    const step = leg.path[m.step] - prev;
    const bad = Math.abs(step) === 1 ? prev + g.w * (Math.floor(prev / g.w) < g.d / 2 ? 1 : -1) : prev + leg.dir;
    if (leg.on.has(bad) || (at !== bad && goneAt(w, bad, s.t))) m.wrong.delete(m.step);
    else to = bad;
  }
  const dx = tileX(g, to) - p.x;
  const dz = tileZ(g, to) - p.z;
  // 출발 띠에서는 먼저 줄을 맞춘다
  if (side && Math.abs(dz) > 0.2) return { ...HOLD, mz: Math.sign(dz) * Math.min(1, Math.abs(dz) * 2), mx: 0 };
  const d = Math.max(0.01, Math.hypot(dx, dz));
  const v = 0.66 + skill * 0.28;
  return { mx: (dx / d) * v, mz: (dz / d) * v, jump: false, shove: false };
}
