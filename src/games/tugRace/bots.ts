import { beatAt, isHeaveBeat, SET_BEATS } from "./data";
import type { SeatIndex, TugAction, TugState } from "./engine";

/**
 * 줄다리기 레이스 AI (룰북 §9). 봇은 공개된 박자표만 보고, 박자마다 레벨별로 흔들리는 오차를 뽑아 그 시각에 당긴다.
 *
 * - 오차: 정규분포, 표준편차 Lv.1 ≈ 120ms → Lv.10 ≈ 28ms (+ 레벨이 낮을수록 늦게 누르는 버릇).
 * - 박자 놓치기: Lv.1 17% → Lv.10 2%.
 * - 헛손질(한 박자에 두 번): Lv.1 5% → Lv.10 0%.
 * - 영차 박자에 두 손으로 잡기: Lv.1 40% → Lv.10 94%.
 */

export interface BotMemory {
  pullAt: number;
  /** 자리별 다음에 계획할 박자 */
  nextBeat: Map<SeatIndex, number>;
  plans: { seat: SeatIndex; at: number; beat: number; off: number; both?: boolean }[];
}

export function createBotMemory(): BotMemory {
  return { pullAt: -1, nextBeat: new Map(), plans: [] };
}

export const botSpread = (level: number): number => 130 - level * 10.2;
export const botLag = (level: number): number => Math.max(0, 40 - level * 4);
export const botSkip = (level: number): number => Math.max(0.02, 0.18 - level * 0.016);
export const botSlip = (level: number): number => Math.max(0, 0.055 - level * 0.0055);
export const botTwoHands = (level: number): number => Math.min(0.95, 0.34 + level * 0.06);

function gauss(rng: () => number): number {
  const u = Math.max(1e-9, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function sampleOffset(level: number, rng: () => number): number {
  return Math.round(botLag(level) + gauss(rng) * botSpread(level));
}

/** 박자 하나를 미리 계획하는 거리 (ms). */
const LOOKAHEAD = 700;

export function runBots(s: TugState, now: number, bots: Map<SeatIndex, number>, mem: BotMemory, rng: () => number): TugAction[] {
  if ((s.phase !== "pull" && s.phase !== "count") || bots.size === 0) return [];
  if (mem.pullAt !== s.pullAt) {
    mem.pullAt = s.pullAt;
    mem.nextBeat.clear();
    mem.plans = [];
  }
  for (const [seat, level] of bots) {
    if (seat >= s.playerCount) continue;
    let b = mem.nextBeat.get(seat) ?? 0;
    while (b < SET_BEATS && s.pullAt + beatAt(b) <= now + LOOKAHEAD) {
      if (rng() >= botSkip(level)) {
        const off = sampleOffset(level, rng);
        const half = (beatAt(b + 1) - beatAt(b)) / 2 - 5;
        const o = Math.max(-half, Math.min(half, off));
        const both = isHeaveBeat(b) && rng() < botTwoHands(level);
        mem.plans.push({ seat, beat: b, off: o, at: s.pullAt + beatAt(b) + o, both });
        if (rng() < botSlip(level)) mem.plans.push({ seat, beat: b, off: o + 60, at: s.pullAt + beatAt(b) + o + 60 });
      }
      b++;
    }
    mem.nextBeat.set(seat, b);
  }
  if (s.phase !== "pull") return [];
  const out: TugAction[] = [];
  const keep: BotMemory["plans"] = [];
  for (const p of mem.plans) {
    if (p.at <= now) out.push({ type: "pull", seat: p.seat, beat: p.beat, off: p.off, ...(p.both ? { both: true } : {}) });
    else keep.push(p);
  }
  mem.plans = keep;
  out.sort((x, y) => x.beat - y.beat);
  return out;
}
