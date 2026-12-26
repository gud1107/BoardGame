import { BELL_LEAD_MS, BELL_MS, GAG_INFO, GAUGE_MIN, JAR_RANGE, KEY_RANGE, PRANK_COOL_MS, SCATTER_MS, SPEED_KEEPER, SPEED_RUN, SPEED_WALK, timeLimitMs, type Gag } from "./data";
import { EXITS, EXIT_NODE, JARS, JAR_NODE, LINKS, NODES, clearSight, nearestNode, nextNode } from "./map";
import { dollAt, isFrozen, planFor, spanAt, type Act } from "./plan";
import { applyAct, isGagging, isLive, movePlayer, playerAct, ptOf, type BodyMode, type HostRuntime, type MatchState, type PlayerState } from "./sim";

/**
 * AI. 시계공은 **눈에 보이는 몸짓만** 보고 의심을 쌓는다 — 태엽 인형과 사람을 똑같은 함수로 채점하고,
 * 누가 사람인지는 읽지 않는다. 살아 있는 인형은 길 그물을 태엽 인형처럼 걷다가 곡에 묻혀 장난친다.
 */

interface LiveMind {
  k: "live";
  node: number;
  goal: number;
  /** 곡이 바뀐 걸 알아챈 구간 */
  span: number;
  reactAt: number;
  restUntil: number;
  bellSeen: number;
  stopAt: number;
  off: { x: number; z: number };
}
interface KeeperMind {
  k: "keeper";
  sus: Map<string, number>;
  lookAt: number;
  target: string | null;
  node: number;
  noise: number;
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

function still(s: MatchState, p: PlayerState, mode: 0 | 3) {
  movePlayer(s, p, p.x, p.z, p.yaw, mode);
}

function liveThink(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  const L = lvl(p);
  const m = (rt.minds[p.seat] ??= { k: "live", node: nearestNode(p), goal: -1, span: -1, reactAt: 0, restUntil: 0, bellSeen: 0, stopAt: 0, off: { x: 0, z: 0 } } satisfies LiveMind) as LiveMind;
  if (m.k !== "live") {
    delete rt.minds[p.seat];
    return;
  }
  if (isGagging(s, p) && (p.burst || p.gag !== "chicken")) return;
  // 종: 고수일수록 바로 멈춘다
  if (s.bells.length > m.bellSeen) {
    m.bellSeen = s.bells.length;
    m.stopAt = s.t + BELL_LEAD_MS + Math.max(0, 900 * (1 - L) * rt.rand() + 120 - L * 120);
  }
  if (s.bells.length && s.t < s.bells[s.bells.length - 1] + BELL_LEAD_MS + BELL_MS && s.t >= m.stopAt) {
    // 굳은 채로 있던 동작을 유지한다
    return movePlayer(s, p, p.x, p.z, p.yaw, p.mode === 3 ? 3 : 0);
  }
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

  const plan = planFor(s.rs, s.options.crowd);
  const pt = ptOf(s);
  const { span } = spanAt(plan, pt);
  if (m.span !== span.from) {
    m.span = span.from;
    m.reactAt = s.t + 200 + rt.rand() * (1900 - 1300 * L);
  }
  const tune = s.t >= m.reactAt ? span.tune : span.tune === "march" ? "waltz" : "march";
  const jar = s.jars.map((j) => ({ j, d: Math.hypot(JARS[j].x - p.x, JARS[j].z - p.z) })).sort((a, b) => a.d - b.d)[0];
  // 장난: 단지 곁이고, 묻히는 곡이거나 시계공이 멀거나, 더는 못 참을 때
  if (p.gauge >= GAUGE_MIN && !isGagging(s, p)) {
    const covered = GAG_INFO[p.gag].cover === span.tune && s.t >= m.reactAt;
    const safe = kd > 7 - L * 0.5 || (kd > 4 && !clearSight(p, keeper));
    const atJar = !!jar && jar.d <= JAR_RANGE - 0.25;
    const eager = atJar ? (covered ? 1.8 : safe ? 0.75 : p.gauge > 84 ? 0.5 : 0.05 * (1 - L)) : p.gauge > 88 ? 1.2 : 0;
    if (rt.rand() < (eager * dt) / 1000) {
      applyAct(rt, p.seat, { k: "gag" });
      if (p.gag !== "chicken") return;
    }
  }
  if (tune !== "march") return still(s, p, 3);
  if (s.t < m.restUntil) return still(s, p, 0);
  if (rt.rand() < (0.035 * dt) / 1000) m.restUntil = s.t + 900 + rt.rand() * 1600;
  // 장난칠 만큼 찼으면 단지로, 아니면 어슬렁
  if (p.gauge > GAUGE_MIN - 16 && jar) {
    if (jar.d < JAR_RANGE - 0.7) return still(s, p, 0);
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

/** 몸짓 하나가 초당 얼마나 수상한가 (인형·사람 공통) */
export function oddness(act: Act, tune: Act, settled: boolean, frozen: boolean, moved: boolean): number {
  if (act === "wound") return -1;
  if (frozen) return moved ? 1.6 : 0;
  if (act === "burst") return 1.5;
  if (act === "run") return 1.7;
  if (act in GAG_INFO) return GAG_INFO[act as Gag].cover === tune ? 0.12 : 0.42;
  if (act === tune || !settled) return -0.05;
  if (act === "idle") return tune === "march" ? 0.02 : 0.3;
  return 0.5;
}

function keeperThink(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  const k = s.keeper;
  const L = lvl(p);
  const old = rt.minds[p.seat] as KeeperMind | undefined;
  const m: KeeperMind = old?.k === "keeper" ? old : { k: "keeper", sus: new Map(), lookAt: 0, target: null, node: nearestNode(p), noise: 0 };
  rt.minds[p.seat] = m;
  if (s.t < SCATTER_MS || s.t < k.dizzyUntil) return;
  const plan = planFor(s.rs, s.options.crowd);
  const pt = ptOf(s);
  const { span } = spanAt(plan, pt);
  const settled = pt - span.from > 1300;
  const frozen = isFrozen(s.t, s.bells) && s.t - s.bells[s.bells.length - 1] > BELL_LEAD_MS + 350;
  const posOf = (id: string) => (id[0] === "n" ? dollAt(plan, Number(id.slice(1)), pt, s.extras) : s.players[Number(id.slice(1))]);

  // 0.25초마다 둘러본다
  if (s.t >= m.lookAt) {
    m.lookAt = s.t + 250;
    const sight = 9 + L * 6;
    const popped = s.opened.find((o) => s.t - o.at < 250);
    const see = (id: string, x: number, z: number, act: Act, moved: boolean) => {
      const d = Math.hypot(x - p.x, z - p.z);
      let v = m.sus.get(id) ?? 0;
      v *= 0.985;
      if (d < sight && clearSight(p, { x, z })) {
        let turn = Math.abs(yawTo(x - p.x, z - p.z) - p.yaw) % (Math.PI * 2);
        if (turn > Math.PI) turn = Math.PI * 2 - turn;
        // 등 뒤는 거의 못 본다. 약한 봇은 놓치고 헛것도 본다
        const notice = (turn < 1.15 ? 1 : 0.12) * (1 - (d / sight) * 0.5) * (0.45 + 0.55 * L);
        v += oddness(act, span.tune, settled, frozen, moved) * notice * 0.7 + (rt.rand() - 0.5) * 0.1 * (1 - L);
        // 문이 열린 뒤 출구 쪽으로 가는 인형
        if (s.doors && act === "march" && EXITS.some((e) => Math.hypot(e.x - x, e.z - z) < 4.5)) v += 0.07 + L * 0.05;
      }
      // 방금 뚜껑이 열린 단지 곁에 있던 인형 (누구나 볼 수 있는 단서)
      if (popped && Math.hypot(JARS[popped.j].x - x, JARS[popped.j].z - z) < 3) v += 0.2 + L * 0.22;
      m.sus.set(id, Math.max(0, Math.min(3, v)));
    };
    plan.dolls.forEach((_, i) => {
      const at = dollAt(plan, i, pt, s.extras);
      see(`n${i}`, at.x, at.z, at.act, false);
    });
    for (const q of s.players) {
      if (!isLive(s, q)) continue;
      if (q.st !== "play") m.sus.delete(`p${q.seat}`);
      else see(`p${q.seat}`, q.x, q.z, playerAct(s, q, span.tune).act, q.mode === 1 || q.mode === 2 || isGagging(s, q));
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
  // 순찰: 문이 열렸으면 두 문 사이, 아니면 단지 근처를 돈다
  if (stepTo(s, p, NODES[m.node].x, NODES[m.node].z, SPEED_KEEPER * 0.72, dt, 1)) {
    const goals = s.doors ? EXIT_NODE : JAR_NODE;
    if (!m.noise || m.node === goals[m.noise - 1] || rt.rand() < 0.08) m.noise = 1 + Math.floor(rt.rand() * goals.length);
    m.node = nextNode(m.node, goals[Math.min(goals.length, m.noise) - 1]);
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
