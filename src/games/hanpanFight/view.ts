/**
 * 한판 붙자! 시합 진행과 화면 사이 (룰북 §10).
 *
 * 시합은 초당 60번 계산하고 화면은 기기마다 다른 속도로 그린다. `FightView.advance`가 지난 시간만큼 시합을
 * 진행시키고, 마지막 두 계산 사이의 위치를 이어 매끄럽게 만든다. 되돌리기(rollback)로 몸이 순간이동한 만큼은
 * `jolt`로 받아 조금씩 따라붙는다. 3D · 2D 화면이 모두 이 객체 하나를 읽는다.
 */

import type { MutableRefObject } from "react";
import { fighterAt, type StageId } from "./data";
import { advance } from "./play";
import { PH, ST, cloneSim, moveOf, newSim, type Body, type Ev, type Rules, type Sim } from "./sim";

/** 3D 장면(three/FightScene)과 2D 장면(Stage2D)이 보드에서 함께 받는 것 */
export interface SceneProps {
  view: MutableRefObject<FightView>;
  /** 그리기 직전에 부른다: 시합을 지난 시간만큼 진행 */
  tick: MutableRefObject<(ms: number) => void>;
  /** 장면이 채워 두고 보드가 부른다: 사건 하나를 그림으로 */
  fx: MutableRefObject<((e: Ev) => void) | null>;
  stage: StageId;
  chars: readonly [number, number];
  /** 화면 흔들림을 줄인다 */
  calm?: boolean;
  /** 머리 위 표시 (DOM). 매 프레임 자리를 옮긴다 */
  tags?: MutableRefObject<(HTMLElement | null)[]>;
  /** 그 쪽 선수를 그릴 준비가 됐다 / 사라졌다 */
  onReady?: (k: 0 | 1, ch: number, up: boolean) => void;
}

/** 시합을 진행시키는 것: 혼자 하는 LocalPlay, 온라인의 Netplay */
export interface Runner {
  sim: Sim;
  rules: Rules;
  jolt: [number, number][];
  /** 한 프레임. 상대 입력을 기다리느라 못 나갔으면 false */
  tick(mask0: number, mask1?: number): boolean;
  drain(): Ev[];
  pace(): number;
  /** n 프레임 전 상태 (없으면 지금 상태) */
  back(n: number): Sim;
}

const KEEP = 4;

/** 이 기기 혼자 진행하는 시합 (봇 대전 · 연습 · 한 키보드 둘이) */
export class LocalPlay implements Runner {
  sim: Sim;
  jolt: [number, number][] = [[0, 0], [0, 0]];
  private past: Sim[] = [];
  private out: Ev[] = [];

  constructor(
    public rules: Rules,
    /** 매 프레임이 끝난 뒤 부른다: 연습장의 체력 채우기 · 배우기 진행 (그 프레임의 사건도 함께) */
    private after: ((s: Sim, evs: readonly Ev[]) => void) | null = null,
  ) {
    this.sim = newSim(rules);
  }

  tick(mask: number, other = 0): boolean {
    this.past.unshift(cloneSim(this.sim));
    if (this.past.length > KEEP) this.past.pop();
    const from = this.out.length;
    advance(this.sim, this.rules, mask, other, this.out);
    this.after?.(this.sim, this.out.slice(from));
    return true;
  }

  /** 오른쪽 자리를 봇에게 맡긴다 (0 = 맡기지 않음) */
  setBot(level: number) {
    this.rules.ai[1] = level;
  }

  drain(): Ev[] {
    if (!this.out.length) return this.out;
    const o = this.out;
    this.out = [];
    return o;
  }

  pace(): number {
    return 1;
  }

  back(n: number): Sim {
    return this.past[n - 1] ?? this.sim;
  }
}

export interface FighterView {
  /** 화면 위치 (m) */
  x: number;
  y: number;
  /** 이어 그리기까지 더한 상태 프레임 */
  t: number;
  /** 발에서 머리 꼭대기까지 (m). 이름표가 따라간다 */
  head: number;
}

/** 자세에 따른 머리 높이 */
function headOf(b: Body): number {
  const size = fighterAt(b.ch).size;
  if (b.st === ST.down || b.st === ST.rise) return 0.6;
  if (b.st === ST.fly || b.st === ST.thrown) return 1.35;
  return (b.st === ST.crouch || b.cro || moveOf(b)?.low ? 1.12 : 1.56) * size;
}

const STEP = 1000 / 60;
const MAX_TICKS = 10;

export class FightView {
  sim: Sim;
  f: [FighterView, FighterView] = [{ x: 0, y: 0, t: 0, head: 1.56 }, { x: 0, y: 0, t: 0, head: 1.56 }];
  /** 장풍 위치의 이어 그리기 비율 */
  k = 0;
  /** 화면 시각 (초) — 반복 동작이 쓴다 */
  now = 0;
  /** 이번 화면 프레임에 흐른 동작 시간 (초): 멈춤·느린 화면이 반영된다 */
  dt = 0;
  /** 이번 화면 프레임의 실제 시간 (초) */
  raw = 0;
  frozen = false;
  slow = false;
  /** 화면 흔들림 (0~1, 저절로 준다) */
  shake = 0;
  /** 초필살 연출 0~1 과 주인공 */
  cine = 0;
  cineBy = -1;
  /** 결과 카드가 떠 있다: 이긴 선수를 카드에 가리지 않는 쪽으로 비켜 보여 준다 */
  aside = false;
  private acc = 0;
  /** 상대를 기다리느라 못 쓴 입력: 다음 프레임에 쓴다 (단추를 눌렀는데 사라지지 않게) */
  private kept: [number, number] = [0, 0];

  constructor(public runner: Runner) {
    this.sim = runner.sim;
    this.sync(0);
  }

  /** 지난 `ms`만큼 시합을 진행한다. 돌려주는 값 = 새 사건들 */
  advance(ms: number, input: () => [number, number]): Ev[] {
    const r = this.runner;
    const dt = Math.min(250, Math.max(0, ms));
    this.acc += dt * r.pace();
    let n = 0;
    while (this.acc >= STEP && n < MAX_TICKS) {
      const [i, j] = input();
      const a = i | this.kept[0], b = j | this.kept[1];
      this.acc -= STEP;
      n++;
      if (!r.tick(a, b)) {
        // 상대를 기다린다: 밀린 시간을 쌓아 두지 않는다
        this.acc = Math.min(this.acc, STEP * 0.99);
        this.kept = [a, b];
        break;
      }
      this.kept = [0, 0];
    }
    if (n >= MAX_TICKS) this.acc = 0;
    this.sim = r.sim;
    this.sync(dt);
    return r.drain();
  }

  /** 같은 시합을 다른 계산으로 잇는다 (끊겼다 돌아옴 · AI가 대신함): 화면은 끊기지 않는다 */
  swap(runner: Runner) {
    this.runner = runner;
    this.sim = runner.sim;
    this.acc = 0;
    this.kept = [0, 0];
    this.sync(0);
  }

  /** 시합을 세워 둔 동안: 동작도 멈춘다 */
  hold() {
    this.dt = 0;
    this.raw = 0;
  }

  private sync(ms: number) {
    const s = this.sim;
    const alpha = Math.min(1, this.acc / STEP);
    const slow = s.phase === PH.ko && s.why === 0 && s.pt < 78 && s.stop === 0;
    const p = this.runner.back(slow ? 1 + s.sub : 1);
    const k = slow ? (s.sub + alpha) / 3 : alpha;
    const decay = Math.exp((-ms / 1000) * 16);
    for (const i of [0, 1] as const) {
      const a = p.f[i], b = s.f[i], v = this.f[i], j = this.runner.jolt[i];
      j[0] *= decay;
      j[1] *= decay;
      // 순간이동(되치기·라운드 시작)은 잇지 않는다
      const jump = Math.abs(a.x - b.x) > 420;
      v.x = ((jump ? b.x : a.x + (b.x - a.x) * k) + j[0]) / 1000;
      v.y = Math.max(0, ((jump ? b.y : a.y + (b.y - a.y) * k) + j[1]) / 1000);
      v.t = a.st === b.st && a.mv === b.mv && b.t >= a.t ? a.t + (b.t - a.t) * k : Math.max(0, b.t - 1 + k);
      v.head += (headOf(b) - v.head) * (1 - Math.exp((-ms / 1000) * 13));
    }
    this.k = k;
    this.slow = slow;
    this.frozen = s.stop > 0 || s.frz > 0;
    this.raw = ms / 1000;
    this.dt = (ms / 1000) * (this.frozen ? 0.08 : slow ? 0.34 : 1);
    this.now += (ms / 1000) * (this.frozen ? 0.15 : slow ? 0.4 : 1);
    this.shake = Math.max(0, this.shake - ms / 420);
    const want = s.frz > 0 && s.by >= 0 && moveOf(s.f[s.by])?.kind === "super" ? 1 : 0;
    if (want) this.cineBy = s.by;
    this.cine += (want - this.cine) * (1 - Math.exp((-ms / 1000) * (want ? 14 : 9)));
  }
}
