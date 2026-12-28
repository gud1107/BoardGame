import { seededRng } from "@/lib/rng";
import { BOARD_HALF, ENDLESS_MS, HEAT_INFO, MAX_ANGLE, MUK_W, RUN_MS, SECTIONS, SECTION_MS, type Acorn, type Cut, type CutKind, type Heat } from "./data";
import { FULL_POLY, gapTo, type Poly } from "./geom";

/**
 * 할머니의 칼질 순서 (룰북 §4). 씨앗 하나로 정해지므로 모든 기기가 같은 칼질을 만든다 — 통신으로 보내지 않는다.
 *
 * 만드는 법: 다 자란(100%) 묵이 REF_SPEED로 움직여 한 번도 안 베이는 길 `path`를 먼저 이어 가며 칼을 놓는다.
 * 그래서 어떤 판이든 **100% 완주 길이 반드시 있다**(테스트로 고정). 가만히 서 있거나 구석에 숨는 건
 * `idle`(오래 안 베인 자리)을 골라 베어서 막는다.
 */

export interface Script {
  cuts: Cut[];
  acorns: Acorn[];
  /** 안 베이는 길: 이 시각에 이 x (테스트·디버그용) */
  path: { t: number; x: number }[];
  ms: number;
}

/** 길을 이을 때 가정하는 느긋한 속도 (실제 최고 속도의 절반쯤) */
const REF_SPEED = 2.8;
/** 안 베이는 길의 여유 */
const MARGIN = 0.1;
const EDGE = BOARD_HALF - MUK_W / 2;
/** 오래 안 베인 자리를 세는 칸 — 얇아진 묵이 숨을 수 있는 구석 끝까지 */
const BINS = 11;
const BIN_EDGE = BOARD_HALF - 0.18;
const THIN: Poly = [-0.16, -0.6, 0.16, -0.6, 0.16, 0.6, -0.16, 0.6];
/** 길이: 도마를 가로지르는 칼 */
const LONG = 4.6;

/** 토막 번호: 완주는 차례대로, 끝없는 도마는 한 바퀴 뒤부터 썰기를 뺀 다섯을 섞는다 */
export function sectionAt(seed: number, t: number): number {
  const i = Math.max(0, Math.floor(t / SECTION_MS));
  if (i < SECTIONS.length) return i;
  return 1 + (Math.floor(seededRng(seed * 31 + i)() * 5) % 5);
}

/** 끝없는 도마: 한 바퀴(60초) 뒤부터 10초마다 조금씩 빨라진다 */
export function rush(t: number): number {
  return Math.max(0.42, Math.pow(0.94, Math.max(0, Math.floor((t - RUN_MS) / SECTION_MS) + 1)));
}

export function buildScript(seed: number, heat: Heat, endless = false): Script {
  const rnd = seededRng(seed);
  const H = HEAT_INFO[heat];
  const ms = endless ? ENDLESS_MS : RUN_MS;
  const cuts: Cut[] = [];
  const acorns: Acorn[] = [];
  const path = [{ t: 0, x: 0 }];
  const idle = Array.from({ length: BINS }, () => 0);
  let id = 1;
  let ref = 0;
  let last = 0;
  let t = 1500;
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const binX = (i: number) => -BIN_EDGE + (i / (BINS - 1)) * BIN_EDGE * 2;

  const line = (x: number, a: number, kind: CutKind, more: Partial<Cut> = {}): Omit<Cut, "id" | "t" | "warn"> => ({ x, z: 0, a, half: LONG, kind, ...more });

  /** 지금 가장 오래 안 베인 자리 (가끔은 길 위) */
  const target = () => {
    if (rnd() < 0.42) return ref;
    let b = 0;
    for (let i = 1; i < BINS; i++) if (idle[i] > idle[b] + rnd() * 1.5) b = i;
    return binX(b);
  };

  const make = (sec: number): Omit<Cut, "id" | "t" | "warn">[] => {
    const jit = (v: number) => (rnd() - 0.5) * 2 * v;
    const x = Math.max(-BIN_EDGE, Math.min(BIN_EDGE, target() + jit(0.22)));
    const tilt = (lo: number, hi: number) => (rnd() < 0.5 ? -1 : 1) * (lo + rnd() * (hi - lo));
    const shape = sec === 0 ? "slice" : sec === 1 ? pick(["bias", "bias", "twin"]) : sec === 2 ? pick(["grid", "grid", "cross", "twin"]) : sec === 3 ? pick(["slice", "bias", "twin"]) : sec === 4 ? pick(["bias", "slice", "twin", "cross"]) : pick(["mince", "mince", "bias", "twin", "grid", "cross"]);
    const veil = sec === 3 ? { veil: true } : {};
    let out: Omit<Cut, "id" | "t" | "warn">[];
    if (shape === "slice") out = [line(x, jit(0.22), "slice", veil)];
    else if (shape === "mince") out = [line(x, jit(0.12), "mince")];
    else if (shape === "bias") out = [line(x, tilt(0.45, MAX_ANGLE - 0.08), "bias", veil)];
    else if (shape === "twin") {
      const a = sec === 1 ? tilt(0.2, 0.7) : jit(0.35);
      const s = (MUK_W + 0.42 + rnd() * 0.5) / Math.cos(a);
      out = [line(x, a, "bias", veil), line(x + (x > 0 ? -s : s), a, "bias", veil)];
    } else if (shape === "cross") {
      const a = 0.5 + rnd() * 0.35;
      out = [line(x, a, "cross"), line(x, -a, "cross")];
    } else {
      const s = MUK_W + 0.44 + rnd() * 0.16;
      const x0 = x - Math.floor((x + BOARD_HALF) / s) * s;
      out = [];
      for (let gx = x0; gx < BOARD_HALF - 0.05; gx += s) out.push(line(gx, 0, "grid"));
    }
    return out;
  };

  let sinceAcorn = 0;
  while (t < ms - 500) {
    const sec = endless ? sectionAt(seed, t) : Math.min(SECTIONS.length - 1, Math.floor(t / SECTION_MS));
    const S = SECTIONS[sec];
    const fast = endless ? rush(t) : 1;
    const warn = Math.round(S.warn * H.warn * Math.max(0.6, fast));
    const reach = (REF_SPEED * (t - last)) / 1000;
    let done = false;
    for (let tries = 0; tries < 30 && !done; tries++) {
      const vol = make(sec);
      const free: number[] = [];
      for (let k = 0; k <= 24; k++) {
        const nx = -EDGE + (k / 24) * EDGE * 2;
        if (Math.abs(nx - ref) > reach) continue;
        if (vol.every((c) => gapTo(FULL_POLY, nx, c as Cut) > MARGIN)) free.push(nx);
      }
      if (vol.every((c) => gapTo(FULL_POLY, ref, c as Cut) > MARGIN)) free.push(ref);
      if (!free.length) continue;
      ref = pick(free);
      // 빈틈 메우기: 안전한 자리는 건드리지 않는 칼을 덧붙여, 아무 데나 서 있으면 안 되게
      for (let e = sec === 0 ? 1 : 0; e < (sec === 5 ? 3 : 2); e++) {
        if (rnd() >= H.extra) continue;
        for (let k = 0; k < 8; k++) {
          const c = line((rnd() * 2 - 1) * BIN_EDGE, (rnd() - 0.5) * (sec === 2 ? 0.2 : 1.3), sec === 5 ? "mince" : "bias", sec === 3 ? { veil: true } : {});
          const g = gapTo(FULL_POLY, ref, c as Cut);
          if (g < MARGIN || vol.some((o) => Math.abs(o.x - c.x) < 0.7)) continue;
          vol.push(c);
          break;
        }
      }
      for (const c of vol) cuts.push({ ...c, id: id++, t: Math.round(t), warn });
      for (let b = 0; b < BINS; b++) idle[b] = vol.some((c) => gapTo(THIN, binX(b), c as Cut) < 0) ? 0 : idle[b] + 1;
      // 헛칼: 안전한 길 위에 가짜를 얹어 겁을 준다
      if ((sec === 4 && rnd() < 0.75) || (sec === 5 && rnd() < 0.18)) cuts.push({ ...line(ref + (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 1.4, "bias"), fake: true, id: id++, t: Math.round(t), warn });
      path.push({ t: Math.round(t), x: ref });
      done = true;
    }
    const next = t + S.gap * H.gap * fast * (0.86 + rnd() * 0.28);
    last = done ? t : last;
    // 도토리는 칼과 칼 사이에 지나간다 — 길에서 살짝 벗어나 있어 욕심과 안전을 저울질하게
    sinceAcorn++;
    if (sinceAcorn >= 4 && next - t > 420 && rnd() < 0.55) {
      const side = rnd() < 0.5 ? -1 : 1;
      acorns.push({ id: id++, t: Math.round((t + next) / 2), x: Math.round(Math.max(-2.6, Math.min(2.6, ref + side * (0.5 + rnd() * 1.3))) * 100) / 100 });
      sinceAcorn = 0;
    }
    t = next;
  }
  return { cuts, acorns, path, ms };
}

const cache = new Map<string, Script>();
/** 같은 판을 여러 번 물어도 한 번만 만든다 */
export function scriptFor(seed: number, heat: Heat, endless: boolean): Script {
  const key = `${seed}:${heat}:${endless}`;
  let s = cache.get(key);
  if (!s) {
    s = buildScript(seed, heat, endless);
    if (cache.size > 6) cache.clear();
    cache.set(key, s);
  }
  return s;
}
