/**
 * 한판 붙자! 온라인 (룰북 §11) — 롤백.
 *
 * 방장 기기가 결과를 정해 뿌리는 방식은 방장만 늦지 않게 움직인다. 격투게임에서는 그 차이가 곧 승패라서,
 * 두 선수의 기기가 똑같은 시합을 각자 계산하고 **입력만** 주고받는다.
 *
 * - 내 입력은 `delay` 프레임 뒤에 쓴다 (그동안 상대에게 날아간다)
 * - 상대 입력이 아직 안 왔으면 "누르던 것을 계속 누른다"고 보고 먼저 진행한다
 * - 진짜 입력이 다르면 그 프레임으로 되돌아가 지금까지 다시 계산한다 (한 프레임 계산은 약 1마이크로초)
 * - 확인되지 않은 프레임이 MAX_AHEAD를 넘으면 멈춰서 기다린다
 * - 관전자는 두 선수의 입력이 모두 온 프레임까지만 진행한다 (되돌릴 일이 없다)
 *
 * 화면·통신·시계는 모른다. netplay.sim.test.ts가 지연·흔들림이 있는 가짜 통신으로 시험한다.
 */

import { advance } from "./play";
import { cloneSim, hashSim, newSim, packSim, unpackSim, type Ev, type EvKind, type Rules, type Sim } from "./sim";

export const INPUT_DELAY = 2;
/** 상대 입력 없이 앞서 나갈 수 있는 프레임 (0.25초) */
export const MAX_AHEAD = 15;
const RING = 256;
/** 한 묶음에 늘 넣어 보내는 지난 입력 (0.5초) — 한두 묶음을 놓쳐도 다음 묶음이 메운다 */
const RESEND = 30;
const HASH_EVERY = 60;
/** 되돌리기로 시각이 몇 프레임 달라진 같은 사건은 두 번 알리지 않는다 */
const SAME = 8;
/** 틀린 예측으로 보여 주면 어색한 사건: 두 입력이 모두 온 뒤에만 알린다 */
const LATE = new Set<EvKind>(["ko", "roundEnd", "over", "time", "round", "slam"]);

/** 입력 묶음: f부터의 입력 [값, 개수, 값, 개수…] · a 받은 마지막 상대 프레임 · n 내 프레임 · d 내가 앞선 정도 · h 확인된 상태의 지문 */
export interface InputPacket {
  f: number;
  v: number[];
  a: number;
  n: number;
  d: number;
  h?: [number, number];
}

export function readPacket(raw: unknown): InputPacket | null {
  const p = raw as InputPacket;
  if (!p || typeof p !== "object") return null;
  if (![p.f, p.a, p.n].every(Number.isInteger) || typeof p.d !== "number" || !Number.isFinite(p.d)) return null;
  if (!Array.isArray(p.v) || p.v.length % 2 || p.v.length > 240 || !p.v.every((x) => Number.isInteger(x) && x >= 0 && x < 4096)) return null;
  const h = Array.isArray(p.h) && p.h.length === 2 && p.h.every(Number.isInteger) ? (p.h as [number, number]) : undefined;
  return { f: p.f, v: p.v, a: p.a, n: p.n, d: p.d, h };
}

export class Netplay {
  sim: Sim;
  rules: Rules;
  /** 내가 조종하는 쪽 (−1 관전) */
  readonly me: 0 | 1 | -1;
  /** 되돌리기로 몸이 순간이동한 만큼 (mm) — 화면이 이만큼 어긋난 데서 시작해 부드럽게 따라붙는다 */
  jolt: [number, number][] = [[0, 0], [0, 0]];
  /** 상태가 어긋났다 (지문이 다르다) */
  desync = false;
  /** 빠진 입력이 있어 더 진행할 수 없다 (관전자가 늦게 들어왔거나 끊겼다) */
  gap = false;
  /** 통계 (시험·표시용) */
  rollbacks = 0;
  deepest = 0;
  stalls = 0;
  /** 멈춰서 기다린 연속 프레임 */
  waiting = 0;
  /** 마지막으로 누르고 있던 것 (바뀌면 바로 보낸다) */
  mask = 0;

  private states: (Sim | null)[] = new Array(RING).fill(null);
  private inp: [Int32Array, Int32Array] = [new Int32Array(RING), new Int32Array(RING)];
  private used: [Int32Array, Int32Array] = [new Int32Array(RING), new Int32Array(RING)];
  private evs: Ev[][] = Array.from({ length: RING }, () => []);
  /** 쪽마다 이 프레임까지의 입력을 안다 */
  private have: [number, number];
  private mark = Infinity;
  private fired: { k: EvKind; s: number; f: number; loose: boolean }[] = [];
  private out: Ev[] = [];
  private told: number;
  private hashes = new Map<number, number>();
  private theirs = new Map<number, number>();
  private hashed: number;
  private acked = 0;
  private lead = 0;
  private theirLead = 0;
  private leads = 0;

  constructor(rules: Rules, me: 0 | 1 | -1, private delay = INPUT_DELAY, start?: Sim) {
    this.rules = rules;
    this.me = me;
    this.sim = start ? cloneSim(start) : newSim(rules);
    const f = this.sim.frame;
    this.states[f % RING] = cloneSim(this.sim);
    this.have = [f, f];
    this.told = f;
    this.hashed = f;
    this.acked = f;
    if (me >= 0) this.have[me as 0 | 1] = f + delay;
  }

  /** 두 입력이 모두 확인된 마지막 프레임 */
  confirmed(): number {
    const a = this.rules.ai[0] ? Infinity : this.have[0];
    const b = this.rules.ai[1] ? Infinity : this.have[1];
    return Math.min(a, b, this.sim.frame);
  }

  /** 확인된 입력이 지금보다 얼마나 앞서 있나 (관전자의 여유) */
  ahead(): number {
    const a = this.rules.ai[0] ? Infinity : this.have[0];
    const b = this.rules.ai[1] ? Infinity : this.have[1];
    return Math.min(a, b) - this.sim.frame;
  }

  private at(side: 0 | 1, f: number): number {
    const h = this.have[side];
    return this.inp[side][(f <= h ? f : h) % RING];
  }

  private run(s: Sim, f: number) {
    const a = this.at(0, f), b = this.at(1, f);
    this.used[0][f % RING] = a;
    this.used[1][f % RING] = b;
    const ev = this.evs[f % RING];
    ev.length = 0;
    advance(s, this.rules, a, b, ev);
    this.states[f % RING] = cloneSim(s);
  }

  /**
   * 한 프레임 진행. `mask` = 지금 누르고 있는 것 (내 쪽일 때). 상대를 기다리느라 못 나갔으면 false.
   */
  tick(mask: number): boolean {
    this.reconcile();
    const next = this.sim.frame + 1;
    if (this.me < 0) {
      if (next > this.confirmed2()) {
        this.waiting++;
        return false;
      }
    } else {
      const other = (1 - this.me) as 0 | 1;
      if (!this.rules.ai[other] && next - this.have[other] > MAX_AHEAD) {
        this.stalls++;
        this.waiting++;
        return false;
      }
      const f = next + this.delay, me = this.me as 0 | 1;
      this.inp[me][f % RING] = mask;
      this.have[me] = f;
      this.mask = mask;
    }
    this.waiting = 0;
    this.run(this.sim, next);
    for (const e of this.evs[next % RING]) if (!LATE.has(e.k)) this.fire(e);
    this.confirm();
    return true;
  }

  private confirmed2(): number {
    return this.sim.frame + this.ahead();
  }

  private fire(e: Ev) {
    this.fired.push({ k: e.k, s: e.s, f: e.f, loose: false });
    if (this.fired.length > 90) this.fired.splice(0, 30);
    this.out.push(e);
  }

  /** 확인된 프레임이 늘었다: 미뤄 둔 사건을 알리고 지문을 남긴다 */
  private confirm() {
    const c = this.confirmed();
    if (this.mark <= c) return; // 되돌리기 전에는 옛 결과다
    for (let f = Math.max(this.told + 1, c - RING + 2); f <= c; f++) for (const e of this.evs[f % RING]) if (e.f === f && LATE.has(e.k)) this.out.push(e);
    if (c > this.told) this.told = c;
    const h = Math.floor(c / HASH_EVERY) * HASH_EVERY;
    if (h > this.hashed) {
      const st = this.states[h % RING];
      if (st && st.frame === h) {
        this.hashes.set(h, hashSim(st));
        this.hashed = h;
        this.compare(h);
        for (const k of this.hashes.keys()) if (k < h - 600) this.hashes.delete(k);
      }
    }
  }

  private compare(h: number) {
    const a = this.hashes.get(h), b = this.theirs.get(h);
    if (a === undefined || b === undefined) return;
    if (a !== b) this.desync = true;
    this.theirs.delete(h);
  }

  /** 상대(또는 관전 중인 선수) 입력을 받았다 */
  receive(side: 0 | 1, p: InputPacket) {
    if (side === this.me) return;
    if (p.f > this.have[side] + 1) {
      this.gap = true;
      return;
    }
    let f = p.f;
    for (let i = 0; i < p.v.length; i += 2)
      for (let n = Math.min(400, p.v[i + 1]); n > 0; n--, f++) {
        if (f <= this.have[side]) continue;
        // 너무 앞선 입력은 지난 상태를 덮어쓰므로 받지 않는다
        if (f > this.sim.frame + RING - MAX_AHEAD * 2) {
          n = 0;
          continue;
        }
        this.inp[side][f % RING] = p.v[i];
        this.have[side] = f;
        if (f <= this.sim.frame && this.used[side][f % RING] !== p.v[i]) this.mark = Math.min(this.mark, f);
      }
    this.gap = false;
    if (this.me >= 0) {
      this.acked = Math.max(this.acked, p.a);
      const lead = this.sim.frame - p.n;
      this.leads++;
      const k = this.leads < 12 ? 0.35 : 0.08;
      this.lead += (lead - this.lead) * k;
      this.theirLead += (p.d - this.theirLead) * k;
    }
    if (p.h) {
      this.theirs.set(p.h[0], p.h[1]);
      this.compare(p.h[0]);
      for (const k of this.theirs.keys()) if (k < p.h[0] - 1200) this.theirs.delete(k);
    }
  }

  /** 틀린 예측이 있으면 그 프레임부터 다시 계산한다 */
  reconcile() {
    if (this.mark === Infinity) return;
    const from = this.mark;
    this.mark = Infinity;
    const now = this.sim.frame;
    const base = this.states[(from - 1) % RING];
    if (from > now || !base || base.frame !== from - 1) return;
    const before = this.sim.f.map((b) => [b.x, b.y] as const);
    this.rollbacks++;
    this.deepest = Math.max(this.deepest, now - from + 1);
    const s = cloneSim(base);
    for (const e of this.fired) e.loose = e.f >= from;
    const fresh: Ev[] = [];
    for (let f = from; f <= now; f++) {
      this.run(s, f);
      for (const e of this.evs[f % RING]) {
        if (LATE.has(e.k)) continue;
        const old = this.fired.find((x) => x.loose && x.k === e.k && x.s === e.s && Math.abs(x.f - e.f) <= SAME);
        if (old) {
          old.loose = false;
          old.f = e.f;
        } else fresh.push(e);
      }
    }
    this.fired = this.fired.filter((e) => !e.loose);
    for (const e of fresh) this.fire(e);
    this.sim = s;
    s.f.forEach((b, i) => {
      const [x, y] = before[i];
      const j = this.jolt[i];
      j[0] = Math.max(-700, Math.min(700, j[0] + x - b.x));
      j[1] = Math.max(-500, Math.min(500, j[1] + y - b.y));
    });
    this.confirm();
  }

  /** n 프레임 전 상태 (화면이 두 계산 사이를 잇는 데 쓴다) */
  back(n: number): Sim {
    const f = this.sim.frame - n;
    const st = f >= 0 ? this.states[f % RING] : null;
    return st && st.frame === f ? st : this.sim;
  }

  /** 새로 알릴 사건 (소리·연출) */
  drain(): Ev[] {
    if (!this.out.length) return this.out;
    const o = this.out;
    this.out = [];
    return o;
  }

  /** 상대에게 보낼 내 입력 묶음 */
  packet(): InputPacket {
    const me = this.me as 0 | 1;
    const last = this.have[me];
    const from = Math.max(1, last - RING + MAX_AHEAD * 3, Math.min(this.acked + 1, last - RESEND));
    const v: number[] = [];
    for (let f = from; f <= last; f++) {
      const x = this.inp[me][f % RING];
      if (v.length && v[v.length - 2] === x) v[v.length - 1]++;
      else v.push(x, 1);
    }
    const h = this.hashes.get(this.hashed);
    return { f: from, v, a: this.have[1 - me], n: this.sim.frame, d: Math.round(this.lead * 100) / 100, ...(h === undefined ? {} : { h: [this.hashed, h] as [number, number] }) };
  }

  /**
   * 시계 배율. 두 기기가 같은 프레임을 보도록 앞선 쪽이 조금 느리게, 뒤진 쪽이 조금 빠르게 간다.
   * 관전자는 확인된 입력이 몇 프레임 쌓이도록 맞춘다.
   */
  pace(): number {
    if (this.me < 0) {
      const a = this.ahead();
      if (!Number.isFinite(a)) return 1;
      return a > 90 ? 8 : a > 24 ? 1.6 : a > 12 ? 1.12 : a < 3 ? 0.9 : 1;
    }
    if (this.rules.ai[1 - this.me] || this.leads < 4) return 1;
    const off = (this.lead - this.theirLead) / 2;
    if (Math.abs(off) < 0.6) return 1;
    return 1 - Math.max(-0.05, Math.min(0.1, off * 0.025));
  }

  /** 한 방향으로 걸리는 시간의 어림 (프레임) — 표시용 */
  latency(): number {
    return Math.max(0, (this.lead + this.theirLead) / 2);
  }

  /** 두 입력이 모두 확인된 마지막 상태 (이어받기·다시 맞추기용) */
  settled(): Sim {
    this.reconcile();
    const f = this.confirmed();
    const st = this.states[f % RING];
    return cloneSim(st && st.frame === f ? st : this.sim);
  }

  /** `settled()`를 보낼 모양으로 */
  pack(): number[] {
    return packSim(this.settled());
  }
}

/** 받은 상태에서 이어 가는 새 Netplay. 상태가 이상하면 null */
export function resume(rules: Rules, me: 0 | 1 | -1, state: unknown): Netplay | null {
  const s = unpackSim(state);
  return s ? new Netplay(rules, me, INPUT_DELAY, s) : null;
}
