/**
 * 한판 붙자! 봇 (룰북 §9) — 사람과 똑같이 단추만 누른다.
 *
 * 상대의 움직임을 바로 읽지 않는다: 상대 기술이 시작되고 `react` 프레임이 지나야 알아채고, 막는 높이도
 * 단계에 따라 틀린다. 생각과 무작위(s.rng)가 모두 시합 상태 안에 있어서, 온라인의 두 기기와 관전자가
 * 같은 봇을 똑같이 계산한다.
 */

import { BODY, BURST_COST, GAUGE_MAX, SLOTS, fighterAt, type Move, type Slot } from "./data";
import { IN, PH, SHOT_KINDS, ST, free, moveOf, roll, type Body, type Sim } from "./sim";

interface Skill {
  /** 상대 기술을 알아채는 데 걸리는 프레임 */
  react: number;
  /** 막을 확률 · 높이를 맞게 고를 확률 (%) */
  guard: number;
  read: number;
  /** 다음 행동까지 쉬는 프레임 */
  rest: number;
  /** 이어 치기 · 대공 · 빈틈 노리기 · 잡기 풀기 · 초필살 · 탈출 (%) */
  combo: number;
  anti: number;
  punish: number;
  tech: number;
  sup: number;
  burst: number;
}

const lerp = (a: number, b: number, k: number) => Math.round(a + (b - a) * k);
/** 1~10단계 */
export const SKILLS: readonly Skill[] = Array.from({ length: 11 }, (_, lv) => {
  const k = Math.max(0, lv - 1) / 9;
  const q = k * k * 0.4 + k * 0.6;
  return {
    react: lerp(40, 12, q),
    guard: lerp(12, 88, q),
    read: lerp(35, 90, q),
    rest: lerp(58, 4, q),
    combo: lerp(8, 96, q),
    anti: lerp(5, 82, q),
    punish: lerp(6, 90, q),
    tech: lerp(3, 58, q),
    sup: lerp(10, 90, q),
    burst: lerp(0, 60, q),
  };
});

/** 선수마다 좋아하는 거리와 싸우는 버릇 (무게) */
const HABIT: Record<string, { far: number; zone: number; grab: number; jump: number; rush: number }> = {
  hangyeol: { far: 1300, zone: 4, grab: 3, jump: 4, rush: 5 },
  maru: { far: 850, zone: 0, grab: 9, jump: 4, rush: 6 },
  beongae: { far: 800, zone: 0, grab: 4, jump: 3, rush: 9 },
  ara: { far: 2300, zone: 9, grab: 2, jump: 2, rush: 2 },
  deongsil: { far: 1200, zone: 0, grab: 4, jump: 6, rush: 6 },
  seorin: { far: 1450, zone: 4, grab: 2, jump: 3, rush: 4 },
};

/** 닿는 거리: 때리기 전에 다가가는 만큼 더하고 상대 몸의 절반을 더한다 */
function reachOf(m: Move): number {
  if (m.grab) return m.grab.range - 40 + (m.go ?? []).reduce((a, [f, z, v]) => a + Math.max(0, Math.min(z, m.grab!.at) - f) * v, 0);
  const h = m.hits[0];
  if (!h) return 0;
  return h.box[1] + (m.go ?? []).reduce((a, [f, z, v]) => a + Math.max(0, Math.min(z, h.at) - f) * v, 0) + BODY - 40;
}
const reachCache = new Map<string, number>();
function reach(b: Body, slot: Slot): number {
  const key = `${b.ch}:${slot}`;
  let v = reachCache.get(key);
  if (v === undefined) reachCache.set(key, (v = reachOf(fighterAt(b.ch).moves[slot])));
  return v;
}

const P = { none: 0, walk: 1, away: 2, guard: 3, low: 4, wait: 5, press: 6, jump: 7, dash: 8, backdash: 9, stand: 10 } as const;

const go = (b: Body, plan: number, t: number, arg = 0, step = 0) => {
  b.aP = plan;
  b.aT = t;
  b.aR = arg;
  b.aI = step;
};

/** 기술 하나를 누르는 입력. fwd/back = 상대 쪽·반대쪽 방향 비트 */
function keys(slot: Slot, fwd: number): number {
  switch (slot) {
    case "L1": case "L2": case "L3": case "JL": return IN.L;
    case "H": case "JH": return IN.H;
    case "FH": return IN.H | fwd;
    case "CL": return IN.L | IN.down;
    case "CH": return IN.H | IN.down;
    case "S": return IN.S;
    case "FS": return IN.S | fwd;
    case "DS": return IN.S | IN.down;
    case "SUP": return IN.U;
    case "THR": return IN.G;
  }
}
const BUTTONS = IN.L | IN.H | IN.S | IN.G | IN.U | IN.D;

/** 이번 프레임에 봇이 누를 것 */
export function botInput(s: Sim, k: number, level: number): number {
  if (s.phase !== PH.fight) return 0;
  const b = s.f[k], o = s.f[1 - k];
  const sk = SKILLS[Math.max(1, Math.min(10, level | 0))];
  const chance = (p: number) => roll(s, 100) < p;
  const right = o.x >= b.x;
  const fwd = right ? IN.right : IN.left, back = right ? IN.left : IN.right;
  const dist = Math.abs(o.x - b.x);
  // 단추는 떼었다가 다시 눌러야 먹는다
  const press = (slot: Slot) => {
    const w = keys(slot, fwd);
    return b.prev & w & BUTTONS ? w & ~BUTTONS : w;
  };
  if (s.frz > 0) return b.prev & ~BUTTONS;

  const om = o.st === ST.move ? moveOf(o) : null;
  const me = fighterAt(b.ch);
  const habit = HABIT[me.id];

  /* ── 맞는 중 ── */
  if (b.st === ST.hit || b.st === ST.fly) {
    b.aP = P.none;
    b.aT = 0;
    // 콤보가 길어지는 순간마다 한 번씩 탈출을 고민한다
    if (b.gauge >= BURST_COST && b.combo >= 3 && b.aS !== -b.combo && s.stop === 0) {
      b.aS = -b.combo;
      if (chance(Math.floor(sk.burst / 3) + (b.hp * 100 < me.hp * 30 ? 14 : 0))) return IN.U & ~b.prev ? IN.U : 0;
    }
    if (b.st === ST.fly && b.vy < 0 && b.y < 200 && b.aI !== 7) {
      b.aI = 7;
      if (chance(Math.floor(sk.guard / 2))) return IN.D;
    }
    return 0;
  }
  if (b.st === ST.thrown) {
    if (o.t === 2) b.aI = chance(sk.tech) ? 1 : 0;
    return b.aI === 1 && o.t >= 3 && !(b.prev & IN.G) ? IN.G : 0;
  }

  /* ── 막는 중: 높이만 고쳐 잡는다 ── */
  const lowNow = () => {
    if (!om) return b.cro === 1;
    const next = om.hits.find((h) => o.t < h.at + h.len);
    if (!next) return b.cro === 1;
    return next.level === "low" ? o.t >= sk.react - 4 : next.level === "over" ? o.t < sk.react : b.cro === 1;
  };
  if (b.st === ST.guard) return back | (lowNow() ? IN.down : 0);

  /* ── 내 기술 도중: 맞았으면 잇는다 ── */
  if (b.st === ST.move) {
    const m = moveOf(b)!;
    if (b.touch && b.t - b.tt < 12 && b.aS !== s.frame - b.t) {
      // 닿은 기술마다 한 번만 정한다
      b.aS = s.frame - b.t;
      const hit = b.touch === 2;
      b.aR = 0;
      if (hit ? chance(sk.combo) : chance(Math.floor(sk.combo / 3) + 12)) {
        const next = follow(s, b, o, m, hit, sk, chance);
        if (next) b.aR = SLOTS.indexOf(next) + 1;
      }
    }
    if (b.aR && b.touch && b.t - b.tt < 13) return press(SLOTS[b.aR - 1]);
    if (m.air && !b.touch) return 0;
    return 0;
  }
  if (b.st === ST.air) {
    // 내려오면서 때린다
    if (!b.air && b.vy < -10 && dist < 1150 && b.y < 1000 && b.aP === P.jump) {
      b.aP = P.none;
      return press(chance(70) ? "JH" : "JL");
    }
    return 0;
  }
  if (!free(b) && b.st !== ST.dash) return 0;

  /* ── 자유로울 때 ── */
  // 굳은 상대에게 바로 잇기
  const inRange = (slot: Slot, extra = 0) => dist <= reach(b, slot) + extra;
  if (o.st === ST.hit && o.stun > 3 && b.aS !== s.frame - o.t) {
    b.aS = s.frame - o.t;
    if (chance(sk.combo)) {
      const best: Slot | null = o.stun > me.moves.H.hits[0].at && inRange("H", -80) ? "H" : o.stun > me.moves.L1.hits[0].at && inRange("L1") ? "L1" : null;
      if (best) go(b, P.press, 6, SLOTS.indexOf(best) + 1);
    }
  }
  if (o.st === ST.fly && o.jug < 4 && o.hp > 0 && o.vy < 0 && o.y > 250 && o.y < 1100 && b.aS !== s.frame - o.t) {
    b.aS = s.frame - o.t;
    if (chance(sk.combo)) {
      const slot: Slot | null = b.gauge >= GAUGE_MAX && chance(sk.sup) && !me.moves.SUP.grab && dist < 1500 ? "SUP" : me.moves.FS.hits.length && inRange("FS") && me.id !== "deongsil" ? "FS" : inRange("L1", 60) ? "L1" : null;
      if (slot) go(b, P.press, 6, SLOTS.indexOf(slot) + 1);
    }
  }

  // 상대가 때리려 한다: 알아챌 시간이 지난 뒤 한 번만 정한다
  const born = s.frame - o.t;
  if (om && o.t >= sk.react && b.aS !== born && b.aP !== P.press) {
    const last = om.hits[om.hits.length - 1];
    const end = last ? last.at + last.len : (om.grab ? om.grab.at + om.grab.len : 0);
    if (o.t < end && dist < (last ? last.box[1] : 900) + 1500) {
      b.aS = born;
      const next = om.hits.find((h) => o.t < h.at + h.len);
      if (om.grab) {
        // 잡으러 온다: 뛰거나 물러선다
        if (chance(sk.guard)) go(b, chance(50) ? P.backdash : P.jump, 6);
      } else if (om.air || o.y > 300) {
        if (chance(sk.anti) && dist < 1000 && me.moves.DS.hits.length + (me.moves.DS.grab ? 1 : 0) > 0) go(b, P.press, 6, SLOTS.indexOf("DS") + 1);
        else if (chance(sk.guard)) go(b, P.guard, end - o.t + 4);
      } else if (me.moves.DS.parry && dist < 1200 && chance(Math.floor(sk.anti / 3))) go(b, P.press, 6, SLOTS.indexOf("DS") + 1);
      else if (chance(sk.guard)) {
        const wantLow = next?.level === "low";
        const right2 = chance(sk.read);
        go(b, (wantLow ? right2 : !right2 && next?.level !== "mid") ? P.low : P.guard, end - o.t + 3);
      }
    } else if (o.t >= end && om.total - o.t > 6) {
      b.aS = born;
      // 헛친 상대의 빈틈
      if (chance(sk.punish)) {
        const left = om.total - o.t;
        const opts: Slot[] = [];
        for (const slot of ["H", "FS", "L1"] as const) {
          const mv = me.moves[slot];
          if (mv.hits.length && mv.hits[0].at < left && inRange(slot)) opts.push(slot);
        }
        if (b.gauge >= GAUGE_MAX && chance(sk.sup) && dist < (me.moves.SUP.grab ? 1050 : 1700) && left > 9) opts.unshift("SUP");
        if (opts.length) go(b, P.press, 6, SLOTS.indexOf(opts[0]) + 1);
        else if (dist > 900 && dist < 2200) go(b, P.dash, 6);
      }
    }
  }
  // 뛰어드는 상대
  if (o.st === ST.air && o.vy < 20 && dist < 1000 && b.aS !== born && o.t >= Math.floor(sk.react * 0.8)) {
    b.aS = born;
    if (chance(sk.anti)) {
      const d = me.moves.DS;
      if (d.hits.length || d.grab) go(b, P.press, 6, SLOTS.indexOf("DS") + 1);
      else go(b, P.guard, 22);
    } else if (chance(sk.guard)) go(b, P.guard, 22);
  }
  // 날아오는 것
  const sh = s.shots.find((p) => p.own !== k && p.hits > 0 && ((p.vx !== 0 && (b.x - p.x) * p.vx > 0 && Math.abs(b.x - p.x) < 1000) || (SHOT_KINDS[p.k] === "bolt" && Math.abs(b.x - p.x) < 420)));
  if (sh && b.aP !== P.guard && b.aP !== P.jump && b.aP !== P.away && b.aS !== s.frame - sh.t && sh.t >= Math.floor(sk.react * 0.7)) {
    b.aS = s.frame - sh.t;
    const kind = SHOT_KINDS[sh.k];
    if (chance(sk.guard + 8)) {
      if (kind === "bolt") go(b, chance(60) ? P.dash : P.guard, 20);
      else if (kind !== "tiger" && chance(sk.anti) && Math.abs(b.x - sh.x) > 420) go(b, P.jump, 6);
      else go(b, P.guard, kind === "tiger" ? 60 : 24);
    }
  }

  /* ── 하던 계획 ── */
  if (b.aT > 0 && b.aP !== P.none) {
    b.aT--;
    switch (b.aP) {
      case P.walk:
        if (dist < 480) b.aT = 0;
        return fwd;
      case P.away:
        return back;
      case P.guard:
        return back;
      case P.low:
        return back | IN.down;
      case P.press: {
        const slot = SLOTS[b.aR - 1];
        const w = press(slot);
        if (w & BUTTONS) b.aT = 0;
        return w;
      }
      case P.jump:
        if (b.aT > 2) return IN.up | (b.aR === 2 ? 0 : fwd);
        if (b.aT === 0) b.aT = 1;
        return 0;
      case P.dash:
        b.aT = 0;
        return b.prev & IN.D ? fwd : IN.D | fwd;
      case P.backdash:
        b.aT = 0;
        return b.prev & IN.D ? back : IN.D | back;
      case P.stand:
      case P.wait:
        return 0;
    }
  }
  if (b.st === ST.dash) return 0;

  /* ── 새 계획 ── */
  const weights: [number, () => void][] = [];
  const add = (w: number, f: () => void) => {
    if (w > 0) weights.push([Math.round(w), f]);
  };
  const doMove = (slot: Slot) => () => go(b, P.press, 4, SLOTS.indexOf(slot) + 1);
  const turtle = o.gd === 1 || o.st === ST.guard || o.wk < 0;
  const down = o.st === ST.down || o.st === ST.rise;
  const lv = Math.max(1, Math.min(10, level));
  const { far, zone, grab, jump, rush } = habit;

  if (!down) {
    if (inRange("THR", -60)) add(6 + grab * 2 + (turtle ? 16 : 0), doMove("THR"));
    if (inRange("L1", -30)) add(34 + rush, doMove("L1"));
    if (inRange("CL", -30)) add(12 + (o.cro ? 0 : 8), doMove("CL"));
    if (inRange("H", -30)) add(dist > reach(b, "L1") ? 34 : 12, doMove("H"));
    if (inRange("CH", -40)) add(10 + (turtle && !o.cro ? 10 : 0), doMove("CH"));
    if (inRange("FH", -40)) add(5 + (o.cro ? 20 : 0) + (turtle ? 6 : 0), doMove("FH"));
    if (b.gauge >= GAUGE_MAX && me.moves.SUP.grab && dist < 1000) add((sk.sup * 3) / 5, doMove("SUP"));
    // 필살기는 저마다 쓸 자리가 다르다
    if (me.moves.S.grab && dist < 860) add(18 + (turtle ? 22 : 0), doMove("S"));
    if (me.moves.S.hits.length && inRange("S", -40)) add(12, doMove("S"));
    if (me.moves.S.shot && dist > 1300 && !s.shots.some((p) => p.own === k && p.vx)) add(8 + zone * 5, doMove("S"));
    if (me.id === "ara" && dist > 900 && !s.shots.some((p) => p.own === k && SHOT_KINDS[p.k] === "bolt")) add(20, doMove("FS"));
    if (me.id === "ara" && dist > 1100 && !s.shots.some((p) => p.own === k && SHOT_KINDS[p.k] === "seal")) add(16, doMove("DS"));
    if (me.moves.SUP.shot && b.gauge >= GAUGE_MAX && dist < 3000) add(sk.sup / 6, doMove("SUP"));
    if (me.moves.FS.hits.length && me.id !== "ara" && inRange("FS", -120) && dist > 620) add(10 + rush, doMove("FS"));
    if (me.moves.DS.parry && dist < 1000) add(4, doMove("DS"));
  }
  if (dist > 900 && dist < 2300) add(jump * 3 + 2, () => go(b, P.jump, 8, 1));
  if (dist > far + 150) {
    add(30 + rush * 4, () => go(b, P.walk, 8 + roll(s, 16)));
    add(rush * 3 + lv, () => go(b, P.dash, 4));
  } else if (dist > 620) add(18 + rush * 2, () => go(b, P.walk, 6 + roll(s, 10)));
  if (dist < far - 500) {
    add(12 + zone * 4, () => go(b, P.away, 10 + roll(s, 14)));
    add(6 + zone * 2, () => go(b, P.backdash, 4));
  }
  if (down) add(24, () => go(b, dist > 900 ? P.walk : P.wait, 8));
  add(8 + lv, () => go(b, chance(40) ? P.low : P.guard, 10 + roll(s, 14)));
  add(26 - lv * 2, () => go(b, P.wait, 12 + roll(s, 20)));

  // 낮은 단계는 뜸을 들인다
  if (sk.rest > 6 && b.aP !== P.wait && chance(Math.min(90, sk.rest + 18))) {
    go(b, P.wait, Math.floor(sk.rest / 2) + roll(s, sk.rest));
    return 0;
  }
  const total = weights.reduce((a, [w]) => a + w, 0);
  let n = roll(s, Math.max(1, total));
  for (const [w, f] of weights) {
    n -= w;
    if (n < 0) {
      f();
      break;
    }
  }
  return b.aP === P.walk ? fwd : b.aP === P.away || b.aP === P.guard ? back : b.aP === P.low ? back | IN.down : 0;
}

/** 닿은 기술 다음에 이을 기술 */
function follow(s: Sim, b: Body, o: Body, m: Move, hit: boolean, sk: Skill, chance: (p: number) => boolean): Slot | null {
  const me = fighterAt(b.ch);
  if (m.air) return m.id === "JL" && hit ? "JH" : null;
  const dist = Math.abs(o.x - b.x);
  const sup = b.gauge >= GAUGE_MAX && !me.moves.SUP.grab && hit && chance(sk.sup);
  const special: Slot | null =
    me.id === "maru" ? (dist < 1500 ? "FS" : null)
    : me.id === "ara" ? (hit ? "S" : "S")
    : me.id === "deongsil" ? "S"
    : me.id === "beongae" ? (hit ? (chance(50) ? "FS" : "S") : "S")
    : me.id === "seorin" ? (hit ? "FS" : "S")
    : hit ? "FS" : "S";
  if (m.kind === "special") return sup ? "SUP" : null;
  if (m.id === "L1" || m.id === "CL") return "L2";
  if (m.id === "L2") return "L3";
  if (m.id === "CH") return null;
  if (m.id === "L3" || m.kind === "heavy") {
    if (sup) return "SUP";
    // 막혔을 때는 가끔만 (필살기가 막히면 빈틈이 크다)
    return hit || chance(35) ? special : null;
  }
  return null;
}
