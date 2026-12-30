import { BASE_R, BOMB, RAIN, rangeOf, sideSign } from "./data";
import { baseOf, blocked, cellIndex, cellX, cellZ, underfoot, type Arena } from "./arena";
import type { MoveInput } from "./body";
import { callRain, isOut, rnd, throwBomb, type BotMemory, type HostRuntime, type PlayerState } from "./sim";

/**
 * 물감 총싸움 AI (룰북 §9). 아직 우리 색이 아닌 곳 가운데 가깝고 비어 있는 자리를 골라 칠하러 가고,
 * 사거리에 상대가 보이면 겨눈다. 물감이 떨어지면 우리 색 위로 돌아가 미끄러지며 채운다.
 * 레벨이 높을수록 자주 생각하고, 덜 빗나가고, 덜 쉬고, 움직이는 상대를 앞질러 겨눈다.
 */

interface Lv {
  think: number;
  aimSd: number;
  /** 상대를 알아채고 쏘기까지 */
  react: number;
  lead: number;
  /** 쏘다가 멈칫하는 비율 */
  idle: number;
  slide: boolean;
  tools: number;
  picks: number;
}
export function lvParams(lv: number): Lv {
  const l = Math.max(1, Math.min(10, Math.round(lv)));
  return {
    think: 420 - l * 30,
    aimSd: [0.34, 0.28, 0.23, 0.18, 0.14, 0.11, 0.085, 0.065, 0.05, 0.036][l - 1],
    react: 760 - l * 58,
    lead: l <= 3 ? 0 : (l - 3) / 7,
    idle: [0.46, 0.38, 0.3, 0.23, 0.17, 0.12, 0.08, 0.05, 0.02, 0][l - 1],
    slide: l >= 3,
    tools: l <= 1 ? 0.04 : l * 0.05,
    picks: 6 + l * 3,
  };
}

function gauss(r: { rng: number }): number {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, rnd(r)))) * Math.cos(2 * Math.PI * rnd(r));
}

const queue = new Int16Array(4096);
/** 목표 칸까지의 걸음 수 (벽은 돌아서) */
export function distanceField(a: Arena, goal: number): Int16Array {
  const f = new Int16Array(a.cols * a.rows).fill(-1);
  let head = 0;
  let tail = 0;
  f[goal] = 0;
  queue[tail++] = goal;
  const visit = (n: number, d: number) => {
    if (f[n] >= 0 || !a.walk[n]) return;
    f[n] = d;
    queue[tail++] = n;
  };
  while (head < tail) {
    const k = queue[head++];
    const i = k % a.cols;
    const d = f[k] + 1;
    if (i > 0) visit(k - 1, d);
    if (i < a.cols - 1) visit(k + 1, d);
    if (k >= a.cols) visit(k - a.cols, d);
    if (k < a.cols * (a.rows - 1)) visit(k + a.cols, d);
  }
  return f;
}

function steer(a: Arena, f: Int16Array, x: number, z: number): { x: number; z: number } | null {
  const k = cellIndex(a, x, z);
  const i = k % a.cols;
  const j = Math.floor(k / a.cols);
  let best = f[k] < 0 ? 1e9 : f[k];
  let to = -1;
  for (let dj = -2; dj <= 2; dj++)
    for (let di = -2; di <= 2; di++) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= a.cols || nj >= a.rows) continue;
      const n = nj * a.cols + ni;
      if (f[n] < 0 || f[n] >= best) continue;
      // 벽 모서리를 가로지르지 않게
      if (!a.walk[cellIndex(a, (cellX(a, n) + x) / 2, (cellZ(a, n) + z) / 2)]) continue;
      best = f[n];
      to = n;
    }
  if (to < 0) return null;
  const dx = cellX(a, to) - x;
  const dz = cellZ(a, to) - z;
  const l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, z: dz / l };
}

/** 둘레 1.5m 안에서 우리 색이 아닌 칸 수 */
function hunger(rt: HostRuntime, k: number, team: number): number {
  const a = rt.arena;
  const i = k % a.cols;
  const j = Math.floor(k / a.cols);
  let n = 0;
  for (let dj = -3; dj <= 3; dj++)
    for (let di = -3; di <= 3; di++) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= a.cols || nj >= a.rows) continue;
      const m = nj * a.cols + ni;
      if (a.mask[m] !== 0 || rt.state.cells[m] === team + 1) continue;
      n += rt.state.cells[m] === 0 ? 1 : 1.25;
    }
  return n;
}

function pickGoal(rt: HostRuntime, p: PlayerState, L: Lv, wantOwn: boolean): number {
  const a = rt.arena;
  const s = rt.state;
  let best = -1;
  let score = -1e9;
  for (let t = 0; t < L.picks * (wantOwn ? 2 : 1); t++) {
    const k = Math.floor(rnd(rt.botRng) * a.walk.length);
    if (!a.walk[k]) continue;
    const x = cellX(a, k);
    const z = cellZ(a, k);
    const d = Math.hypot(x - p.x, z - p.z);
    let v: number;
    if (wantOwn) v = (s.cells[k] === p.team + 1 ? 20 : 0) - hunger(rt, k, p.team) * 0.5 - d * 1.4;
    else {
      v = hunger(rt, k, p.team) - d * 0.95;
      const e = baseOf(a, 1 - p.team);
      if (Math.hypot(x - e.x, z - e.z) < BASE_R + 1.5) v -= 12;
      // 같은 편과 갈라지기
      for (const q of s.players) {
        if (q.team !== p.team || q.seat === p.seat) continue;
        const g = rt.bots[q.seat].goal;
        const gd = q.bot && g >= 0 ? Math.hypot(x - cellX(a, g), z - cellZ(a, g)) : Math.hypot(x - q.x, z - q.z);
        if (gd < 5) v -= (5 - gd) * 2.4;
      }
    }
    if (v > score) {
      score = v;
      best = k;
    }
  }
  return best;
}

function think(rt: HostRuntime, p: PlayerState, m: BotMemory, L: Lv) {
  const s = rt.state;
  const a = rt.arena;
  const range = rangeOf(p.weapon);
  if (m.refill ? p.ink > 80 : p.ink < 16) {
    m.refill = !m.refill;
    m.goal = -1;
  }

  // 상대 찾기
  let foe: PlayerState | null = null;
  let fd = 1e9;
  for (const q of s.players) {
    if (q.team === p.team || isOut(q, s.t) || s.t < q.safeUntil) continue;
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    const see = q.slide ? range * 0.6 : range + 2.5;
    if (d > see || d >= fd || blocked(a, p.x, p.z, q.x, q.z, p.weapon === "bucket" ? 1.6 : 1.05)) continue;
    foe = q;
    fd = d;
  }
  if (foe && m.foe !== foe.seat) m.foeAt = s.t + L.react * (0.7 + rnd(rt.botRng) * 0.6);
  m.foe = foe ? foe.seat : -1;

  if (!foe && m.stuck > 500) {
    m.goal = -1;
    m.stuck = 0;
  }
  const near = m.goal >= 0 && Math.hypot(cellX(a, m.goal) - p.x, cellZ(a, m.goal) - p.z) < 1.2;
  if (m.goal < 0 || near || (!m.refill && hunger(rt, m.goal, p.team) < 6)) {
    m.goal = pickGoal(rt, p, L, m.refill);
    m.field = m.goal >= 0 ? distanceField(a, m.goal) : null;
  }

  if (rnd(rt.botRng) < L.idle * 0.4) m.pauseUntil = s.t + 250 + rnd(rt.botRng) * 500;

  const err = gauss(rt.botRng) * L.aimSd;
  if (foe && s.t >= m.foeAt && !m.refill) {
    const T = 0.25 + fd * 0.035;
    const x = foe.x + foe.vx * T * L.lead;
    const z = foe.z + foe.vz * T * L.lead;
    m.aim = Math.atan2(z - p.z, x - p.x) + err;
    m.dist = Math.hypot(x - p.x, z - p.z) + 0.8;
    m.fire = p.weapon === "roller" ? fd < 6 : fd < range + 0.8;
    m.slide = false;
    m.bomb = fd > 3 && fd < BOMB.range && p.ink > BOMB.cost + 18 && rnd(rt.botRng) < L.tools * 0.5;
    m.special = p.special >= 100 && rnd(rt.botRng) < L.tools * 1.4;
    return;
  }
  m.bomb = false;
  m.special = p.special >= 100 && s.t - s.fightStart > 15_000 && rnd(rt.botRng) < L.tools * 0.35;
  if (m.special) {
    // 상대 진영 쪽으로 띄운다
    m.aim = Math.atan2(-sideSign(p.team), (rnd(rt.botRng) - 0.5) * 1.2);
    m.dist = RAIN.range;
  }
  if (m.refill) {
    m.fire = false;
    m.slide = L.slide;
    return;
  }
  // 앞쪽에서 가장 덜 칠한 곳을 겨눈다
  if (p.weapon === "roller") m.fire = true;
  else if (!m.special) {
    let bv = -1;
    const head = m.goal >= 0 ? Math.atan2(cellZ(a, m.goal) - p.z, cellX(a, m.goal) - p.x) : p.face;
    for (let k = 0; k < 9; k++) {
      const ang = head + (k - 4) * 0.36;
      const d = range * (0.45 + rnd(rt.botRng) * 0.5);
      const x = p.x + Math.cos(ang) * d;
      const z = p.z + Math.sin(ang) * d;
      if (Math.abs(x) > a.hw - 0.4 || Math.abs(z) > a.hl - 0.4 || blocked(a, p.x, p.z, x, z, 1.1)) continue;
      const v = hunger(rt, cellIndex(a, x, z), p.team) - Math.abs(k - 4) * 0.8;
      if (v > bv) {
        bv = v;
        m.aim = ang + err * 0.5;
        m.dist = d;
      }
    }
    m.fire = bv > 3;
  }
  // 우리 색 위로 멀리 갈 때는 미끄러진다
  const here = cellIndex(a, p.x, p.z);
  const far = m.goal >= 0 && !!m.field && m.field[here] > 9;
  m.slide = L.slide && far && underfoot(a, s.cells, p.x, p.z, p.team) === 1 && hunger(rt, here, p.team) < 3;
  if (m.slide) m.fire = false;
}

export function botThink(rt: HostRuntime, seat: number, dt: number): MoveInput {
  const s = rt.state;
  const p = s.players[seat];
  const m = rt.bots[seat];
  const L = lvParams(p.lv);
  if (s.t >= m.thinkAt) {
    m.thinkAt = s.t + L.think * (0.75 + rnd(rt.botRng) * 0.5);
    think(rt, p, m, L);
    p.dist = m.dist;
    if (m.special || m.bomb) {
      const face = p.face;
      p.face = m.aim;
      if (m.special) callRain(rt, p);
      else throwBomb(rt, p);
      p.face = face;
      m.special = false;
      m.bomb = false;
    }
  }
  p.dist = m.dist;
  let mx = 0;
  let mz = 0;
  const foe = m.foe >= 0 ? s.players[m.foe] : null;
  if (foe && !isOut(foe, s.t) && !m.refill && s.t >= m.foeAt) {
    const dx = foe.x - p.x;
    const dz = foe.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    if (s.t >= m.strafeUntil) {
      m.strafe = rnd(rt.botRng) < 0.5 ? -1 : 1;
      m.strafeUntil = s.t + 450 + rnd(rt.botRng) * 700;
    }
    const roll = p.weapon === "roller";
    const want = rangeOf(p.weapon) * 0.7;
    const push = roll ? 1 : d > want + 1 ? 0.8 : d < want - 1.5 ? -0.8 : 0;
    const side = roll ? 0.12 : p.lv >= 4 ? 0.85 : 0.35;
    mx = (dx / d) * push + (-dz / d) * m.strafe * side;
    mz = (dz / d) * push + (dx / d) * m.strafe * side;
  } else if (m.field) {
    const v = steer(rt.arena, m.field, p.x, p.z);
    if (v) {
      mx = v.x;
      mz = v.z;
    } else m.goal = -1;
  }
  const paused = s.t < m.pauseUntil;
  if (paused && p.lv < 6) {
    mx *= 0.25;
    mz *= 0.25;
  }
  if (Math.hypot(p.vx, p.vz) < 0.6) m.stuck += dt;
  else m.stuck = 0;
  // 겨눔은 한 번에 휙 돌지 않는다
  const d = Math.atan2(Math.sin(m.aim - p.face), Math.cos(m.aim - p.face));
  const turn = (0.05 + p.lv * 0.012) * (dt / 16.7);
  const aim = p.weapon === "roller" || p.slide ? m.aim : p.face + Math.max(-turn, Math.min(turn, d));
  return { mx, mz, aim, fire: m.fire && !paused && p.ink > 1.2, slide: m.slide };
}
