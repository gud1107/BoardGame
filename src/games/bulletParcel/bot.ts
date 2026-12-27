import { DOORS, EDGE, FOCUS_SPEED, H, HIT_R, MAX_CARRY, MAX_STARS, SPEED, W } from "./data";
import { bulletAt, expand, laserDist, wiped, type Volley } from "./patterns";
import { dropIndex, rnd, sendParcel, speedK, popBubble, type HostRuntime, type MatchState, type PlayerState } from "./sim";

/**
 * 탄막 택배 봇 (룰북 §9). 탄 위치가 결정적이라 봇은 정말로 "몇백 ms 뒤"를 내다볼 수 있다.
 * 그래서 레벨 차이는 ① 얼마나 멀리 보나(내다보는 시점 수) ② 얼마나 자주 다시 생각하나
 * ③ 가끔 엉뚱한 방향(실수) ④ 탄과 얼마나 여유를 두나 ⑤ ⭐를 얼마나 모아서 보내나
 * ⑥ 상자를 한 번에 몇 개까지 드나로 만든다.
 */

interface Tune {
  horizons: number[];
  thinkMs: number;
  noise: number;
  margin: number;
  slow: boolean;
  /** 일하러 가려는 마음 (멀리 볼수록 위험 점수가 커지므로 그만큼 같이 키운다) */
  work: number;
}

function tune(level: number): Tune {
  const lv = Math.max(1, Math.min(10, level));
  const horizons = lv <= 2 ? [130] : lv <= 4 ? [100, 230] : lv <= 7 ? [80, 180, 300] : [60, 140, 240, 360, 480];
  return {
    horizons,
    thinkMs: Math.round(250 - 21 * lv),
    noise: Math.max(0, (9 - lv) * 0.035),
    margin: 0.8 + lv * 0.45,
    slow: lv >= 6,
    work: lv <= 7 ? 0.14 : 0.42,
  };
}

const DIRS: [number, number][] = [[0, 0]];
for (let i = 0; i < 8; i++) DIRS.push([Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);

const tmp = { x: 0, y: 0 };

/** 이 자리 이 시각이 얼마나 위험한가 (맞으면 큰 값, 가까울수록 조금씩) */
function danger(vs: Volley[], seat: number, bubbleAt: number, x: number, y: number, t: number, margin: number): number {
  let d = 0;
  for (const v of vs) {
    if (v.seat !== seat) continue;
    const e = expand(v);
    if (t >= e.end) continue;
    for (const b of e.bullets) {
      if (!bulletAt(b, t, tmp) || wiped(b.ts, t, bubbleAt)) continue;
      const dx = tmp.x - x;
      const dy = tmp.y - y;
      const d2 = dx * dx + dy * dy;
      const hit = b.r * 0.8 + HIT_R + margin;
      if (d2 < hit * hit) d += 1000;
      else if (d2 < 900) d += 30 / (1 + d2 * 0.05);
    }
    for (const l of e.lasers) {
      // 예고 중인 레이저도 피한다 (켜지기 직전부터)
      if (t < l.ts - 250 || t >= l.te || wiped(l.ts, t, bubbleAt)) continue;
      const ld = laserDist(l, x, y);
      if (ld < l.hw + HIT_R + margin + 2) d += t >= l.ts ? 1000 : 400;
    }
  }
  return d;
}

/** 지금 가야 할 곳: 내려놓을 문 또는 들 상자. 부재중인지는 모른다(사람과 같은 정보) */
export function workGoal(s: MatchState, p: PlayerState): { x: number; y: number } | null {
  if (dropIndex(p.carry, p.x, p.y) >= 0) return p;
  const cap = p.level <= 3 ? 1 : p.level <= 7 ? 2 : MAX_CARRY;
  let best: { x: number; y: number } | null = null;
  let bd = Infinity;
  for (const c of p.carry) {
    const d = DOORS[c.door];
    const k = Math.hypot(d.x - p.x, d.y - p.y);
    if (k < bd) {
      bd = k;
      best = d;
    }
  }
  if (p.carry.length >= cap) return best;
  for (const b of s.boxes) {
    if (b.seat !== p.seat) continue;
    const k = Math.hypot(b.x - p.x, b.y - p.y);
    if (k < bd) {
      bd = k;
      best = b;
    }
  }
  return best;
}

export function botThink(rt: HostRuntime, seat: number) {
  const s = rt.state;
  const p = s.players[seat];
  const m = rt.bots[seat];
  if (!p || !p.alive || s.t < m.nextThinkAt) return;
  const T = tune(p.level);
  m.nextThinkAt = s.t + T.thinkMs * (0.8 + rnd(rt.botRng) * 0.4);

  if (s.phase === "intro") {
    m.mx = (W / 2 - p.x) / 60;
    m.my = (H * 0.7 - p.y) / 60;
    m.focus = false;
    return;
  }
  if (s.phase !== "play") return;

  /* ── 움직임 ── */
  if (rnd(rt.botRng) < T.noise) {
    const d = DIRS[1 + Math.floor(rnd(rt.botRng) * 8)];
    m.mx = d[0];
    m.my = d[1];
    m.focus = false;
  } else {
    const goal = workGoal(s, p);
    let best = Infinity;
    let bx = 0;
    let by = 0;
    let bf = false;
    let bestDanger = 0;
    const run = SPEED * speedK(p, s);
    const speeds: [number, boolean][] = T.slow ? [[run, false], [FOCUS_SPEED, true]] : [[run, false]];
    for (const [sp, focus] of speeds) {
      for (const [dx, dy] of DIRS) {
        if (focus && dx === 0 && dy === 0) continue;
        let score = 0;
        for (let i = 0; i < T.horizons.length; i++) {
          const h = T.horizons[i];
          const x = Math.max(EDGE, Math.min(W - EDGE, p.x + dx * sp * (h / 1000)));
          const y = Math.max(EDGE, Math.min(H - EDGE, p.y + dy * sp * (h / 1000)));
          // 가까운 미래일수록 무겁게
          score += danger(s.volleys, seat, p.bubbleAt, x, y, s.t + h, T.margin) * (1.4 - i * 0.18);
        }
        const h0 = T.horizons[T.horizons.length - 1] / 1000;
        const ex = Math.max(EDGE, Math.min(W - EDGE, p.x + dx * sp * h0));
        const ey = Math.max(EDGE, Math.min(H - EDGE, p.y + dy * sp * h0));
        // 가장자리는 몰리기 쉬워서 싫다 · 가운데 아래쪽을 조금 좋아한다
        const edge = Math.min(ex, W - ex, ey, H - ey);
        if (edge < 34) score += (34 - edge) * 0.6;
        score += Math.hypot(ex - W / 2, ey - H * 0.62) * 0.02;
        if (goal) score += Math.hypot(goal.x - ex, goal.y - ey) * T.work;
        if (focus) score += 0.4;
        if (score < best) {
          best = score;
          bx = dx;
          by = dy;
          bf = focus;
          bestDanger = score;
        }
      }
    }
    m.mx = bx;
    m.my = by;
    m.focus = bf;
    // 피할 길이 없다 → 뽁뽁이 (Lv.3부터, 체력이 적을 때)
    if (bestDanger >= 900 && p.bubble > 0 && p.level >= 3 && (p.hp <= 1 || (p.level >= 7 && p.hp <= 2)) && s.t >= p.invulnUntil) popBubble(s, seat);
  }

  /* ── 발송 ── */
  if (p.stars <= 0) {
    m.holdTo = 0;
    return;
  }
  if (m.holdTo === 0) {
    const r = rnd(rt.botRng);
    m.holdTo = p.level <= 3 ? 1 + Math.floor(r * 2) : p.level <= 7 ? 3 + Math.floor(r * 2) : MAX_STARS;
    m.sendAt = s.t + 250 + (10 - p.level) * 60;
  }
  if (s.t < m.sendAt) return;
  const incoming = s.parcels.some((q) => q.to === seat);
  const risky = p.hp <= 1 && p.stars >= 2;
  const smartOffset = incoming && p.level >= 4;
  if (p.stars >= m.holdTo || smartOffset || (risky && p.level >= 5)) {
    sendParcel(s, seat);
    m.holdTo = 0;
  }
}
