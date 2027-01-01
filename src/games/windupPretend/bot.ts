import { GAGS, GAG_INFO, GAUGE_MIN, JAR_RANGE, KEY_RANGE, PRANK_COOL_MS, SCATTER_MS, SPEED_KEEPER, SPEED_RUN, SPEED_WALK, TWITCH_AT, timeLimitMs } from "./data";
import { EXITS, EXIT_NODE, JARS, JAR_NODE, LINKS, NODES, clearSight, nearestNode, nextNode } from "./map";
import { dollAt, planFor, type Act } from "./plan";
import { POSE_FIRST, applyAct, isGagging, isLive, isTwitching, movePlayer, playerAct, type BodyMode, type HostRuntime, type MatchState, type PlayerState } from "./sim";

/**
 * AI. 시계공은 **눈에 보이는 몸짓과 들리는 소리만** 보고 의심을 쌓는다 — 태엽 인형과 사람을 똑같은 함수로
 * 채점하고, 누가 사람인지는 읽지 않는다. 살아 있는 인형은 길 그물을 태엽 인형처럼 걷다가 시계공의 눈을 피해 장난친다.
 */

interface LiveMind {
  k: "live";
  node: number;
  goal: number;
  /** 멈춰서 인형 동작을 하는 중 */
  restUntil: number;
  restMode: BodyMode;
  off: { x: number; z: number };
}
interface KeeperMind {
  k: "keeper";
  sus: Map<string, number>;
  lookAt: number;
  target: string | null;
  node: number;
  beat: number;
  /** 소리가 난 곳 (없으면 -1) */
  heard: number;
  heardId: number;
}

const lvl = (p: PlayerState) => (Math.max(1, Math.min(10, p.level)) - 1) / 9;
const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);

function stepTo(s: MatchState, p: PlayerState, x: number, z: number, speed: number, dt: number, mode: BodyMode): boolean {
  const dx = x - p.x;
  const dz = z - p.z;
  const d = Math.hypot(dx, dz);
  const m = (speed * dt) / 1000;
  if (d <= Math.max(0.12, m)) return true;
  let turn = yawTo(dx, dz) - p.yaw;
  while (turn > Math.PI) turn -= Math.PI * 2;
  while (turn < -Math.PI) turn += Math.PI * 2;
  movePlayer(s, p, p.x + (dx / d) * m, p.z + (dz / d) * m, p.yaw + turn * Math.min(1, dt / 140), mode);
  return false;
}

function still(s: MatchState, p: PlayerState, mode: BodyMode) {
  movePlayer(s, p, p.x, p.z, p.yaw, mode);
}

function liveThink(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  const L = lvl(p);
  const m = (rt.minds[p.seat] ??= { k: "live", node: nearestNode(p), goal: -1, restUntil: 0, restMode: 0, off: { x: 0, z: 0 } } satisfies LiveMind) as LiveMind;
  if (m.k !== "live") {
    delete rt.minds[p.seat];
    return;
  }
  if (isGagging(s, p) && (p.burst || p.gag !== "chicken")) return;
  const keeper = s.players[s.keeper.seat];
  const kd = Math.hypot(keeper.x - p.x, keeper.z - p.z);
  const timeLeft = timeLimitMs(s.options) - s.t;

  if (s.doors) {
    // 문이 열렸다: 시계공이 덜 지키는 쪽으로. 시간이 없거나 멀면 달린다
    const cost = EXITS.map((e) => Math.hypot(e.x - p.x, e.z - p.z) + Math.max(0, 9 - Math.hypot(e.x - keeper.x, e.z - keeper.z)) * (1 + L * 2));
    const e = cost[0] <= cost[1] ? 0 : 1;
    const d = Math.hypot(EXITS[e].x - p.x, EXITS[e].z - p.z);
    const run = timeLeft < 14_000 || (d < 5 && kd > 5 - L * 2) || (kd < 3 && L > 0.4);
    return walkGraph(rt, p, m, EXIT_NODE[e], EXITS[e], run, dt);
  }

  const jar = s.jars.map((j) => ({ j, d: Math.hypot(JARS[j].x - p.x, JARS[j].z - p.z) })).sort((a, b) => a.d - b.d)[0];
  const atJar = !!jar && jar.d <= JAR_RANGE - 0.25;
  // 장난: 시계공이 멀거나 안 보일 때 단지 곁에서. 움찔거리기 시작하면 아무 데서나, 더는 못 참으면 그냥
  if (p.gauge >= GAUGE_MIN && !isGagging(s, p)) {
    const safe = kd > GAG_INFO[p.gag].loud * (0.5 + 0.4 * L) || (kd > 5 && !clearSight(p, keeper));
    const eager = atJar ? (safe ? 1.5 : p.gauge > 84 ? 0.5 : 0.06 * (1 - L)) : p.gauge > 90 ? 1.2 : p.gauge > TWITCH_AT + 10 && safe ? 0.25 : 0;
    if (rt.rand() < (eager * dt) / 1000) {
      applyAct(rt, p.seat, { k: "gag" });
      if (p.gag !== "chicken") return;
    }
  }
  if (s.t < m.restUntil) return still(s, p, m.restMode);
  const waiting = p.gauge > GAUGE_MIN - 12 && !!jar && jar.d < JAR_RANGE - 0.9;
  // 태엽 인형과 비슷한 박자로 가끔 멈춰 인형 동작을 한다 (단지 곁에서 기다릴 땐 더 자주)
  if (rt.rand() < ((waiting ? 1.2 : 0.1) * dt) / 1000) {
    const idle = rt.rand() < 0.3;
    m.restMode = idle ? 0 : ((POSE_FIRST + Math.floor(rt.rand() * 4)) as BodyMode);
    m.restUntil = s.t + (idle ? 900 + rt.rand() * 1900 : 2600 + rt.rand() * 3000);
  }
  // 장난칠 만큼 찼으면 단지로, 아니면 어슬렁
  if (p.gauge > GAUGE_MIN - 12 && jar) {
    if (waiting) return still(s, p, 0);
    return walkGraph(rt, p, m, JAR_NODE[jar.j], null, false, dt);
  }
  if (m.goal < 0 || m.node === m.goal) {
    const opts = LINKS[m.node];
    m.goal = opts[Math.floor(rt.rand() * opts.length)] ?? m.node;
  }
  walkGraph(rt, p, m, m.goal, null, false, dt);
}

function walkGraph(rt: HostRuntime, p: PlayerState, m: LiveMind, goal: number, last: { x: number; z: number } | null, run: boolean, dt: number) {
  const s = rt.state;
  m.goal = goal;
  const speed = run ? SPEED_RUN * 0.95 : SPEED_WALK;
  if (m.node === goal) {
    const n = last ?? NODES[goal];
    stepTo(s, p, n.x, n.z, speed, dt, run ? 2 : 1);
    return;
  }
  const n = NODES[m.node];
  if (stepTo(s, p, n.x + m.off.x, n.z + m.off.z, speed, dt, run ? 2 : 1)) {
    m.node = nextNode(m.node, goal);
    m.off = { x: (rt.rand() - 0.5) * 0.3, z: (rt.rand() - 0.5) * 0.3 };
  }
}

/** 몸짓 하나가 얼마나 수상한가 (인형·사람 공통) */
export function oddness(act: Act, twitch: boolean): number {
  if (act === "wound") return -1;
  if (act === "burst") return 1.1;
  if (act === "run") return 0.9;
  if (act in GAG_INFO) return 0.4;
  return twitch ? 0.2 : -0.05;
}

function keeperThink(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  const k = s.keeper;
  const L = lvl(p);
  const old = rt.minds[p.seat] as KeeperMind | undefined;
  const m: KeeperMind = old?.k === "keeper" ? old : { k: "keeper", sus: new Map(), lookAt: 0, target: null, node: nearestNode(p), beat: 0, heard: -1, heardId: 0 };
  rt.minds[p.seat] = m;
  if (s.t < SCATTER_MS || s.t < k.dizzyUntil) return;
  const plan = planFor(s.rs, s.options.crowd);
  const posOf = (id: string) => (id[0] === "n" ? dollAt(plan, Number(id.slice(1)), s.t, s.extras) : s.players[Number(id.slice(1))]);

  // 0.25초마다 둘러본다
  if (s.t >= m.lookAt) {
    m.lookAt = s.t + 250;
    const sight = 9 + L * 5;
    const popped = s.opened.find((o) => s.t - o.at < 250);
    const see = (id: string, x: number, z: number, act: Act, twitch: boolean) => {
      const d = Math.hypot(x - p.x, z - p.z);
      let v = m.sus.get(id) ?? 0;
      const seen = d < sight && clearSight(p, { x, z });
      // 눈에서 놓치면 군중 속에서 금방 헷갈린다
      v *= seen ? 0.985 : 0.92;
      if (seen) {
        let turn = Math.abs(yawTo(x - p.x, z - p.z) - p.yaw) % (Math.PI * 2);
        if (turn > Math.PI) turn = Math.PI * 2 - turn;
        // 등 뒤는 거의 못 본다. 약한 봇은 놓치고 헛것도 본다
        const notice = (turn < 1.15 ? 1 : 0.12) * (1 - (d / sight) * 0.5) * (0.45 + 0.55 * L);
        v += oddness(act, twitch) * notice * 0.7 + (rt.rand() - 0.5) * 0.1 * (1 - L);
        // 문이 열린 뒤 출구 쪽으로 가는 인형
        if (s.doors && act === "march" && EXITS.some((e) => Math.hypot(e.x - x, e.z - z) < 4.5)) v += 0.07 + L * 0.05;
      }
      // 방금 뚜껑이 열린 단지 곁에 있던 인형 (누구나 볼 수 있는 단서)
      if (popped && Math.hypot(JARS[popped.j].x - x, JARS[popped.j].z - z) < 3) v += 0.2 + L * 0.22;
      m.sus.set(id, Math.max(0, Math.min(3, v)));
    };
    plan.dolls.forEach((_, i) => {
      const at = dollAt(plan, i, s.t, s.extras);
      see(`n${i}`, at.x, at.z, at.act, at.twitch);
    });
    for (const q of s.players) {
      if (!isLive(s, q)) continue;
      if (q.st !== "play") m.sus.delete(`p${q.seat}`);
      else see(`p${q.seat}`, q.x, q.z, playerAct(s, q), isTwitching(q, s.t));
    }
    // 장난 소리가 들리면 그쪽으로 가 본다 (바람잡이 소리에도 속는다)
    for (const e of s.events) {
      if (e.id <= m.heardId || (e.k !== "gag" && e.k !== "prank" && e.k !== "burst") || e.x === undefined || e.z === undefined) continue;
      m.heardId = e.id;
      const reach = e.k === "burst" ? 20 : GAG_INFO[GAGS[e.n ?? 0]].loud;
      if (Math.hypot(e.x - p.x, e.z - p.z) < reach && rt.rand() < 0.3 + L * 0.35) m.heard = nearestNode({ x: e.x, z: e.z });
    }
    let best: string | null = null;
    let bv = 0.4 + L * 0.06;
    for (const [id, v] of m.sus) {
      const at = posOf(id);
      const score = v - Math.hypot(at.x - p.x, at.z - p.z) * 0.02 + (id === m.target ? 0.1 : 0);
      if (score > bv) {
        bv = score;
        best = id;
      }
    }
    m.target = best;
  }

  if (s.t >= k.bellReady && rt.rand() < ((0.05 + L * 0.12) * dt) / 1000) applyAct(rt, p.seat, { k: "bell" });

  if (m.target && k.keys > 0) {
    const at = posOf(m.target);
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    if (d < KEY_RANGE - 0.3) {
      movePlayer(s, p, p.x, p.z, yawTo(at.x - p.x, at.z - p.z), 0);
      if (s.t >= k.coolUntil) {
        applyAct(rt, p.seat, { k: "wind", t: m.target });
        m.sus.set(m.target, 0);
        m.target = null;
      }
      return;
    }
    if (clearSight(p, at) && d < 5) {
      stepTo(s, p, at.x, at.z, SPEED_KEEPER, dt, 1);
      m.node = nearestNode(p);
      return;
    }
    const goal = nearestNode(at);
    if (stepTo(s, p, NODES[m.node].x, NODES[m.node].z, SPEED_KEEPER, dt, 1)) m.node = m.node === goal ? goal : nextNode(m.node, goal);
    if (m.node === goal && Math.hypot(NODES[goal].x - p.x, NODES[goal].z - p.z) < 0.3) stepTo(s, p, at.x, at.z, SPEED_KEEPER, dt, 1);
    return;
  }
  // 순찰: 소리가 난 곳 먼저, 문이 열렸으면 두 문 사이, 아니면 단지 근처를 돈다
  if (stepTo(s, p, NODES[m.node].x, NODES[m.node].z, SPEED_KEEPER * (m.heard >= 0 ? 1 : 0.72), dt, 1)) {
    if (m.node === m.heard) m.heard = -1;
    const goals = s.doors ? EXIT_NODE : JAR_NODE;
    if (!m.beat || m.node === goals[m.beat - 1] || rt.rand() < 0.08) m.beat = 1 + Math.floor(rt.rand() * goals.length);
    m.node = nextNode(m.node, m.heard >= 0 ? m.heard : goals[Math.min(goals.length, m.beat) - 1]);
  }
}

export function botThink(rt: HostRuntime, seat: number, dt: number) {
  const s = rt.state;
  const p = s.players[seat];
  if (s.phase !== "play") return;
  if (p.st !== "play") {
    // 무대 뒤 봇도 가끔 바람을 잡는다
    if (s.t >= p.prankAt + PRANK_COOL_MS && rt.rand() < (0.12 * dt) / 1000) applyAct(rt, seat, { k: "prank" });
    return;
  }
  if (seat === s.keeper.seat) keeperThink(rt, p, dt);
  else liveThink(rt, p, dt);
}
