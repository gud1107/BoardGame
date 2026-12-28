import { ACCEL, ACORN_GAIN, ACORN_REACH, BOARD_HALF, DEAD_PCT, MAX_SPEED, STEP_MS, type Acorn, type Cut } from "./data";
import { FULL_POLY, cutPoly, extentX, gapTo, grow, isClose, pctOf, type Poly } from "./geom";

/**
 * 묵 한 덩이의 움직임과 판정. **내 기기는 내 묵을, 방장은 봇의 묵을** 똑같이 이 코드로 굴린다 —
 * 인터넷이 느려도 내 화면에서 피한 칼은 피한 것이 된다.
 */

export interface Body {
  x: number;
  v: number;
  poly: Poly;
  pct: number;
  alive: boolean;
  deadAt: number;
  hits: number;
  close: number;
  acorns: number;
}

/** dir: 키보드(-1~1) · target: 손가락이 가리키는 자리 (있으면 이쪽이 먼저) */
export interface MoveInput {
  dir: number;
  target: number | null;
}

export type BodyEvent =
  | { k: "hit"; cut: Cut; lost: number; pct: number; piece: Poly; side: number; x: number }
  | { k: "close"; cut: Cut; x: number }
  | { k: "acorn"; id: number; pct: number; x: number }
  | { k: "ko"; cut: Cut; x: number };

export const newBody = (): Body => ({ x: 0, v: 0, poly: [...FULL_POLY], pct: 100, alive: true, deadAt: 0, hits: 0, close: 0, acorns: 0 });

export function moveBody(b: Body, inp: MoveInput, dt: number) {
  let want = Math.max(-1, Math.min(1, inp.dir)) * MAX_SPEED;
  if (inp.target !== null) want = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, (inp.target - b.x) * 16));
  const dv = want - b.v;
  const step = ACCEL * dt;
  b.v += Math.abs(dv) <= step ? dv : Math.sign(dv) * step;
  b.x += b.v * dt;
  const [lo, hi] = extentX(b.poly);
  const min = -BOARD_HALF - lo;
  const max = BOARD_HALF - hi;
  if (b.x < min || b.x > max) {
    b.x = Math.max(min, Math.min(max, b.x));
    b.v = 0;
  }
}

export function strike(b: Body, cut: Cut, out: BodyEvent[]) {
  if (!b.alive || cut.fake) return;
  const r = cutPoly(b.poly, b.x, cut);
  if (!r) {
    if (isClose(gapTo(b.poly, b.x, cut))) {
      b.close++;
      out.push({ k: "close", cut, x: b.x });
    }
    return;
  }
  const x = b.x;
  b.poly = r.poly;
  b.x += r.dx;
  b.pct = r.poly.length ? pctOf(r.poly) : 0;
  b.hits++;
  out.push({ k: "hit", cut, lost: r.lost, pct: b.pct, piece: r.piece, side: r.side, x });
  if (b.pct < DEAD_PCT) {
    b.alive = false;
    b.v = 0;
    b.deadAt = cut.t;
    out.push({ k: "ko", cut, x: b.x });
  }
}

export function touchAcorn(b: Body, a: Acorn, out: BodyEvent[]) {
  if (!b.alive) return;
  const [lo, hi] = extentX(b.poly);
  if (a.x < b.x + lo - ACORN_REACH || a.x > b.x + hi + ACORN_REACH) return;
  b.acorns++;
  b.poly = grow(b.poly, ACORN_GAIN);
  b.pct = pctOf(b.poly);
  out.push({ k: "acorn", id: a.id, pct: b.pct, x: a.x });
}

/** 시각순 목록에서 from < t ≤ to 인 것들 */
export function between<T extends { t: number }>(list: T[], from: number, to: number): T[] {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (list[m].t <= from) lo = m + 1;
    else hi = m;
  }
  const out: T[] = [];
  for (; lo < list.length && list[lo].t <= to; lo++) out.push(list[lo]);
  return out;
}

/** from → to 까지 굴리며 그 사이의 칼과 도토리를 판정한다 */
export function advance(b: Body, from: number, to: number, inp: MoveInput, cuts: Cut[], acorns: Acorn[], out: BodyEvent[]) {
  let t = from;
  while (t < to - 1e-6) {
    const n = Math.min(to, t + STEP_MS);
    if (b.alive) {
      moveBody(b, inp, (n - t) / 1000);
      for (const a of between(acorns, t, n)) touchAcorn(b, a, out);
      for (const c of between(cuts, t, n)) strike(b, c, out);
    }
    t = n;
  }
}
