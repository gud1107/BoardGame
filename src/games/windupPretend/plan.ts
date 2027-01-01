import { GIGGLE_MS, SPEED_WALK, rng, type Gag, type Routine } from "./data";
import { LINKS, NODES } from "./map";

/**
 * 태엽 인형들의 하루 — 라운드 시드 하나로 미리 다 짜 놓은 계획.
 *
 * 인형 수십 개의 위치를 네트워크로 보내지 않는다. 모든 기기가 같은 시드로 같은 계획을 만들고,
 * `dollAt(계획, 번호, 라운드 시각)`은 순수 함수라 방장·손님·봇이 똑같은 자리를 본다.
 *
 * 인형마다 걷고 멈추는 박자가 다르다. 다 같이 맞추는 순간이 없으니 "혼자 다른 사람"으로는 못 찾고,
 * 살아 있는 인형만 하는 눈에 띄는 짓(장난·움찔·달리기)을 봐야 한다.
 */

/** 걷다가 멈춰서 하는 동작 하나 */
export interface Stop {
  at: number;
  ms: number;
  act: Routine | "idle";
  /** 여기까지 걸은 시간 */
  walked: number;
}

export interface DollPlan {
  /** 걷는 길: 꺾이는 점과 거기까지의 거리 */
  px: number[];
  pz: number[];
  pd: number[];
  speed: number;
  /** 옷 색 (0~3) */
  look: number;
  spin: 1 | -1;
  stops: Stop[];
}

export interface Plan {
  seed: number;
  dolls: DollPlan[];
}

const TOTAL_MS = 5 * 60_000;
/** 왈츠 도는 빠르기(rad/s)와 인사 박자 — 동작이 딱 한 바퀴·두 번으로 끝나 자세가 튀지 않는다 */
export const WALTZ_SPIN = 1.5;
export const BOW_RATE = 2.6;
const TURN_MS = Math.round((Math.PI * 2000) / WALTZ_SPIN);
const BOW_MS = Math.round((Math.PI * 2000) / BOW_RATE);

export function buildPlan(seed: number, count: number): Plan {
  const dolls = Array.from({ length: count }, (_, i): DollPlan => {
    const q = rng(seed * 31 + i * 977 + 7);
    const stops: Stop[] = [];
    let walked = 0;
    // 첫 멈춤을 아무 때나 두어 처음부터 박자가 어긋나 있다
    let gap = q() * 9000;
    for (let at = gap; at < TOTAL_MS; at += gap) {
      walked += gap;
      const k = q();
      const act = k < 0.3 ? "idle" : k < 0.48 ? "waltz" : k < 0.66 ? "bow" : k < 0.84 ? "sit" : "cheer";
      const ms = act === "idle" ? 900 + q() * 1900 : act === "waltz" ? TURN_MS : act === "bow" ? BOW_MS * (q() < 0.5 ? 1 : 2) : 2600 + q() * 3600;
      stops.push({ at, ms, act, walked });
      at += ms;
      gap = 4500 + q() * 8500;
    }
    let node = Math.floor(q() * NODES.length);
    while (!LINKS[node].length) node = (node + 1) % NODES.length;
    let prev = -1;
    const off = () => (q() - 0.5) * 0.36;
    const px = [NODES[node].x + off()];
    const pz = [NODES[node].z + off()];
    const pd = [0];
    const speed = SPEED_WALK * (0.94 + q() * 0.12);
    const need = ((walked + gap) / 1000) * speed + 5;
    while (pd[pd.length - 1] < need) {
      const opts = LINKS[node].filter((n) => n !== prev);
      const list = opts.length ? opts : LINKS[node];
      prev = node;
      node = list[Math.floor(q() * list.length)];
      const x = NODES[node].x + off();
      const z = NODES[node].z + off();
      const k = px.length - 1;
      const d = Math.hypot(x - px[k], z - pz[k]);
      if (d < 0.05) continue;
      px.push(x);
      pz.push(z);
      pd.push(pd[k] + d);
    }
    return { px, pz, pd, speed, look: Math.floor(q() * 4), spin: q() < 0.5 ? 1 : -1, stops };
  });
  return { seed, dolls };
}

let cached: { key: string; plan: Plan } | null = null;
/** 같은 라운드 동안은 한 번만 만든다 */
export function planFor(seed: number, count: number): Plan {
  const key = `${seed}:${count}`;
  if (cached?.key !== key) cached = { key, plan: buildPlan(seed, count) };
  return cached.plan;
}

/** 인형의 몸짓: 걷기 · 서 있기 · 인형 동작 · 달리기 · 장난 · 터짐 · 감김 */
export type Act = "march" | "idle" | "run" | Routine | Gag | "burst" | "wound";

export interface DollPose {
  x: number;
  z: number;
  yaw: number;
  act: Act;
  /** 이 몸짓을 시작한 지 (ms) */
  since: number;
  /** 킥킥대며 들썩이는 중 */
  twitch: boolean;
}

/** 판 도중에 생긴 일 (시계공이 감음 · 무대 뒤 바람잡이) */
export interface Extra {
  i: number;
  at: number;
  ms: number;
  g: Gag | "wound";
}

export function dollAt(plan: Plan, i: number, t: number, extras: readonly Extra[] = []): DollPose {
  const d = plan.dolls[i];
  // 도중에 생긴 일이 있는 동안은 이 인형의 하루가 멈춘다
  let own = Math.max(0, t);
  let act: Act | null = null;
  let since = 0;
  let twitch = false;
  let busyTo = -Infinity;
  for (const e of extras) {
    if (e.i !== i || e.at >= t) continue;
    const end = e.at + e.ms;
    own -= Math.max(0, Math.min(t, end) - Math.max(e.at, busyTo));
    busyTo = Math.max(busyTo, end);
    if (t < end) {
      act = e.g;
      since = t - e.at;
    } else if (e.g !== "wound" && t < end + GIGGLE_MS) twitch = true;
  }
  let lo = -1;
  let hi = d.stops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d.stops[mid].at <= own) lo = mid;
    else hi = mid - 1;
  }
  const stop = lo < 0 ? null : d.stops[lo];
  const walked = stop ? stop.walked + Math.max(0, own - stop.at - stop.ms) : own;
  if (act === null) {
    const inStop = stop !== null && own < stop.at + stop.ms;
    act = inStop ? stop.act : "march";
    since = inStop ? own - stop.at : stop ? own - stop.at - stop.ms : own;
  }
  const dist = (walked / 1000) * d.speed;
  lo = 0;
  hi = d.pd.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d.pd[mid] <= dist) lo = mid;
    else hi = mid - 1;
  }
  const seg = d.pd[lo + 1] - d.pd[lo];
  const k = Math.min(1, (dist - d.pd[lo]) / seg);
  const x = d.px[lo] + (d.px[lo + 1] - d.px[lo]) * k;
  const z = d.pz[lo] + (d.pz[lo + 1] - d.pz[lo]) * k;
  const dir = (n: number) => Math.atan2(-(d.px[n + 1] - d.px[n]), -(d.pz[n + 1] - d.pz[n]));
  let yaw = dir(lo);
  // 모퉁이에서 0.5m 동안 부드럽게 돈다
  const into = dist - d.pd[lo];
  if (lo > 0 && into < 0.5) {
    let df = yaw - dir(lo - 1);
    while (df > Math.PI) df -= Math.PI * 2;
    while (df < -Math.PI) df += Math.PI * 2;
    yaw -= df * (1 - into / 0.5);
  }
  return { x, z, yaw, act, since, twitch };
}
