/**
 * 한판 붙자! 기록 (룰북 §12; 합치기 규칙: `max*`는 큰 값, 나머지는 더함 — src/lib/stats/details.ts).
 *
 * fights · fightWins = 싸운 시합 · 이긴 시합, dmg = 준 피해, hits = 맞힌 횟수, maxCombo = 최대 연속,
 * throws · techs = 메치기 · 잡기 풀기, justs = 정확히 막기, supers = 초필살, counters = 카운터, bursts = 탈출,
 * perfects = 한 대도 안 맞고 이긴 라운드, win_<선수> = 그 선수로 이긴 시합,
 * climbs · climbWins · maxClimb = 연승 도전 횟수 · 이긴 사람 수 · 최고 연승, duels · duelWins = 1:1,
 * kings · kingWins · maxStreak · guess = 연승전 횟수 · 1등 · 최다 연승 · 승부 예측 적중.
 */

import type { GameSelfResult } from "@/games/types";
import { fighterAt } from "./data";
import { foeLevel } from "./ladder";
import type { SeatRec } from "./series";
import type { Sim } from "./sim";

export interface Tally {
  fights: number;
  fightWins: number;
  dmg: number;
  hits: number;
  maxCombo: number;
  throws: number;
  techs: number;
  justs: number;
  supers: number;
  counters: number;
  bursts: number;
  perfects: number;
  /** 선수 id → 이긴 시합 */
  won: Readonly<Record<string, number>>;
}

export const emptyTally = (): Tally => ({ fights: 0, fightWins: 0, dmg: 0, hits: 0, maxCombo: 0, throws: 0, techs: 0, justs: 0, supers: 0, counters: 0, bursts: 0, perfects: 0, won: {} });

/** 끝난 시합 하나를 더한다 */
export function addFight(t: Tally, end: Sim, side: 0 | 1, won: boolean): Tally {
  const b = end.f[side];
  const id = fighterAt(b.ch).id;
  return {
    fights: t.fights + 1,
    fightWins: t.fightWins + (won ? 1 : 0),
    dmg: t.dmg + b.sD,
    hits: t.hits + b.sX,
    maxCombo: Math.max(t.maxCombo, b.sC),
    throws: t.throws + b.sT,
    techs: t.techs + b.sK,
    justs: t.justs + b.sJ,
    supers: t.supers + b.sS,
    counters: t.counters + b.sN,
    bursts: t.bursts + b.sB,
    perfects: t.perfects + b.sP,
    won: won ? { ...t.won, [id]: (t.won[id] ?? 0) + 1 } : t.won,
  };
}

function flat(t: Tally): Record<string, number> {
  const { won, ...rest } = t;
  const out: Record<string, number> = { ...rest };
  for (const [id, n] of Object.entries(won)) out[`win_${id}`] = n;
  return out;
}

export const climbDetails = (t: Tally, wins: number): Record<string, number> => ({ ...flat(t), climbs: 1, climbWins: wins, maxClimb: wins });

/** 연승 도전 한 번은 봇과 겨룬 한 판이다: 한 명이라도 이겼으면 승리, 단계는 내가 이긴 가장 센 상대 */
export const climbSelf = (t: Tally, wins: number): GameSelfResult => ({
  rank: wins > 0 ? 1 : 2,
  playerCount: 2,
  botPlayed: false,
  withBots: true,
  botLevel: foeLevel(Math.max(0, wins - 1)),
  details: climbDetails(t, wins),
});

export const duelDetails = (t: Tally, won: boolean): Record<string, number> => ({ ...flat(t), duels: 1, duelWins: won ? 1 : 0 });

/** 온라인 방. 중간에 새로고침한 기기는 앞 시합의 집계가 없으므로, 진행표에 남은 값이 있으면 그것을 쓴다 */
export function seriesDetails(t: Tally, me: SeatRec, players: number, rank: number): Record<string, number> {
  const out = flat(t);
  out.fights = me.w + me.l;
  out.fightWins = me.w;
  out.dmg = me.dmg;
  out.maxCombo = Math.max(me.combo, t.maxCombo);
  out.perfects = me.perfect;
  return players === 2 ? { ...out, duels: 1, duelWins: rank === 1 ? 1 : 0 } : { ...out, kings: 1, kingWins: rank === 1 ? 1 : 0, maxStreak: me.best, guess: me.guess };
}
