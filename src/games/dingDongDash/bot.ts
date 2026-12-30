import { BELL_R, CHASE, DOOR_MAX_MS, DOOR_MIN_MS, NERVE, PLACES, RUN, SPRINT_K, STAM_BACK, hideCap } from "./data";
import { DOOR, FAR, arenaOf, blocked, cellX, cellZ, distField, openCell, pathTo, waypoints } from "./map";
import { atBell, binNear, canPick, castVote, doorReady, follow, has, isCloaked, moveCtx, openFor, placeOf, rnd, runners, type BotAct, type HostRuntime, type PlayerState } from "./sim";

/**
 * 봇 (Lv.1~10). 사람이 볼 수 있는 것만 쓴다: 문이 덜컹거려도 진짜인지는 모르고, 투명해진 사람은 마지막에 본 자리로만 쫓는다.
 * 레벨이 낮으면 늦게 알아채고, 자주 멍하니 있고, 엉뚱한 길을 고른다.
 */
const IDLE: BotAct = { mx: 0, mz: 0, sprint: false, lunge: false, act: false, second: false };

export function botThink(rt: HostRuntime, seat: number): BotAct {
  const s = rt.state;
  const p = s.players[seat];
  if (s.phase === "pick") return votePlace(rt, p);
  if (s.phase === "ring") return seat === s.chaser ? hostDoor(rt, p) : ringRunner(rt, p);
  if (s.phase === "chase" && p.status === "run") return seat === s.chaser ? chase(rt, p) : flee(rt, p);
  return IDLE;
}

const toward = (p: PlayerState, x: number, z: number, stop = 0.15): { mx: number; mz: number } => {
  const d = Math.hypot(x - p.x, z - p.z);
  return d < stop ? { mx: 0, mz: 0 } : { mx: (x - p.x) / d, mz: (z - p.z) / d };
};

/** 지고 있을수록 배율이 큰 집을 고른다 */
function votePlace(rt: HostRuntime, p: PlayerState): BotAct {
  const s = rt.state;
  const m = rt.bots[p.seat];
  if (p.seat === s.chaser || p.vote >= 0) return IDLE;
  if (m.voteAt === 0) m.voteAt = s.t + 1500 + rnd(rt.botRng) * 3500;
  if (s.t < m.voteAt) return IDLE;
  const lead = Math.max(...s.players.map((q) => q.score));
  const behind = Math.min(1, (lead - p.score) / 150);
  const ok = PLACES.filter((q) => canPick(s, q.id));
  const w = ok.map((q) => 1 + (q.mult - 1) * behind * 3 + rnd(rt.botRng) * 1.6);
  castVote(s, p, ok[w.indexOf(Math.max(...w))].id);
  return IDLE;
}

/** 집주인 봇: 문 앞에 사람이 몰렸을 때 연다 */
function hostDoor(rt: HostRuntime, p: PlayerState): BotAct {
  const s = rt.state;
  const m = rt.bots[p.seat];
  const r = rt.botRng;
  if (!doorReady(s, s.t)) return IDLE;
  if (m.leaveAt === 0) {
    m.leaveAt = s.rangAt + DOOR_MIN_MS + (0.1 + rnd(r) * 0.85) * (DOOR_MAX_MS - DOOR_MIN_MS);
    m.fakeAt = rnd(r) < 0.25 + p.lv * 0.05 ? s.t + 300 + rnd(r) * 2500 : Infinity;
  }
  if (s.t >= m.fakeAt && s.fakes > 0) {
    m.fakeAt = rnd(r) < 0.3 ? s.t + 2200 + rnd(r) * 2000 : Infinity;
    return { ...IDLE, second: true };
  }
  const near = runners(s).filter((q) => Math.hypot(q.x - DOOR.x, q.z - DOOR.z) < 2.8).length / (s.seatCount - 1);
  // 많이 모여 있으면 서두르고, 다 달아났으면 그냥 나간다
  const eager = (near > 0.6 ? 0.0009 * p.lv : 0) + (near === 0 ? 0.004 : 0);
  return s.t >= m.leaveAt || rnd(r) < eager ? { ...IDLE, act: true } : IDLE;
}

function ringRunner(rt: HostRuntime, p: PlayerState): BotAct {
  const s = rt.state;
  const m = rt.bots[p.seat];
  const r = rt.botRng;
  if (m.spot === 0) {
    // 버틸 자리와 달아날 때를 미리 정한다
    m.spot = 0.9 + rnd(r) * rnd(r) * 5;
    m.leaveAt = DOOR_MIN_MS + (0.15 + rnd(r) * 0.95) * (DOOR_MAX_MS - DOOR_MIN_MS);
    m.wander = (rnd(r) - 0.5) * 2.4;
    m.pressAt = s.t + 900 + rnd(r) * 2600;
  }
  if (s.tellUntil > 0) {
    if (m.reactAt === 0) m.reactAt = s.t + 620 - p.lv * 38 + rnd(r) * 220;
  } else m.reactAt = 0;
  const scared = m.reactAt > 0 && s.t >= m.reactAt;
  const gone = s.rangAt > 0 && s.t > s.rangAt + m.leaveAt;
  if (scared || gone) {
    const a = Math.PI / 2 + m.wander * 0.55;
    return { ...IDLE, ...toward(p, DOOR.x + Math.cos(a) * 9, DOOR.z + Math.sin(a) * 9, 0.6) };
  }
  // 벨이 아직이면 누군가는 눌러야 한다
  const brave = s.rangAt === 0 || (m.spot < 1.8 && s.t >= m.pressAt);
  const act = atBell(p) && s.t >= m.pressAt && s.t >= p.nextBell && brave;
  if (act) m.pressAt = s.t + 900 + rnd(r) * 1800;
  const d = s.rangAt === 0 ? Math.min(m.spot, BELL_R - 0.4) : Math.min(m.spot, NERVE[2].r - 0.3);
  const a = Math.PI / 2 + m.wander * 0.5;
  return { ...IDLE, ...toward(p, DOOR.x + Math.cos(a) * d, DOOR.z + Math.sin(a) * d, 0.35), act };
}

/** 집주인에게서 모든 칸까지의 길이. 봇끼리 나눠 쓴다 */
function chaserField(rt: HostRuntime): Int16Array {
  const s = rt.state;
  const c = s.players[s.chaser];
  if (!rt.field || s.t - rt.field.at > 140 || s.t < rt.field.at) rt.field = { at: s.t, d: distField(arenaOf(s.place).walk, c.x, c.z) };
  return rt.field.d;
}

function flee(rt: HostRuntime, p: PlayerState): BotAct {
  const s = rt.state;
  const m = rt.bots[p.seat];
  const r = rt.botRng;
  const a = arenaOf(s.place);
  const c = s.players[s.chaser];
  const walk = has(p, "fence") ? a.hop : a.walk;
  const near = Math.hypot(c.x - p.x, c.z - p.z);
  if (s.t >= m.thinkAt) {
    m.thinkAt = s.t + 420 - p.lv * 27 + rnd(r) * 90;
    const dc = chaserField(rt);
    const dm = distField(walk, p.x, p.z);
    const kc = CHASE * placeOf(s).speed;
    const kr = RUN * (p.stam > STAM_BACK ? 1 + (SPRINT_K - 1) * 0.6 : 1);
    const noise = (11 - p.lv) * 5;
    let best = -Infinity;
    const score = (k: number, bonus: number) => {
      if (dm[k] >= FAR) return;
      const path = pathTo(dm, k);
      // 가는 길 내내 집주인보다 먼저 닿는 여유 (칸 길이 10 = 0.5m)
      let margin = Infinity;
      for (let i = 1; i < path.length; i += 2) margin = Math.min(margin, dc[path[i]] / kc - dm[path[i]] / kr);
      if (path.length < 2) margin = dc[k] / kc;
      let v = Math.max(-30, Math.min(40, margin)) * 2.4 + Math.min(260, dc[k]) * 0.18 + (rnd(r) - 0.5) * noise;
      if (margin > 1) v += bonus;
      if (k === m.goal) v += 8;
      if (v > best) {
        best = v;
        m.goal = k;
        m.path = path;
      }
    };
    m.path = [];
    const last = m.goal;
    a.hides.forEach((h, i) => {
      const at = openFor(s, p, i);
      if (s.hides[i].count >= hideCap(s.seatCount - 1)) return;
      const k = openCell(walk, h.x, h.z);
      const eta = (dm[k] / 20 / kr) * 1000;
      if (at <= s.t + eta + 200) score(k, 95 - dm[k] * 0.1);
      else if (at - s.t < 5000) score(k, 18);
    });
    for (const k of waypoints(a)) if (rnd(r) < 0.45 + p.lv * 0.055 || k === last) score(k, 0);
    m.sprint = near < 4 + p.lv * 0.45 || (best > 60 && p.stam > 60);
  }
  const end = m.goal >= 0 ? { x: cellX(m.goal), z: cellZ(m.goal) } : { x: p.x, z: p.z };
  const to = follow(walk, p, m.path, end);
  const dash = m.sprint && !(p.stam < 12 && near > 5);
  const kick = near < 7.5 && binNear(s, p) >= 0 && rnd(r) < 0.01 + p.lv * 0.012;
  return { ...IDLE, ...toward(p, to.x, to.z, 0.1), sprint: dash, act: kick };
}

function chase(rt: HostRuntime, p: PlayerState): BotAct {
  const s = rt.state;
  const m = rt.bots[p.seat];
  const r = rt.botRng;
  const a = arenaOf(s.place);
  const alive = runners(s).filter((q) => q.status === "run");
  const visible = (q: PlayerState) => !isCloaked(q, s.t) || has(p, "ears");
  if (s.t >= m.thinkAt) {
    m.thinkAt = s.t + 460 - p.lv * 30 + rnd(r) * 90;
    const f = distField(a.walk, p.x, p.z);
    let best = Infinity;
    let pick = -1;
    for (const q of alive) {
      if (!visible(q) && q.seat !== m.target) continue;
      // 가깝고, 배짱 점수가 크고, 쫓던 사람을 먼저
      const g = f[openCell(a.walk, q.x, q.z)] * (q.seat === m.target ? 0.75 : 1) - q.nerve * 0.35 + (rnd(r) - 0.5) * (11 - p.lv) * 14;
      if (g < best) {
        best = g;
        pick = q.seat;
      }
    }
    m.target = pick;
    const q = s.players[pick];
    if (q) {
      if (visible(q)) {
        m.seenX = q.x;
        m.seenZ = q.z;
      }
      const d = Math.hypot(m.seenX - p.x, m.seenZ - p.z);
      let gx = m.seenX;
      let gz = m.seenZ;
      if (visible(q) && p.lv >= 4 && d > 2.5) {
        // 앞질러 간다
        const lead = Math.min(1.1, d / 9) * (p.lv / 10);
        gx += q.vx * lead;
        gz += q.vz * lead;
      }
      if (p.lv >= 7 && d > 7) {
        // 먼 상대는 열린 아지트 쪽 길목을 노린다
        let hd = Infinity;
        let hi = -1;
        a.hides.forEach((h, i) => {
          const e = Math.hypot(h.x - q.x, h.z - q.z);
          if (s.hides[i].count < hideCap(s.seatCount - 1) && s.hides[i].openAt < s.t + 4000 && e < hd) {
            hd = e;
            hi = i;
          }
        });
        if (hi >= 0 && hd > 4) {
          gx = gx * 0.6 + a.hides[hi].x * 0.4;
          gz = gz * 0.6 + a.hides[hi].z * 0.4;
        }
      }
      m.goal = openCell(a.walk, gx, gz);
      m.path = pathTo(f, m.goal);
    }
  }
  const q = s.players[m.target];
  if (!q || q.status !== "run") {
    m.thinkAt = Math.min(m.thinkAt, s.t + 120);
    return IDLE;
  }
  const d = Math.hypot(q.x - p.x, q.z - p.z);
  const see = visible(q) && !blocked(a, p.x, p.z, q.x, q.z);
  const end = see && d < 4 ? { x: q.x + q.vx * 0.12, z: q.z + q.vz * 0.12 } : { x: cellX(m.goal), z: cellZ(m.goal) };
  const to = follow(a.walk, p, m.path, end);
  const dir = toward(p, to.x, to.z, 0.05);
  const gain = moveCtx(s, p, s.t).speed > 0;
  const lunge = gain && see && p.cd <= 0 && d > 1.2 && d < 2.2 + p.lv * 0.13 && rnd(r) < 0.02 + p.lv * 0.012;
  if (lunge) {
    const e = d / 11;
    const v = toward(p, q.x + q.vx * e, q.z + q.vz * e, 0.05);
    return { ...IDLE, ...v, lunge: true };
  }
  return { ...IDLE, ...dir };
}

