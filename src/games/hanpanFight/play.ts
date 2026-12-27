/**
 * 한판 붙자! 한 프레임 돌리기: 봇 자리는 봇이, 사람 자리는 받은 입력이 단추를 누른다.
 * 온라인(rollback.ts) · 혼자 하기 · 자동 대전 시험이 모두 이 함수를 쓴다.
 */

import { botInput } from "./bot";
import { newSim, step, winnerOf, type Ev, type Rules, type Sim } from "./sim";

export function advance(s: Sim, r: Rules, i0: number, i1: number, ev?: Ev[]) {
  const a = r.ai[0] ? botInput(s, 0, r.ai[0]) : i0;
  const b = r.ai[1] ? botInput(s, 1, r.ai[1]) : i1;
  step(s, r, a, b, ev);
}

/** 봇끼리 끝까지 (시험·밸런스용) */
export function autoplay(r: Rules, maxFrames = 60 * 60 * 6): { sim: Sim; winner: number; events: Ev[] } {
  const s = newSim(r);
  const events: Ev[] = [];
  for (let i = 0; i < maxFrames && winnerOf(s) < 0; i++) advance(s, r, 0, 0, events);
  return { sim: s, winner: winnerOf(s), events };
}
