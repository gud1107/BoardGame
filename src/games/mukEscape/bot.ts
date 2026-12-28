import { extentX, gapTo, type Poly } from "./geom";
import { between, type MoveInput } from "./body";
import { BOARD_HALF, FAKE_REVEAL_MS, MAX_SPEED, VEIL_CLEAR_MS, type Cut } from "./data";
import { muks, placeCut, roundScript, type HostRuntime, type PlayerState } from "./sim";

/**
 * AI (룰북 §9). 묵 봇은 사람과 같은 정보만 본다: 예고가 뜬 칼만, 반응 시간이 지난 뒤에, 눈짐작 오차를 달고.
 * 주방장 봇은 묵이 갈 곳을 짐작해 칼을 놓는다.
 */

const lerp = (lv: number, a: number, b: number) => a + ((b - a) * (Math.max(1, Math.min(10, lv)) - 1)) / 9;
const gauss = (r: () => number) => (r() + r() + r() - 1.5) / 0.75;

/** x에 서 있으면 이 칼에 얼마나 다치나 */
function harm(poly: Poly, x: number, c: Cut, slack: number): number {
  const g = gapTo(poly, x, c);
  if (g >= slack) return 0;
  if (g > 0) return 0.12 * (1 - g / slack);
  return 0.35 + Math.min(1, -g / 0.65);
}

export function botThink(rt: HostRuntime, p: PlayerState, t: number): MoveInput {
  const s = rt.state;
  let b = rt.brains.get(p.seat);
  if (!b) rt.brains.set(p.seat, (b = { next: 0, target: 0 }));
  if (t >= b.next) {
    b.next = t + lerp(p.level, 240, 70) * (0.8 + rt.rng() * 0.4);
    const react = lerp(p.level, 520, 190);
    const horizon = t + lerp(p.level, 520, 1100);
    const sc = roundScript(s);
    const list: Cut[] = [];
    const blind = lerp(p.level, 0.2, 0.012);
    const see = (c: Cut) => {
      // 여러 줄 중 하나를 못 보고 지나칠 때가 있다 (같은 칼은 끝까지 못 본다)
      if (((c.id * 7919 + p.seat * 104729 + (s.seed % 9973)) % 1000) / 1000 < blind) return;
      if (t < c.t - c.warn + react) return;
      if (c.veil && t < c.t - VEIL_CLEAR_MS + react * 0.4 && rt.rng() < 0.6) return;
      // 가짜는 들통난 뒤에야 안다 (높은 레벨은 덜 속는다)
      if (c.fake && (t > c.t - FAKE_REVEAL_MS || rt.rng() < lerp(p.level, 0, 0.5))) return;
      list.push(c);
    };
    if (sc) between(sc.cuts, t, horizon).forEach(see);
    for (const c of s.hand) if (c.t > t && c.t <= horizon) see(c);
    list.sort((m, n) => m.t - n.t);
    const [lo, hi] = extentX(p.poly);
    const slack = lerp(p.level, 0.05, 0.16);
    const nut = sc && p.pct < 95 && p.level >= 3 ? between(sc.acorns, t, t + 1500)[0] : undefined;
    let best = Infinity;
    let pick = p.x;
    for (let k = 0; k <= 32; k++) {
      const x = k === 32 ? p.x : -BOARD_HALF - lo + (k / 31) * (BOARD_HALF * 2 - (hi - lo));
      let cost = Math.abs(x - p.x) * 0.02 + Math.abs(x) * 0.012;
      for (const c of list) {
        const go = (MAX_SPEED * Math.max(0, c.t - t - 40)) / 1000;
        const at = p.x + Math.max(-go, Math.min(go, x - p.x));
        cost += harm(p.poly, at, c, slack) * (1 - Math.min(0.6, (c.t - t) / 2000));
      }
      if (nut) cost += Math.max(0, Math.abs(x - nut.x) - (hi - lo) / 2) * 0.05;
      cost += rt.rng() * lerp(p.level, 0.16, 0.004);
      if (cost < best) {
        best = cost;
        pick = x;
      }
    }
    b.target = pick + gauss(rt.rng) * lerp(p.level, 0.34, 0.05);
  }
  return { dir: 0, target: b.target };
}

/** 주방장 봇 · 묵사발이 된 봇의 복수 */
export function botChef(rt: HostRuntime, p: PlayerState, t: number) {
  const s = rt.state;
  let b = rt.brains.get(p.seat + 100);
  if (!b) rt.brains.set(p.seat + 100, (b = { next: 500 }));
  if (t < b.next) return;
  b.next = t + lerp(p.level, 1500, 360) * (0.6 + rt.rng() * 0.8);
  const alive = muks(s).filter((q) => q.alive);
  if (!alive.length) return;
  const chef = p.seat === s.chef;
  if (chef && s.charge < 1) return;
  const q = alive[Math.floor(rt.rng() * alive.length)];
  const lead = Math.max(-1.6, Math.min(1.6, q.v * lerp(p.level, 0, 0.35)));
  const guess = Math.max(-BOARD_HALF + 0.3, Math.min(BOARD_HALF - 0.3, q.x + lead + (rt.rng() < 0.45 ? (rt.rng() < 0.5 ? -1 : 1) * 1.1 : 0) + gauss(rt.rng) * lerp(p.level, 0.7, 0.18)));
  const a = rt.rng() < 0.45 ? 0 : (rt.rng() - 0.5) * 1.7;
  if (chef && p.level >= 3 && t >= s.gridAt && rt.rng() < 0.4) placeCut(rt, p.seat, { kind: "grid", x: guess, z: 0, a: 0 });
  else if (chef && p.level >= 5 && rt.rng() < 0.18) placeCut(rt, p.seat, { kind: "fake", x: guess, z: 0, a });
  else placeCut(rt, p.seat, { kind: "slice", x: guess, z: 0, a });
}
