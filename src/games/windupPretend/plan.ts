import { BELL_LEAD_MS, BELL_MS, GAGS, GAG_INFO, SPEED_WALK, rng, type Gag, type Tune } from "./data";
import { LINKS, NODES } from "./map";

/**
 * 태엽 인형들의 하루 — 라운드 시드 하나로 미리 다 짜 놓은 계획.
 *
 * 인형 수십 개의 위치를 네트워크로 보내지 않는다. 모든 기기가 같은 시드로 같은 계획을 만들고,
 * `dollAt(계획, 번호, 계획 시각)`은 순수 함수라 방장·손님·봇이 똑같은 자리를 본다.
 *
 * 계획 시각(plan time) = 라운드 시각에서 멈춤 종이 울린 시간을 뺀 것. 종이 울리면 계획 시각이
 * 멈추므로 모든 태엽 인형과 곡이 함께 그대로 굳는다.
 */

export interface TuneSpan {
  tune: Tune;
  from: number;
  to: number;
  /** 이 구간이 시작될 때까지 행진한 누적 시간 */
  walked: number;
}

/** 행진 중 멈춰 서기(g 없음) 또는 고장(g 있음) */
export interface Pause {
  at: number;
  ms: number;
  g?: Gag;
}

export interface DollPlan {
  /** 걷는 길: 꺾이는 점과 거기까지의 거리 */
  px: number[];
  pz: number[];
  pd: number[];
  speed: number;
  /** 곡이 바뀐 걸 알아채는 데 걸리는 시간 */
  lag: number;
  /** 옷 색 (0~3) */
  look: number;
  spin: 1 | -1;
  pauses: Pause[];
}

export interface Plan {
  seed: number;
  spans: TuneSpan[];
  dolls: DollPlan[];
}

const TOTAL_MS = 5 * 60_000;

export function buildPlan(seed: number, count: number): Plan {
  const r = rng(seed ^ 0x51f3);
  const spans: TuneSpan[] = [];
  let at = 0;
  let walked = 0;
  let last: Tune = "march";
  const rest: Tune[] = ["waltz", "bow", "sit", "cheer"];
  // 쉬는 곡 네 가지는 가방에서 뽑아 골고루 나온다
  let bag: Tune[] = [];
  let march = true;
  while (at < TOTAL_MS) {
    const ms = Math.round(march ? 9000 + r() * 5000 : 6500 + r() * 3000);
    if (!march) {
      if (!bag.length) bag = [...rest].sort(() => r() - 0.5);
      if (bag[bag.length - 1] === last && bag.length > 1) bag.unshift(bag.pop() as Tune);
      last = bag.pop() as Tune;
    }
    spans.push({ tune: march ? "march" : last, from: at, to: at + ms, walked });
    if (march) walked += ms;
    at += ms;
    march = !march;
  }
  const dolls = Array.from({ length: count }, (_, i): DollPlan => {
    const q = rng(seed * 31 + i * 977 + 7);
    let node = Math.floor(q() * NODES.length);
    while (!LINKS[node].length) node = (node + 1) % NODES.length;
    let prev = -1;
    const off = () => (q() - 0.5) * 0.36;
    const px = [NODES[node].x + off()];
    const pz = [NODES[node].z + off()];
    const pd = [0];
    const speed = SPEED_WALK * (0.94 + q() * 0.12);
    const need = (walked / 1000) * speed + 5;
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
    const pauses: Pause[] = [];
    let p = 4000 + q() * 24_000;
    while (p < TOTAL_MS) {
      pauses.push({ at: Math.round(p), ms: Math.round(900 + q() * 1900) });
      p += 16_000 + q() * 26_000;
    }
    // 고장: 인형 하나가 평균 4분에 한 번, 가게 전체로는 몇 초에 한 번 장난 같은 짓을 한다
    let m = 6000 + q() * 230_000;
    while (m < TOTAL_MS) {
      const g = GAGS[Math.floor(q() * GAGS.length)];
      pauses.push({ at: Math.round(m), ms: GAG_INFO[g].ms, g });
      m += 120_000 + q() * 200_000;
    }
    pauses.sort((a, b) => a.at - b.at);
    return { px, pz, pd, speed, lag: 120 + q() * 780, look: Math.floor(q() * 4), spin: q() < 0.5 ? 1 : -1, pauses };
  });
  return { seed, spans, dolls };
}

let cached: { key: string; plan: Plan } | null = null;
/** 같은 라운드 동안은 한 번만 만든다 */
export function planFor(seed: number, count: number): Plan {
  const key = `${seed}:${count}`;
  if (cached?.key !== key) cached = { key, plan: buildPlan(seed, count) };
  return cached.plan;
}

/** 라운드 시각 → 계획 시각 (종이 울린 동안 멈춘다) */
export function planTime(t: number, bells: readonly number[]): number {
  let out = t;
  for (const b of bells) out -= Math.max(0, Math.min(BELL_MS, t - b - BELL_LEAD_MS));
  return out;
}

/** 지금 종 때문에 멈춰 있나 */
export function isFrozen(t: number, bells: readonly number[]): boolean {
  return bells.some((b) => t >= b + BELL_LEAD_MS && t < b + BELL_LEAD_MS + BELL_MS);
}

export function spanAt(plan: Plan, pt: number): { span: TuneSpan; next: TuneSpan } {
  const s = plan.spans;
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].from <= pt) lo = mid;
    else hi = mid - 1;
  }
  return { span: s[lo], next: s[Math.min(s.length - 1, lo + 1)] };
}

/** 계획 시각까지 행진한 시간 */
function walkedAt(plan: Plan, pt: number): number {
  if (pt <= 0) return 0;
  const { span } = spanAt(plan, pt);
  return span.walked + (span.tune === "march" ? Math.min(pt, span.to) - span.from : 0);
}

/** 인형의 몸짓: 곡의 동작 · 걷기 · 서 있기 · 장난 · 감김 */
export type Act = Tune | "idle" | "run" | Gag | "burst" | "wound";

export interface DollPose {
  x: number;
  z: number;
  yaw: number;
  act: Act;
  /** 이 몸짓을 시작한 지 (ms) */
  since: number;
}

/** 판 도중에 생긴 일 (시계공이 감음 · 무대 뒤 장난) — 계획 시각 기준 */
export interface Extra {
  i: number;
  at: number;
  ms: number;
  g: Gag | "wound";
}

export function dollAt(plan: Plan, i: number, pt: number, extras: readonly Extra[] = []): DollPose {
  const d = plan.dolls[i];
  const lt = pt - d.lag;
  let walked = walkedAt(plan, lt);
  let act: Act | null = null;
  let since = 0;
  const pause = (at: number, ms: number, g?: Act) => {
    if (at >= pt) return;
    // 멈춘 동안은 걸은 시간에서 뺀다
    walked -= walkedAt(plan, Math.min(at + ms, pt) - d.lag) - walkedAt(plan, at - d.lag);
    if (pt < at + ms) {
      if (g) {
        act = g;
        since = pt - at;
      } else if (!act) {
        act = "idle";
        since = pt - at;
      }
    }
  };
  for (const p of d.pauses) {
    if (p.at >= pt) break;
    pause(p.at, p.ms, p.g);
  }
  for (const e of extras) if (e.i === i) pause(e.at, e.ms, e.g);
  const { span } = spanAt(plan, Math.max(0, lt));
  // 멈춰 서기는 행진 때만 보인다 (다른 곡에서는 그 곡의 동작을 한다)
  if (act === "idle" && span.tune !== "march") act = null;
  if (act === null) {
    act = span.tune;
    since = Math.max(0, lt - span.from);
  }
  const dist = Math.max(0, (walked / 1000) * d.speed);
  let lo = 0;
  let hi = d.pd.length - 2;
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
  return { x, z, yaw, act, since };
}
