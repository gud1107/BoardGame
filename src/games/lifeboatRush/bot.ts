import { boatInside, inDance } from "./deck";
import { DANCE_IN, DANCE_OUT, HP_MAX, PUNCH_RANGE, PUSH_RANGE } from "./data";
import {
  canBet,
  doorFront,
  fightPhase,
  geoOf,
  inGame,
  participants,
  pressHeal,
  pressPunch,
  pressPush,
  pushPhase,
  rnd,
  runLeft,
  setInput,
  type HostRuntime,
  type MatchState,
  type PlayerState,
} from "./sim";

/**
 * 딱 맞춰 타! AI (Lv.1~10). 사람과 같은 화면 정보만 쓴다 — 부른 숫자·열린 보트·보트 안 인원·
 * 다른 사람 위치와 움직임·🕳️ 거품(구멍 난 보트 힌트)·🎩 모자.
 *
 * - 🎵 산책: 댄스 원 안을 돌아다니며 흥을 모은다 (낮은 레벨은 아무 데나 어슬렁).
 * - 📢 호출: 반응 지연(레벨별 1.1초 → 0.22초) 뒤 열릴 보트 중 하나를 골라 문 앞으로.
 *   고르는 점수 = 남은 자리(안 인원 + 그쪽으로 오는 사람 예측) · 거리 · 마지막 한 자리 보너스 · 하던 선택 유지.
 * - 🏃 질주: 문 앞에 서면 안으로. 안에서는 깊숙이 기다린다.
 *   정원이 넘치면 늦게 탄 쪽이 나가고(레벨이 높을수록 빨리 판단), 먼저 탄 쪽은 🤚 밀어 내보내기도 한다.
 *   문 앞을 막는 사람도 민다. 밀치기를 기다리는 동안엔 👊 때리고, 🤕 다치면 여유 있을 때 🩹 붕대를 감는다. 🎩 모자가 다르면 나가서 같은 모자 보트를 찾는다.
 * - 🐦 탈락하면 유령 갈매기: 호출 때 사람이 가장 많이 몰리는 보트를 예측한다.
 * 가장 높은 레벨도 반응은 0.22초보다 빠르지 않다(사람이 못 이기는 반응 방지).
 */

export interface BotParams {
  /** 다시 생각하는 간격 ms */
  think: number;
  /** 호출을 보고 움직이기 시작하기까지 ms */
  react: number;
  /** 가는 방향 오차 (rad) */
  aim: number;
  /** 다른 사람이 어디로 갈지 세는 정확도 0~1 */
  count: number;
  /** 정원이 넘쳤을 때 늦게 탄 내가 나가는 판단 0~1 */
  yieldSense: number;
  /** 밀치기 쓰는 확률 (좋은 순간에) */
  push: number;
  /** 🕳️ 거품을 알아채고 피하는 확률 */
  seeLeak: number;
  /** 산책 중 댄스 원을 지키는 정도 0~1 */
  dance: number;
  /** 엉뚱한 보트를 고르는 확률 */
  blunder: number;
}

export const BOT_PARAMS: Record<number, BotParams> = {
  1: { think: 480, react: 1100, aim: 0.5, count: 0, yieldSense: 0.15, push: 0.05, seeLeak: 0.05, dance: 0.2, blunder: 0.3 },
  2: { think: 430, react: 980, aim: 0.42, count: 0.1, yieldSense: 0.25, push: 0.1, seeLeak: 0.15, dance: 0.3, blunder: 0.24 },
  3: { think: 380, react: 860, aim: 0.35, count: 0.2, yieldSense: 0.35, push: 0.15, seeLeak: 0.25, dance: 0.4, blunder: 0.18 },
  4: { think: 340, react: 750, aim: 0.28, count: 0.32, yieldSense: 0.45, push: 0.22, seeLeak: 0.35, dance: 0.5, blunder: 0.13 },
  5: { think: 300, react: 640, aim: 0.22, count: 0.45, yieldSense: 0.55, push: 0.3, seeLeak: 0.5, dance: 0.6, blunder: 0.09 },
  6: { think: 265, react: 540, aim: 0.17, count: 0.56, yieldSense: 0.64, push: 0.38, seeLeak: 0.6, dance: 0.7, blunder: 0.06 },
  7: { think: 235, react: 450, aim: 0.13, count: 0.67, yieldSense: 0.73, push: 0.46, seeLeak: 0.72, dance: 0.8, blunder: 0.04 },
  8: { think: 205, react: 370, aim: 0.09, count: 0.78, yieldSense: 0.82, push: 0.54, seeLeak: 0.82, dance: 0.88, blunder: 0.02 },
  9: { think: 175, react: 290, aim: 0.06, count: 0.88, yieldSense: 0.9, push: 0.62, seeLeak: 0.9, dance: 0.94, blunder: 0.01 },
  10: { think: 150, react: 220, aim: 0.04, count: 0.96, yieldSense: 0.96, push: 0.7, seeLeak: 0.96, dance: 1, blunder: 0 },
};

export function paramsFor(lv: number): BotParams {
  return BOT_PARAMS[Math.max(1, Math.min(10, Math.round(lv)))] ?? BOT_PARAMS[5];
}

type P2 = { x: number; z: number };
const d2 = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.z - b.z);

function steer(rt: HostRuntime, seat: number, mx: number, mz: number) {
  const cur = rt.inputs[seat];
  setInput(rt, seat, { mx, mz, push: cur.push, bet: cur.bet });
}

/** 목표 쪽으로 (굴뚝 비켜 가기 + 손떨림). 가까우면 천천히 */
function steerTo(rt: HostRuntime, me: PlayerState, t: P2, P: BotParams, slowR = 0.5) {
  const s = rt.state;
  const geo = geoOf(s);
  let dx = t.x - me.x;
  let dz = t.z - me.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.12) {
    steer(rt, me.seat, 0, 0);
    return;
  }
  dx /= d;
  dz /= d;
  // 굴뚝이 가는 길에 있으면 옆으로 돌아간다
  const ahead = -(me.x * dx + me.z * dz);
  if (ahead > 0 && ahead < d) {
    const px = me.x + dx * ahead;
    const pz = me.z + dz * ahead;
    const miss = Math.hypot(px, pz);
    const need = geo.funnelR + 0.8;
    if (miss < need) {
      const side = me.x * dz - me.z * dx > 0 ? -1 : 1;
      const w = ((need - miss) / need) * 1.4;
      const tx = -dz * side;
      const tz = dx * side;
      dx += tx * w;
      dz += tz * w;
    }
  }
  const a = Math.atan2(dz, dx) + (rnd(rt.botRng) * 2 - 1) * P.aim;
  const sp = Math.min(1, d / slowR);
  steer(rt, me.seat, Math.cos(a) * sp, Math.sin(a) * sp);
}

/** 문 앞을 지나 보트 안으로 */
function goBoat(rt: HostRuntime, me: PlayerState, b: number, P: BotParams) {
  const s = rt.state;
  const geo = geoOf(s);
  const boat = geo.boats[b];
  const front = doorFront(s, b);
  const inside = boatInside(boat);
  if (me.pod === b) {
    steerTo(rt, me, inside, P, 0.6);
    return;
  }
  // 문 축에서 많이 벗어나 있으면 먼저 문 앞으로, 축 위면 곧장 안으로
  const along = me.x * boat.dx + me.z * boat.dz;
  const side = Math.abs(-me.x * boat.dz + me.z * boat.dx);
  if (d2(me, front) < 0.9 || (along > boat.doorD - 1.2 && side < 0.45)) steerTo(rt, me, inside, P, 0.3);
  else steerTo(rt, me, front, P, 0.2);
}

/** 이 보트 쪽으로 오고 있는 (아직 밖의) 사람 수 예측 */
function incoming(s: MatchState, me: PlayerState, b: number): number {
  const front = doorFront(s, b);
  let n = 0;
  for (const o of participants(s)) {
    if (o === me || o.pod >= 0) continue;
    const dx = front.x - o.x;
    const dz = front.z - o.z;
    const d = Math.hypot(dx, dz);
    if (d > 6) continue;
    const sp = Math.hypot(o.vx, o.vz);
    const toward = sp > 0.5 ? (o.vx * dx + o.vz * dz) / (sp * Math.max(d, 1e-3)) : 0;
    if (d < 1.4 || toward > 0.85) n += d < 3 ? 1 : 0.6;
  }
  return n;
}

function boatScore(s: MatchState, me: PlayerState, b: number, P: BotParams, mem: { target: number }): number {
  const c = s.call!;
  const bs = s.boats[b];
  if (bs.state === "locked" || bs.state === "leaky" || bs.state === "saved" || bs.state === "sunk") return -1e9;
  const inside = participants(s).filter((o) => o.pod === b && o !== me);
  let space = c.n - inside.length - incoming(s, me, b) * P.count;
  if (c.hats && inside.some((o) => o.hat !== me.hat)) space = -3;
  const d = d2(me, doorFront(s, b));
  let score = (space >= 0.5 ? 0 : -6 + space * 2) - d * 0.45;
  if (space >= 0.5 && space < 1.5) score += 1.5 * P.count; // 마지막 한 자리
  if (b === mem.target) score += 1.4;
  if (b === c.leaky && P.seeLeak > 0.5) score -= 6 * P.seeLeak;
  return score;
}

function chooseBoat(rt: HostRuntime, me: PlayerState, P: BotParams): number {
  const s = rt.state;
  const c = s.call;
  if (!c) return -1;
  const mem = rt.bots[me.seat];
  const leakSeen = rnd(rt.botRng) < P.seeLeak;
  let best = -1;
  let bestScore = -Infinity;
  for (const b of c.open) {
    let sc = boatScore(s, me, b, P, mem);
    if (b === c.leaky && !leakSeen) sc += 6 * P.seeLeak; // 못 알아챘으면 감점을 되돌린다
    if (sc > bestScore) {
      bestScore = sc;
      best = b;
    }
  }
  if (rnd(rt.botRng) < P.blunder) best = c.open[Math.floor(rnd(rt.botRng) * c.open.length)];
  return best;
}

/** 앞(가는 쪽)에서 길을 막고 있는 가장 가까운 사람 */
function blocker(s: MatchState, me: PlayerState, tx: number, tz: number): PlayerState | null {
  const dx = tx - me.x;
  const dz = tz - me.z;
  const d = Math.hypot(dx, dz) || 1;
  let best: PlayerState | null = null;
  let bestD = Infinity;
  for (const o of participants(s)) {
    if (o === me) continue;
    const ox = o.x - me.x;
    const oz = o.z - me.z;
    const od = Math.hypot(ox, oz);
    if (od > PUSH_RANGE * 0.95) continue;
    if ((ox * dx + oz * dz) / (od * d) < 0.6) continue;
    if (od < bestD) {
      best = o;
      bestD = od;
    }
  }
  return best;
}

/** 밀치기를 쓸 수 없으면 👊 (밀치기보다 덜 자주) */
function tryPunch(rt: HostRuntime, me: PlayerState, target: PlayerState, P: BotParams, chance = P.push * 0.7): boolean {
  const s = rt.state;
  if (!fightPhase(s) || me.hurt || s.t < me.punchCdAt || s.t < target.guardUntil || target.move === "down" || me.move !== "none") return false;
  if (d2(me, target) > PUNCH_RANGE * 0.95 || rnd(rt.botRng) > chance) return false;
  const a = Math.atan2(target.z - me.z, target.x - me.x);
  steer(rt, me.seat, Math.cos(a) * 0.4, Math.sin(a) * 0.4);
  me.face = a;
  pressPunch(rt, me.seat);
  return true;
}

/** 방금 나를 때리거나 민 사람이 아직 곁에 있으면 되갚기 · 자리 난 데 없이 곁에 붙은 사람과 다투기 */
function tryBrawl(rt: HostRuntime, me: PlayerState, P: BotParams, waiting: boolean): boolean {
  const s = rt.state;
  const foe = me.shovedBy >= 0 && s.t - me.shovedAt < 2500 ? s.players[me.shovedBy] : null;
  if (foe && inGame(s, foe) && tryPunch(rt, me, foe, P, 0.25 + P.push * 0.6)) return true;
  if (!waiting) return false;
  const near = participants(s).filter((o) => o !== me && d2(o, me) < PUNCH_RANGE);
  return near.length > 0 && tryPunch(rt, me, near[Math.floor(rnd(rt.botRng) * near.length)], P);
}

/** 🩹 다쳤고 급하지 않으면 붕대 (감는 중이면 가만히). true = 이번 생각은 여기까지 */
function tryHeal(rt: HostRuntime, me: PlayerState, P: BotParams, calm: boolean): boolean {
  const s = rt.state;
  if (me.healAt < 0) {
    if (!calm || !fightPhase(s) || me.move !== "none" || me.hp >= HP_MAX || rnd(rt.botRng) > 0.2 + P.push) return false;
    pressHeal(rt, me.seat);
  } else if (!calm) return false;
  steer(rt, me.seat, 0, 0);
  return true;
}

function tryPush(rt: HostRuntime, me: PlayerState, target: PlayerState, P: BotParams) {
  const s = rt.state;
  if (!pushPhase(s) || s.t < me.pushCdAt || me.move !== "none") {
    tryPunch(rt, me, target, P);
    return;
  }
  if (rnd(rt.botRng) > P.push) return;
  // 밀 사람 쪽을 보고 민다
  const a = Math.atan2(target.z - me.z, target.x - me.x);
  steer(rt, me.seat, Math.cos(a) * 0.4, Math.sin(a) * 0.4);
  me.face = a;
  pressPush(rt, me.seat);
}

export function botThink(rt: HostRuntime, seat: number) {
  const s = rt.state;
  const me = s.players[seat];
  if (!me) return;
  const mem = rt.bots[seat];
  const P = paramsFor(me.lv);
  // 🐦 유령: 예측만
  if (!inGame(s, me)) {
    if (s.call && mem.betRound !== s.round && canBet(s, seat) && s.t - s.phaseStart > 500 + rnd(rt.botRng) * 1500) {
      mem.betRound = s.round;
      const b = s.call.open[Math.floor(rnd(rt.botRng) * s.call.open.length)];
      setInput(rt, seat, { mx: 0, mz: 0, push: rt.inputs[seat].push, bet: b });
    }
    return;
  }
  if (s.t < mem.nextThinkAt) return;
  mem.nextThinkAt = s.t + P.think * (0.8 + rnd(rt.botRng) * 0.4);

  if (s.phase === "wander") {
    mem.target = -1;
    mem.reactAt = 0;
    const w = mem.wander;
    if (!w || s.t > w.until || d2(me, w) < 0.4) {
      const geo = geoOf(s);
      const ring = rnd(rt.botRng) < P.dance;
      const a = rnd(rt.botRng) * Math.PI * 2;
      const r = ring ? DANCE_IN + 0.35 + rnd(rt.botRng) * (DANCE_OUT - DANCE_IN - 0.7) : geo.funnelR + 1 + rnd(rt.botRng) * (geo.radius - geo.funnelR - 2);
      mem.wander = { x: Math.cos(a) * r, z: Math.sin(a) * r, until: s.t + 1500 + rnd(rt.botRng) * 2000 };
    }
    const target = mem.wander!;
    // 댄스 원 안이면 천천히 거닐기
    const slow = inDance(me.x, me.z) ? 0.55 : 1;
    steerTo(rt, me, target, { ...P, aim: P.aim + 0.1 }, 1.2 / slow);
    return;
  }

  if (s.phase !== "call" && s.phase !== "run") {
    steer(rt, seat, 0, 0);
    return;
  }
  const c = s.call;
  if (!c) return;
  if (mem.reactAt === 0) mem.reactAt = s.phaseStart + P.react * (0.85 + rnd(rt.botRng) * 0.3);
  if (s.t < mem.reactAt) {
    // 아직 못 알아챔 — 하던 산책 그대로
    if (mem.wander) steerTo(rt, me, mem.wander, P, 1.2);
    return;
  }

  // 맞으면 되갚는다 (잠금 게이지가 차는 보트 안에서는 참는다)
  if ((me.pod < 0 || s.boats[me.pod].lockStart < 0) && tryBrawl(rt, me, P, false)) return;

  // 보트 안
  if (me.pod >= 0) {
    const b = me.pod;
    const bs = s.boats[b];
    if (bs.state === "locked" || bs.state === "saved") {
      steerTo(rt, me, boatInside(geoOf(s).boats[b]), P, 0.6);
      return;
    }
    const mates = participants(s).filter((o) => o.pod === b);
    const wrongHat = c.hats && mates.some((o) => o.hat !== me.hat) && mates.filter((o) => o.hat === me.hat).length < mates.filter((o) => o.hat !== me.hat).length;
    const leakNow = bs.state === "leaky" || (b === c.leaky && rnd(rt.botRng) < P.seeLeak * 0.5);
    const order = [...mates].sort((a, q) => a.podSince - q.podSince);
    const myIdx = order.indexOf(me);
    const over = mates.length > c.n;
    if (leakNow || wrongHat || (over && myIdx >= c.n && rnd(rt.botRng) < P.yieldSense)) {
      // 나간다 — 다른 보트로
      const alt = c.open.filter((q) => q !== b);
      mem.target = alt.length ? alt.reduce((best, q) => (boatScore(s, me, q, P, { target: -1 }) > boatScore(s, me, best, P, { target: -1 }) ? q : best), alt[0]) : -1;
      if (mem.target >= 0) steerTo(rt, me, doorFront(s, mem.target), P, 0.3);
      else steerTo(rt, me, { x: 0, z: 0 }, P);
      return;
    }
    if (over && myIdx < c.n) {
      // 먼저 탄 쪽: 문 가까이 있는 늦게 탄 사람을 민다
      const late = order.slice(c.n).sort((a, q) => d2(me, a) - d2(me, q))[0];
      if (late && d2(me, late) < 1.4) tryPush(rt, me, late, P);
    }
    // 모자라고 시간이 없으면, 내가 마지막으로 탄 사람일 때 한 자리 빈 옆 보트로
    if (mates.length < c.n && runLeft(s) > 0 && runLeft(s) < 3000 && P.count > 0.4) {
      const fill = c.open.find((q) => q !== b && s.boats[q].state === "open" && s.boats[q].occ === c.n - 1 && d2(me, doorFront(s, q)) < 4.5);
      if (fill !== undefined && myIdx === mates.length - 1) {
        mem.target = fill;
        steerTo(rt, me, doorFront(s, fill), P, 0.3);
        return;
      }
    }
    mem.target = b;
    // 자리를 잡았으면 기다리는 동안 붕대
    if (!over && d2(me, boatInside(geoOf(s).boats[b])) < 0.9 && tryHeal(rt, me, P, true)) return;
    steerTo(rt, me, boatInside(geoOf(s).boats[b]), P, 0.6);
    return;
  }

  // 갑판에서 절뚝이면: 시간이 넉넉하고 가까이 아무도 없을 때만 붕대
  if (me.hurt && tryHeal(rt, me, P, runLeft(s) > 4500 && !participants(s).some((o) => o !== me && d2(o, me) < 2))) return;

  // 갑판: 보트 고르기 (지금 노리는 보트가 꽉 찼거나 잠겼으면 다시)
  const cur = mem.target;
  const curBad = cur < 0 || !c.open.includes(cur) || boatScore(s, me, cur, P, { target: -1 }) < -4;
  if (curBad || rnd(rt.botRng) < 0.15) mem.target = chooseBoat(rt, me, P);
  if (mem.target < 0) {
    steer(rt, seat, 0, 0);
    return;
  }
  // 문이 아직 안 열렸으면 문 앞에서 기다린다
  if (s.phase === "call") {
    steerTo(rt, me, doorFront(s, mem.target), P, 0.3);
    return;
  }
  // 이미 딱 찼거나 넘친 보트에는 들어가지 않고 문 앞에서 자리가 나길 기다린다
  const filled = participants(s).filter((o) => o.pod === mem.target).length;
  if (filled >= c.n) {
    if (tryBrawl(rt, me, P, true)) return;
    const geo = geoOf(s);
    const wait = { x: geo.boats[mem.target].dx * (geo.boats[mem.target].doorD - 1.3), z: geo.boats[mem.target].dz * (geo.boats[mem.target].doorD - 1.3) };
    steerTo(rt, me, wait, P, 0.4);
    mem.nextThinkAt = Math.min(mem.nextThinkAt, s.t + P.think * 0.6);
    return;
  }
  goBoat(rt, me, mem.target, P);
  // 문 앞을 막는 사람 밀기
  const front = doorFront(s, mem.target);
  if (d2(me, front) < 2) {
    const blk = blocker(s, me, front.x, front.z);
    if (blk && blk.pod < 0) tryPush(rt, me, blk, P);
  }
}
