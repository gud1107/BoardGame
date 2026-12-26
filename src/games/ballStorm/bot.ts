import { BALL_INFO, BODY_R, BOMB_MS, BOMB_R, CRATE_COST, TOOL_INFO, speedOf, type ToolKind } from "./data";
import { keepInside, moveBall, wallPoint, type Ball } from "./physics";
import { angDiff, batTarget, cratePool, harmless, ownerOf, press, rnd, setMove, shopBuy, upCost, type HostRuntime, type MatchState, type PlayerState } from "./sim";

/**
 * 공벼락 AI (Lv.1~10). 숨은 정보가 없는 게임이라 봇도 사람과 같은 화면 정보만 쓴다(공·대포 조준선·코인).
 *
 * ① 공마다 앞으로 지나갈 길을 `moveBall`로 미리 굴려 본다(모든 봇이 같은 예측을 나눠 쓴다)
 * ② 갈 만한 곳 후보마다 "가는 동안 + 도착해서" 맞을 위험을 매겨 가장 안전한 쪽으로
 * ③ 곧 맞을 것 같으면 점프·구르기·도구 ④ 상점에선 코인을 쓰고 ⑤ 탈락하면 관중 대포를 쏜다.
 * 레벨이 낮을수록 늦게 반응하고, 덜 멀리 보고, 벽에 튕긴 뒤의 길을 모르고, 비상 행동을 자주 놓친다.
 */

export interface BotParams {
  think: number;
  /** 몇 초 앞까지 보나 */
  horizon: number;
  margin: number;
  /** 벽에 튕긴 뒤의 길도 읽나 */
  bounceAware: boolean;
  /** 비상시 행동을 해낼 확률 */
  reflex: number;
  /** 도구를 공격에도 쓰나 */
  attack: number;
  noise: number;
  greed: number;
  /** 관중 대포 조준 오차 (rad) */
  aimErr: number;
}

export function botParams(lv: number): BotParams {
  const k = (Math.max(1, Math.min(10, lv)) - 1) / 9;
  return {
    think: Math.round(420 - k * 330),
    horizon: 0.45 + k * 0.85,
    margin: k * 0.28,
    bounceAware: lv >= 4,
    reflex: 0.12 + k * 0.76,
    attack: lv <= 2 ? 0 : k,
    noise: 1.2 - k * 1.1,
    greed: 1 + k * 3.5,
    aimErr: 0.6 - k * 0.5,
  };
}

/* ── 앞날 읽기 (봇들이 나눠 씀) ─────────────────────────────────────── */

const DT = 1 / 30;
/** 미리 굴려 보는 칸 수 (0.1초 간격 × 14 = 1.4초) */
const N = 14;

interface Track {
  b: Ball;
  /** [x0,z0,x1,z1,…] 0.1초마다 */
  p: Float32Array;
  /** 이 칸부터 존재 (조준 중인 공은 나중에 나온다) */
  from: number;
  /** 첫 튕김 칸 */
  bounceAt: number;
}

let cache: { s: MatchState; t: number; tracks: Track[] } | null = null;

function track(b: Ball, s: MatchState, from: number): Track {
  const g = { ...b };
  const p = new Float32Array(N * 2);
  let bounceAt = N;
  for (let i = 0; i < N; i++) {
    if (i >= from) for (let k = 0; k < 3; k++) if (moveBall(g, DT, s.t + i * 100, s.arena) && bounceAt === N) bounceAt = i;
    p[i * 2] = g.x;
    p[i * 2 + 1] = g.z;
  }
  return { b, p, from, bounceAt };
}

export function tracksOf(s: MatchState): Track[] {
  if (cache && cache.s === s && s.t - cache.t < 45 && s.t >= cache.t) return cache.tracks;
  const tracks = s.balls.map((b) => track(b, s, 0));
  for (const a of s.aims) {
    const from = Math.floor((a.fireAt - s.t) / 100);
    if (from >= N) continue;
    const g: Ball = { id: a.id, kind: a.kind, x: a.x, z: a.z, vx: a.vx, vz: a.vz, r: BALL_INFO[a.kind].r, hops: 0, born: a.fireAt, frostUntil: 0, by: -1, via: "none", ownTill: 0, near: 0, over: 0 };
    tracks.push(track(g, s, Math.max(0, from)));
  }
  cache = { s, t: s.t, tracks };
  return tracks;
}

/** 이 길로 가면 얼마나 위험한가 */
function danger(s: MatchState, p: PlayerState, gx: number, gz: number, P: BotParams, tracks: Track[]): number {
  const dist = Math.hypot(gx - p.x, gz - p.z);
  const travel = dist / speedOf(p.up.speed) + 0.06;
  const steps = Math.min(N, Math.round(P.horizon * 10));
  let d = 0;
  for (const tr of tracks) {
    const b = tr.b;
    if (harmless(b, p.seat)) continue;
    const blind = P.bounceAware ? steps : Math.min(steps, tr.bounceAt);
    for (let i = tr.from; i < blind; i++) {
      const tau = (i + 1) / 10;
      const u = Math.min(1, tau / travel);
      const dx = tr.p[i * 2] - (p.x + (gx - p.x) * u);
      const dz = tr.p[i * 2 + 1] - (p.z + (gz - p.z) * u);
      const gap = Math.sqrt(dx * dx + dz * dz) - b.r - BODY_R - P.margin;
      if (gap < 0) d += 8 * (1.5 - tau / P.horizon);
      else if (gap < 0.6) d += (0.6 - gap) * 1.6;
    }
    // 폭탄: 터질 자리에서 나간다
    if (b.kind === "bomb") {
      const left = (b.born + BOMB_MS - s.t) / 1000;
      if (left < 1.4) {
        const i = Math.max(0, Math.min(N - 1, Math.round(left * 10)));
        const gap = Math.hypot(tr.p[i * 2] - gx, tr.p[i * 2 + 1] - gz) - BOMB_R - BODY_R;
        if (gap < 0.2) d += 14;
      }
    }
  }
  return d;
}

/** 제자리에서 곧 맞을 공과 남은 시간 (0.35초 안) */
function threatOf(s: MatchState, p: PlayerState, tracks: Track[]): { b: Ball; tau: number } | null {
  let best: { b: Ball; tau: number } | null = null;
  for (const tr of tracks) {
    if (harmless(tr.b, p.seat)) continue;
    for (let i = tr.from; i < 4; i++) {
      const x = p.x + p.vx * (i + 1) * 0.1 * 0.6;
      const z = p.z + p.vz * (i + 1) * 0.1 * 0.6;
      if (Math.hypot(tr.p[i * 2] - x, tr.p[i * 2 + 1] - z) < tr.b.r + BODY_R * 0.9) {
        if (!best || i / 10 < best.tau) best = { b: tr.b, tau: i / 10 };
        break;
      }
    }
  }
  return best;
}

/** 지금 이 도구로 이 위협을 막을 수 있나 */
function toolSaves(p: PlayerState, tool: ToolKind, b: Ball): boolean {
  const pw = TOOL_INFO[tool].power[Math.max(1, p.owned[tool]) - 1];
  const d = Math.hypot(b.x - p.x, b.z - p.z) - b.r;
  if (tool === "bat") return d < pw && Math.abs(angDiff(p.face, Math.atan2(b.z - p.z, b.x - p.x))) < 1.7;
  if (tool === "wave" || tool === "frost") return d < pw;
  return true;
}

export function botThink(rt: HostRuntime, seat: number) {
  const s = rt.state;
  const p = s.players[seat];
  const P = botParams(p.lv);
  if (s.phase === "shop") return botShop(rt, p);
  if (!p.alive) return botCannon(rt, p, P);
  const mem = rt.bots[seat];
  const R = rt.botRng;
  if (s.t >= mem.nextThinkAt) {
    mem.nextThinkAt = s.t + P.think * (0.8 + rnd(R) * 0.4);
    const tracks = tracksOf(s);
    let bx = p.x;
    let bz = p.z;
    let best = Infinity;
    const consider = (x: number, z: number, bonus: number) => {
      const c = { x, z, vx: 0, vz: 0 };
      keepInside(c, BODY_R + 0.15, s.arena);
      const edge = Math.max(Math.abs(c.x), Math.abs(c.z)) / s.arena.half;
      // 벽에 붙으면 피할 곳이 없으니 가운데를 조금 좋아한다
      // 남과 한 점에 뭉치면 되받아친 공 하나에 함께 맞는다
      let crowd = 0;
      for (const q of s.players) if (q !== p && q.alive) crowd += Math.max(0, 1 - Math.hypot(q.x - c.x, q.z - c.z) / 3);
      const sc = danger(s, p, c.x, c.z, P, tracks) + edge * edge * 0.9 + crowd * 0.9 + (rnd(R) - 0.5) * P.noise * 2.2 - bonus;
      if (sc < best) {
        best = sc;
        bx = c.x;
        bz = c.z;
      }
    };
    consider(p.x, p.z, 0.15);
    const off = rnd(R) * Math.PI;
    for (let i = 0; i < 10; i++) {
      const a = off + (i / 10) * Math.PI * 2;
      consider(p.x + Math.cos(a) * 1.1, p.z + Math.sin(a) * 1.1, 0);
      consider(p.x + Math.cos(a) * 2.6, p.z + Math.sin(a) * 2.6, 0);
    }
    for (const c of s.coins) if (Math.hypot(c.x - p.x, c.z - p.z) < P.greed) consider(c.x, c.z, 1.1);
    mem.gx = bx;
    mem.gz = bz;

    const threat = threatOf(s, p, tracks);
    if (threat && rnd(R) < P.reflex) {
      const toolUp = s.t >= p.toolCdAt && toolSaves(p, p.tool, threat.b);
      const rollUp = s.t >= p.rollCdAt && p.air === "none";
      const hop = threat.b.r < 0.6 && p.air === "none" && s.t >= p.jumpCdAt && threat.tau < 0.25;
      const pick = rnd(R);
      if (toolUp && pick < 0.6) {
        if (p.tool === "bat") aimAt(rt, p, threat.b.x, threat.b.z);
        press(rt, seat, "tool");
      } else if (hop && pick < 0.8) press(rt, seat, "jump");
      else if (rollUp) {
        // 공이 오는 길의 옆으로 구른다 (목표가 뚜렷하면 목표 쪽)
        let dx = bx - p.x;
        let dz = bz - p.z;
        if (Math.hypot(dx, dz) < 0.5) {
          const side = Math.sign(threat.b.vx * (p.z - threat.b.z) - threat.b.vz * (p.x - threat.b.x)) || 1;
          dx = -threat.b.vz * side;
          dz = threat.b.vx * side;
        }
        setMove(rt, seat, dx * 9, dz * 9);
        press(rt, seat, "roll");
        return;
      } else if (hop) press(rt, seat, "jump");
      else if (toolUp) press(rt, seat, "tool");
    } else if (!threat && p.tool === "frost" && s.t >= p.toolCdAt && rnd(R) < P.attack * 0.3) {
      // 얼음 종: 공이 여럿 모였을 때 얼려 내 공으로
      if (s.balls.filter((q) => ownerOf(q) !== seat && toolSaves(p, "frost", q)).length >= 2) press(rt, seat, "tool");
    } else if (!threat && P.attack > 0 && s.t >= p.toolCdAt && rnd(R) < P.attack * 0.35) {
      // 공격: 손 닿는 공을 상대에게
      if (p.tool === "bat" || p.tool === "wave") {
        const b = s.balls.find((q) => q.r < 0.6 && ownerOf(q) !== seat && toolSaves(p, p.tool, q) && Math.hypot(q.x - p.x, q.z - p.z) < 1.8);
        if (b && batTarget(s, p, Math.cos(p.face), Math.sin(p.face))) press(rt, seat, "tool");
      }
    }
  }
  const dx = mem.gx - p.x;
  const dz = mem.gz - p.z;
  const l = Math.hypot(dx, dz);
  const k = l < 0.12 ? 0 : Math.min(1, l / 0.45) / (l || 1);
  setMove(rt, seat, dx * k, dz * k);
}

function aimAt(rt: HostRuntime, p: PlayerState, x: number, z: number) {
  setMove(rt, p.seat, (x - p.x) * 9, (z - p.z) * 9);
}

/** 상점: 한 번에 하나씩 산다 — 빠른 발·구르기·상자를 섞어서 */
function botShop(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  const mem = rt.bots[p.seat];
  if (p.ready || s.t < mem.shopAt) return;
  mem.shopAt = s.t + 700 + rnd(rt.botRng) * 700;
  const wants = (["speed", "roll", "crate", "crate"] as const).filter((k) => (k === "crate" ? p.coins >= CRATE_COST && cratePool(p).length > 0 : (upCost(p, k) ?? Infinity) <= p.coins));
  if (wants.length) {
    shopBuy(s, p.seat, wants[Math.floor(rnd(rt.botRng) * wants.length)]);
    return;
  }
  // 가장 많이 키운 도구를 든다 (같으면 지금 든 것)
  const best = (Object.keys(p.owned) as ToolKind[]).reduce((a, k) => (p.owned[k] > p.owned[a] ? k : a), p.tool);
  if (best !== p.tool) shopBuy(s, p.seat, `use:${best}`);
  shopBuy(s, p.seat, "ready");
}

/** 🎪 관중 대포: 살아 있는 사람 하나와 한가운데를 잇는 벽 자리로 가서 쏜다 */
function botCannon(rt: HostRuntime, p: PlayerState, P: BotParams) {
  const s = rt.state;
  if (!s.options.cannon || p.falling) return setMove(rt, p.seat, 0, 0);
  const mem = rt.bots[p.seat];
  if (s.t >= mem.nextThinkAt) {
    mem.nextThinkAt = s.t + 1100 + rnd(rt.botRng) * 900;
    const alive = s.players.filter((q) => q.alive);
    if (!alive.length) return;
    const q = alive[Math.floor(rnd(rt.botRng) * alive.length)];
    mem.gx = Math.atan2(q.z, q.x) + (rnd(rt.botRng) - 0.5) * 2 * P.aimErr;
  }
  const d = angDiff(p.aim, mem.gx);
  setMove(rt, p.seat, Math.abs(d) < 0.05 ? 0 : Math.sign(d) * Math.min(1, Math.abs(d) * 3), 0);
  if (Math.abs(d) < 0.08 && s.t >= p.shotCdAt) press(rt, p.seat, "tool");
}

/** 대포 자리 (화면·테스트용) */
export function cannonSpot(p: PlayerState, s: MatchState) {
  return wallPoint(p.aim, s.arena, -0.6);
}
