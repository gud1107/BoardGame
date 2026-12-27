/**
 * 한판 붙자! 연승 도전 (룰북 §3-1): 지칠 때까지 몇 명을 이기나.
 *
 * 단판으로 한 명씩 만난다. 상대는 한 단계씩 세지고(Lv.1 → 10), 나는 남은 체력과 기력을 그대로 들고 간다.
 * 이기면 조금 회복하지만 회복량은 연승할수록 줄어든다. 함수는 모두 새 상태를 돌려주고, 무작위는 `rnd`로 받는다.
 */

import { FIGHTERS, GAUGE_MAX, ROUND_SEC, STAGES } from "./data";
import { maxHp, type Rules, type Sim } from "./sim";

export const LADDER_BEST_KEY = "hanpan-fight-ladder-best";
const TOP = 10;

export interface Climb {
  ch: number;
  wins: number;
  /** 다음 판에 들고 가는 체력(‰)과 기력 */
  hp: number;
  gauge: number;
  /** 다음 상대 · 무대 · 최근에 만난 상대 */
  foe: number;
  stage: number;
  met: number[];
  /** 방금 이기고 회복한 체력 (‰) */
  healed: number;
  over: boolean;
}

export type Rnd = () => number;
const int = (rnd: Rnd, n: number) => Math.min(n - 1, Math.floor(rnd() * n));

/** 몇 번 이긴 뒤에 만나는 상대의 단계 */
export const foeLevel = (wins: number) => Math.min(TOP, 1 + wins);
/** 끝 단계를 넘기면 상대가 기력을 채운 채로 나온다 */
export const foeGauge = (wins: number) => Math.min(GAUGE_MAX, Math.max(0, wins - TOP + 1) * 250);
/** 처음 세 상대는 몸풀기: 체력을 덜 채우고 나온다 (‰) */
export const foeHp = (wins: number) => [650, 800, 900][wins] ?? 1000;
/** `wins`번째 승리 뒤의 회복 (‰). 한 대도 안 맞았으면 더 */
export const healAfter = (wins: number, perfect: boolean) => Math.max(200, 420 - wins * 20) + (perfect ? 100 : 0);

/** 최근에 만난 둘은 빼고 */
function nextFoe(met: readonly number[], rnd: Rnd): number {
  const pool = FIGHTERS.map((_, i) => i).filter((i) => !met.includes(i));
  return pool[int(rnd, pool.length)];
}

function nextStage(prev: number, rnd: Rnd): number {
  if (prev < 0) return int(rnd, STAGES.length);
  const i = int(rnd, STAGES.length - 1);
  return i >= prev ? i + 1 : i;
}

export function startClimb(ch: number, rnd: Rnd): Climb {
  return { ch, wins: 0, hp: 1000, gauge: 0, foe: nextFoe([ch], rnd), stage: nextStage(-1, rnd), met: [], healed: 0, over: false };
}

export function climbRules(c: Climb, rnd: Rnd): Rules {
  return {
    chars: [c.ch, c.foe],
    need: 1,
    sec: ROUND_SEC,
    hp: [c.hp, foeHp(c.wins)],
    gauge: [c.gauge, foeGauge(c.wins)],
    ai: [0, foeLevel(c.wins)],
    seed: 1 + int(rnd, 2_000_000_000),
  };
}

/** 한 판이 끝났다. 나는 늘 왼쪽(0)이다 */
export function climbNext(c: Climb, won: boolean, r: Rules, end: Sim, rnd: Rnd): Climb {
  if (!won) return { ...c, healed: 0, over: true };
  const me = end.f[0];
  const wins = c.wins + 1;
  const left = Math.max(0, Math.round((me.hp * 1000) / maxHp(r, 0)));
  const hp = Math.min(1000, left + healAfter(wins, me.sP > 0));
  const met = [c.foe, ...c.met].slice(0, 2);
  return { ...c, wins, hp, healed: hp - left, gauge: Math.max(0, Math.min(GAUGE_MAX, me.gauge)), met, foe: nextFoe(met, rnd), stage: nextStage(c.stage, rnd) };
}

export function loadBest(): number {
  try {
    const v = Number(window.localStorage.getItem(LADDER_BEST_KEY));
    return Number.isInteger(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

export function saveBest(wins: number) {
  try {
    if (wins > loadBest()) window.localStorage.setItem(LADDER_BEST_KEY, String(wins));
  } catch {
    /* 저장 못 해도 진행 */
  }
}
