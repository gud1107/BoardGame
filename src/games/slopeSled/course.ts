import { seededRng } from "@/lib/rng";
import { CHUNK, RACE_LEN } from "./data";

/**
 * 씨앗 하나로 정해지는 비탈길. 모든 기기가 같은 씨앗으로 같은 길을 만들어서 지형은 주고받지 않는다.
 *
 * 40m 토막마다 놀 거리 하나: 숲 · 문 통과 · 빙하 틈(점프대) · 눈 언덕 · 얼음판 · 눈사람 마을 · 좁은 골짜기.
 * 지나갈 수 있는 길(`lane`)을 먼저 정하고 그 옆에만 나무를 심으므로 **막힌 길은 나오지 않는다**.
 */

export type ChunkKind = "start" | "open" | "forest" | "gates" | "gap" | "hills" | "ice" | "snowmen" | "narrow" | "finish";
export interface Thing {
  id: number;
  k: "tree" | "rock" | "snowman";
  s: number;
  x: number;
  r: number;
}
export interface Ramp {
  s: number;
  len: number;
  x: number;
  half: number;
  /** 끝의 높이 · 튀어 오르는 빠르기 */
  h: number;
  up: number;
}
export interface Gap {
  s: number;
  len: number;
}
export interface Snack {
  id: number;
  s: number;
  x: number;
}
export interface Ice {
  s: number;
  len: number;
}
export interface Chunk {
  i: number;
  kind: ChunkKind;
  things: Thing[];
  ramps: Ramp[];
  gaps: Gap[];
  snacks: Snack[];
  ices: Ice[];
}
interface Node {
  curve: number;
  grade: number;
  half: number;
}
export interface Spot {
  X: number;
  Y: number;
  Z: number;
  /** 진행 방향 (Y축 회전) */
  th: number;
}

const HALF = 8;
/** 지나갈 길에서 나무 가운데까지 최소 거리 */
export const LANE_CLEAR = 2.3;
const DS = 2;

export class Course {
  private nodes: Node[] = [];
  private chunks: Chunk[] = [];
  private spots: Spot[] = [];
  /** 지나갈 수 있는 길의 x (토막이 바뀌어도 이어진다) */
  private lane = 0;
  private lastKind: ChunkKind = "start";
  private bag: ChunkKind[] = [];
  private landing = 0;
  private rng: () => number;

  constructor(
    public readonly seed: number,
    /** 산장까지의 거리 (없으면 끝이 없는 비탈) */
    public readonly finish: number | null,
  ) {
    this.rng = seededRng((seed ^ 0x51ed) >>> 0);
  }

  /** 0 → 1 어려워지는 정도 */
  difficulty(s: number): number {
    return this.finish ? Math.min(0.75, s / (RACE_LEN * 1.1)) : Math.min(1, s / 2600);
  }

  chunk(i: number): Chunk {
    while (this.chunks.length <= i) this.grow();
    return this.chunks[Math.max(0, i)];
  }

  /** s0 ~ s1에 걸친 토막들 */
  between(s0: number, s1: number): Chunk[] {
    const out: Chunk[] = [];
    for (let i = Math.max(0, Math.floor(s0 / CHUNK)); i <= Math.floor(Math.max(0, s1) / CHUNK); i++) out.push(this.chunk(i));
    return out;
  }

  private node(i: number): Node {
    while (this.nodes.length <= i) {
      const k = this.nodes.length;
      const r = this.rng;
      const end = this.finish !== null && k * CHUNK > this.finish - CHUNK;
      if (k < 2 || end) this.nodes.push({ curve: 0, grade: k < 2 ? 0.34 : 0.14, half: HALF + 1 });
      else {
        const prev = this.nodes[k - 1];
        // 굽이는 방향을 자주 바꾸되 갑자기 꺾이지 않게
        const want = (r() - 0.5) * 2 * 0.0125;
        this.nodes.push({ curve: prev.curve * 0.35 + want * 0.8, grade: 0.24 + r() * 0.17, half: HALF - 1 + r() * 1.8 });
      }
    }
    return this.nodes[i];
  }

  private at(s: number): Node {
    const u = Math.max(0, s) / CHUNK;
    const i = Math.floor(u);
    this.chunk(i + 1);
    const a = this.node(i);
    const b = this.node(i + 1);
    const f = u - i;
    const k = f * f * (3 - 2 * f);
    return { curve: a.curve + (b.curve - a.curve) * k, grade: a.grade + (b.grade - a.grade) * k, half: a.half + (b.half - a.half) * k };
  }
  curve(s: number) {
    return this.at(s).curve;
  }
  grade(s: number) {
    return this.at(s).grade;
  }
  half(s: number) {
    return this.at(s).half;
  }

  /** 코스 위 s의 3D 자리 (한가운데, 바닥 높이) */
  spot(s: number): Spot {
    if (s < 0) {
      const o = this.spot(0);
      return { X: o.X, Y: o.Y - s * 0.34, Z: o.Z - s, th: o.th };
    }
    const u = s / DS;
    const i = Math.floor(u);
    while (this.spots.length <= i + 1) {
      const n = this.spots.length;
      if (n === 0) this.spots.push({ X: 0, Y: 0, Z: 0, th: 0 });
      else {
        const p = this.spots[n - 1];
        const c = this.at((n - 0.5) * DS);
        const th = p.th + c.curve * DS;
        const m = (p.th + th) / 2;
        this.spots.push({ X: p.X + Math.sin(m) * DS, Y: p.Y - c.grade * DS, Z: p.Z - Math.cos(m) * DS, th });
      }
    }
    const a = this.spots[i];
    const b = this.spots[i + 1];
    const f = u - i;
    return { X: a.X + (b.X - a.X) * f, Y: a.Y + (b.Y - a.Y) * f, Z: a.Z + (b.Z - a.Z) * f, th: a.th + (b.th - a.th) * f };
  }

  /** (s, x, y) → 3D */
  world(s: number, x: number, y = 0): [number, number, number] {
    const p = this.spot(s);
    return [p.X + Math.cos(p.th) * x, p.Y + y, p.Z + Math.sin(p.th) * x];
  }

  /* ── 토막 만들기 ──────────────────────────────────────────────────── */

  private pick(i: number): ChunkKind {
    if (i < 2) return i === 0 ? "start" : "open";
    if (this.finish !== null && (i + 1) * CHUNK > this.finish - 20) return "finish";
    if (i === 2) return "forest";
    if (i === 3) return "snowmen";
    // 처음 보는 빙하 틈은 아직 모두 모여 있을 때 — 점프대 앞 몸싸움이 이 놀이의 간판이다
    if (i === 4) return "gap";
    // 산장 바로 앞은 역전할 수 있는 빙하 틈
    if (this.finish !== null) {
      const left = Math.floor(this.finish / CHUNK) - i;
      if (left === 3) return "gap";
      if (left === 4 || left === 2) return "open";
    }
    if (!this.bag.length) {
      this.bag = ["forest", "gates", "gap", "hills", "ice", "snowmen", "narrow", "forest", "gap", "open"];
      for (let a = this.bag.length - 1; a > 0; a--) {
        const b = Math.floor(this.rng() * (a + 1));
        [this.bag[a], this.bag[b]] = [this.bag[b], this.bag[a]];
      }
    }
    // 같은 토막이 이어지면 다음 것과 바꾼다
    const j = this.bag.findIndex((k) => k !== this.lastKind);
    return this.bag.splice(Math.max(0, j), 1)[0];
  }

  private grow() {
    const i = this.chunks.length;
    this.node(i + 1);
    const r = this.rng;
    const kind = this.pick(i);
    this.lastKind = kind;
    const c: Chunk = { i, kind, things: [], ramps: [], gaps: [], snacks: [], ices: [] };
    this.chunks.push(c);
    if (kind === "narrow") {
      this.nodes[i].half = Math.min(this.nodes[i].half, 6.2);
      this.nodes[i + 1].half = 5;
    }
    const s0 = i * CHUNK;
    const d = this.difficulty(s0);
    const half = (s: number) => {
      const u = s / CHUNK - i;
      const k = Math.max(0, Math.min(1, u));
      const e = k * k * (3 - 2 * k);
      return this.nodes[i].half + (this.nodes[i + 1].half - this.nodes[i].half) * e;
    };
    let no = i * 100;
    /** 앞 토막 점프의 착지 자리에는 아무것도 두지 않는다 */
    const clear = this.landing;
    const put = (k: Thing["k"], s: number, x: number, size = 1) => {
      if (s < clear) return;
      c.things.push({ id: ++no, k, s, x, r: (k === "tree" ? 0.62 : k === "rock" ? 0.8 : 0.75) * size });
    };
    const snack = (s: number, x: number) => c.snacks.push({ id: ++no, s, x });
    /** 길을 옮긴다: 옮길 수 있는 만큼만 */
    const drift = (max: number, s: number) => {
      const lim = half(s) - 1.6;
      let x = this.lane + (r() - 0.5) * 2 * max;
      if (Math.abs(x) > lim) x = Math.sign(x) * lim - (x - Math.sign(x) * lim) * 0.6;
      this.lane = Math.max(-lim, Math.min(lim, x));
      return this.lane;
    };
    /** 한 줄 심기: 길에서 LANE_CLEAR 넘게 떨어진 곳에만 */
    const row = (k: Thing["k"], s: number, n: number, clearX = LANE_CLEAR) => {
      const h = half(s);
      const used: number[] = [];
      for (let t = 0, made = 0; t < n * 6 && made < n; t++) {
        const x = (r() * 2 - 1) * (h - 0.2);
        if (Math.abs(x - this.lane) < clearX || used.some((u) => Math.abs(u - x) < 1.9)) continue;
        used.push(x);
        put(k, s + (r() - 0.5) * 2, x, 0.9 + r() * 0.25);
        made++;
      }
    };
    /** 길 위에 붕어빵 한 줄 */
    const trail = (s: number, n: number, x = this.lane) => {
      for (let k = 0; k < n; k++) snack(s + k * 4, x);
    };

    if (kind === "open") {
      drift(4, s0 + 20);
      row("tree", s0 + 12, 1);
      row("rock", s0 + 30, 1);
      trail(s0 + 16, 2);
    } else if (kind === "forest") {
      const step = 15 - d * 3.5;
      const rows = Math.floor((CHUNK - 4) / step);
      for (let k = 0; k < rows; k++) {
        const s = s0 + 6 + k * step;
        drift(3.4, s);
        row(r() < 0.18 ? "rock" : "tree", s, 2 + Math.round(d * 2 + r() * 0.7));
        if (k === 1) trail(s, 1);
      }
    } else if (kind === "gates") {
      // 나무 담장 사이로 난 문
      for (const [k, s] of [s0 + 10, s0 + 30].entries()) {
        const h = half(s);
        const x = (k % 2 ? -1 : 1) * (this.lane > 0 ? -1 : 1) * (1.4 + r() * 1.6);
        this.lane = x;
        const w = 3.3 - d * 0.7;
        for (let q = -h + 0.3; q < h; q += 1.9) if (Math.abs(q - x) > w) put("tree", s, q + (r() - 0.5) * 0.3, 0.92);
        snack(s, x);
      }
    } else if (kind === "gap") {
      const at = s0 + 25;
      const h = half(at);
      const two = r() < 0.45;
      const w = two ? 1.75 : 2.5 - d * 0.4;
      const xs = two ? [-h * 0.55 + r(), h * 0.55 - r()] : [Math.max(-h + 3.4, Math.min(h - 3.4, this.lane + (r() * 2 - 1) * 6))];
      for (const x of xs) c.ramps.push({ s: at - 7, len: 7, x, half: w, h: 1.5, up: 9 });
      c.gaps.push({ s: at + 0.4, len: 9.5 + d * 2.5 });
      this.lane = xs[Math.floor(r() * xs.length)];
      // 점프대로 이끄는 붕어빵
      snack(at - 14, this.lane);
      this.landing = at + 40;
    } else if (kind === "hills") {
      const h = half(s0 + 14);
      c.ramps.push({ s: s0 + 11, len: 4, x: 0, half: h + 0.5, h: 0.7, up: 5.6 });
      drift(3, s0 + 34);
      row("rock", s0 + 34, 2 + Math.round(d));
      trail(s0 + 24, 2, Math.max(-h + 2, Math.min(h - 2, this.lane)));
      this.landing = s0 + 31;
    } else if (kind === "ice") {
      c.ices.push({ s: s0 + 3, len: 33 });
      drift(2.4, s0 + 20);
      row("rock", s0 + 14, 1 + Math.round(d));
      row("rock", s0 + 31, 1 + Math.round(d));
      trail(s0 + 20, 2);
    } else if (kind === "snowmen") {
      for (const s of [s0 + 8, s0 + 20, s0 + 32]) {
        drift(3, s);
        row("snowman", s, 3 + Math.round(d * 2), 1.7);
      }
      row("tree", s0 + 26, 1);
      trail(s0 + 12, 2);
    } else if (kind === "narrow") {
      drift(2, s0 + 14);
      row("tree", s0 + 14, 1);
      drift(2, s0 + 33);
      row("rock", s0 + 33, 1);
      trail(s0 + 20, 3);
    }
    c.things.sort((a, b) => a.s - b.s);
    c.snacks.sort((a, b) => a.s - b.s);
    if (clear > s0) c.snacks = c.snacks.filter((q) => q.s >= clear);
  }
}

const cache = new Map<string, Course>();
/** 같은 씨앗의 코스는 한 번만 만든다 (방장 시뮬·내 썰매·화면이 같이 쓴다) */
export function courseFor(seed: number, finish: number | null): Course {
  const key = `${seed}:${finish ?? 0}`;
  let c = cache.get(key);
  if (!c) {
    if (cache.size > 5) cache.delete(cache.keys().next().value!);
    cache.set(key, (c = new Course(seed, finish)));
  }
  return c;
}
