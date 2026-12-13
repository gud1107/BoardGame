import { BODY_R, MAX_SPEED, PIN_H, SLOW_SCALE, ZONE_MAX_Z, ZONE_MIN_Z } from "./data";
import { airborne, ballPos, press, rnd, setInput, type Ball, type BallPos, type HostRuntime, type MatchState, type PlayerState } from "./sim";

/**
 * 핀의 반격 AI (Lv.1~10). 숨은 정보가 없는 게임이라 봇도 사람과 같은 화면 정보만 쓴다
 * (굴러오는 공, 바닥에 그려지는 지나갈 길, 아이템).
 *
 * 생각 순서: ① 갈 만한 곳 후보(가로 여러 칸 × 세로 3줄 + 제자리)마다, 지금부터 몇 초 앞까지
 * 공들이 어디로 지나갈지 미리 굴려 보고 위험 점수를 매긴다(가는 동안의 위치도 따진다) → 가장 안전한 곳으로
 * ② 곧 맞을 것 같으면: 넘을 수 있는 공이면 점프, 아니면 대시로 비상 탈출 ③ 쓰러지면 😈 볼러로
 * 살아 있는 핀을 조준해 굴린다.
 * 레벨이 낮을수록 늦게 반응하고, 앞을 덜 보고, 휘는 공·튀는 공을 곧은 공으로 착각하고, 점프·대시를 덜 쓴다.
 * 수치는 balance.sim.test.ts 셀프플레이로 맞췄다.
 */

export interface BotParams {
  /** 다시 생각하는 간격 ms (반응 속도) */
  think: number;
  /** 몇 초 앞까지 보나 */
  horizon: number;
  /** 몸 둘레 여유 (m) */
  margin: number;
  /** 훅 볼이 휘는 걸 아나 */
  hookAware: boolean;
  /** 통통 볼이 튀는 걸 아나 (밑으로 지나가기) */
  bounceAware: boolean;
  /** 비상시 점프 확률 */
  jump: number;
  /** 비상시 대시 확률 */
  dash: number;
  /** 가려는 곳 흔들림 (m) */
  noise: number;
  /** 아이템 욕심 (m 안이면 노린다) */
  greed: number;
  /** 볼러 조준 오차 (조준 범위 -1~1 기준) */
  bowlAim: number;
}

export function botParams(lv: number): BotParams {
  const k = (Math.max(1, Math.min(10, lv)) - 1) / 9;
  return {
    think: Math.round(430 - k * 360),
    horizon: 0.55 + k * 1.45,
    margin: 0.02 + k * 0.3,
    hookAware: lv >= 4,
    bounceAware: lv >= 6,
    jump: lv <= 1 ? 0 : 0.25 + k * 0.7,
    dash: lv <= 3 ? 0 : 0.2 + k * 0.75,
    noise: 1.1 - k * 1.0,
    greed: k * 3.2,
    bowlAim: 0.5 - k * 0.42,
  };
}

const bp: BallPos = { x: 0, y: 0, z: 0 };

/** 봇 눈에 보이는 공 위치 (낮은 레벨은 휘기·튀기를 모른다) */
function seenPos(b: Ball, bt: number, s: MatchState, P: BotParams): BallPos {
  if ((b.ax !== 0 && !P.hookAware) || (b.bounce && !P.bounceAware)) {
    const fake = { ...b, ax: 0, bounce: false } as Ball;
    return ballPos(fake, bt, s.width, bp);
  }
  return ballPos(b, bt, s.width, bp);
}

/** 이 길로 가면 얼마나 위험한가: 지금 → 목표까지 직선으로 가고 그 자리에 머문다고 보고 공을 미리 굴린다 */
function danger(s: MatchState, p: PlayerState, gx: number, gz: number, P: BotParams, slow: number): number {
  const dist = Math.hypot(gx - p.x, gz - p.z);
  const travel = dist / MAX_SPEED;
  let d = 0;
  const steps = Math.max(4, Math.round(P.horizon / 0.08));
  for (const b of s.balls) {
    // 이미 지나갔거나 아직 한참 먼 공은 건너뛴다
    const cz = ballPos(b, s.bt, s.width, bp).z;
    if (cz - b.r > Math.max(p.z, gz) + 0.6) continue;
    if ((Math.min(p.z, gz) - 1.2 - cz) / (b.vz * slow) > P.horizon) continue;
    for (let i = 1; i <= steps; i++) {
      const tau = (i / steps) * P.horizon;
      const u = travel > 0 ? Math.min(1, tau / travel) : 1;
      const x = p.x + (gx - p.x) * u;
      const z = p.z + (gz - p.z) * u;
      const pos = seenPos(b, s.bt + tau * 1000 * slow, s, P);
      if (Math.abs(pos.z - z) > b.r + 1.2) continue;
      // 튀는 공은 높이 떠 있을 때 지나갈 수 있다 (알아챈 봇만)
      if (pos.y - b.r > PIN_H) continue;
      const gap = Math.hypot(pos.x - x, pos.z - z) - b.r - BODY_R - P.margin;
      if (gap < 0) d += 10 * (1.4 - tau / P.horizon);
      else if (gap < 0.5) d += (0.5 - gap) * 2 * (1.2 - tau / P.horizon);
    }
  }
  return d;
}

/** 지금 자리에서 곧(0.35초 안) 맞는가 → 그 공 */
function imminent(s: MatchState, p: PlayerState, slow: number): Ball | null {
  for (const b of s.balls) {
    for (const tau of [0.08, 0.16, 0.24, 0.32]) {
      const pos = ballPos(b, s.bt + tau * 1000 * slow, s.width, bp);
      if (pos.y - b.r > PIN_H) continue;
      if (Math.hypot(pos.x - p.x, pos.z - p.z) < b.r + BODY_R * 0.9) return b;
    }
  }
  return null;
}

export function botThink(rt: HostRuntime, seat: number) {
  const s = rt.state;
  const p = s.players[seat];
  const mem = rt.bots[seat];
  const P = botParams(p.lv);
  const R = rt.botRng;
  if (!p.alive) {
    botBowl(rt, p, P);
    return;
  }
  const slow = s.t < s.slowUntil ? SLOW_SCALE : 1;
  if (s.t >= mem.nextThinkAt) {
    mem.nextThinkAt = s.t + P.think * (0.8 + rnd(R) * 0.4);
    const half = s.width / 2 - BODY_R - 0.1;
    const cands: [number, number][] = [[p.x, p.z]];
    const cols = 11;
    for (let i = 0; i < cols; i++) {
      const x = -half + (2 * half * i) / (cols - 1);
      for (const z of [ZONE_MIN_Z + 1.2, 0.6, ZONE_MAX_Z - 1.0]) cands.push([x, z]);
    }
    // 가까운 아이템
    for (const it of s.items) if (Math.hypot(it.x - p.x, it.z - p.z) < P.greed) cands.push([it.x, it.z]);
    let best = cands[0];
    let bestScore = Infinity;
    for (const [x, z] of cands) {
      const dist = Math.hypot(x - p.x, z - p.z);
      let sc = danger(s, p, x, z, P, slow) + dist * 0.08 + Math.abs(x) * 0.03 + (rnd(R) - 0.5) * P.noise * 0.6;
      if (s.items.some((it) => Math.hypot(it.x - x, it.z - z) < 0.3)) sc -= 0.8;
      if (sc < bestScore) {
        bestScore = sc;
        best = [x, z];
      }
    }
    mem.gx = best[0] + (rnd(R) - 0.5) * P.noise * 0.4;
    mem.gz = best[1];
    // 비상: 곧 맞는다
    const threat = imminent(s, p, slow);
    if (threat && !airborne(p)) {
      const hop = !threat.bounce && threat.r < 0.6;
      if (hop && rnd(R) < P.jump) press(rt, seat, "jump");
      else if (s.t >= p.dashCdAt && rnd(R) < P.dash) {
        // 목표 쪽으로 대시 (목표가 제자리면 공 반대쪽 옆으로)
        let dx = mem.gx - p.x;
        let dz = mem.gz - p.z;
        if (Math.hypot(dx, dz) < 0.4) {
          const pos = ballPos(threat, s.bt, s.width, bp);
          dx = Math.sign(p.x - pos.x) || 1;
          dz = 0;
        }
        const l = Math.hypot(dx, dz) || 1;
        setInput(rt, seat, { mx: dx / l, mz: dz / l, jump: rt.inputs[seat].jump, dash: rt.inputs[seat].dash });
        press(rt, seat, "dash");
        return;
      }
    }
  }
  // 목표로 이동 (가까우면 살살)
  const dx = mem.gx - p.x;
  const dz = mem.gz - p.z;
  const l = Math.hypot(dx, dz);
  const k = l < 0.12 ? 0 : Math.min(1, l / 0.6);
  setInput(rt, seat, { mx: l > 0 ? (dx / l) * k : 0, mz: l > 0 ? (dz / l) * k : 0, jump: rt.inputs[seat].jump, dash: rt.inputs[seat].dash });
}

/** 😈 볼러 봇: 살아 있는 핀 하나를 골라 그쪽으로 조준을 옮기고, 맞으면 굴린다 */
function botBowl(rt: HostRuntime, p: PlayerState, P: BotParams) {
  const s = rt.state;
  if (!s.options.bowlers || p.falling) {
    setInput(rt, p.seat, { mx: 0, mz: 0, jump: rt.inputs[p.seat].jump, dash: rt.inputs[p.seat].dash });
    return;
  }
  const mem = rt.bots[p.seat];
  const alive = s.players.filter((q) => q.alive);
  if (alive.length === 0) return;
  if (s.t >= mem.nextThinkAt) {
    mem.nextThinkAt = s.t + 900 + rnd(rt.botRng) * 900;
    const tgt = alive[Math.floor(rnd(rt.botRng) * alive.length)];
    mem.gx = Math.max(-1, Math.min(1, tgt.x / (s.width / 2 - 0.5) + (rnd(rt.botRng) - 0.5) * 2 * P.bowlAim));
  }
  const d = mem.gx - p.aim;
  const mx = Math.abs(d) < 0.04 ? 0 : Math.sign(d) * Math.min(1, Math.abs(d) * 4);
  setInput(rt, p.seat, { mx, mz: 0, jump: rt.inputs[p.seat].jump, dash: rt.inputs[p.seat].dash });
  if (Math.abs(d) < 0.06 && s.t >= p.bowlCdAt) press(rt, p.seat, "jump");
}
