import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { CARDS, MONKEY } from "./data";
import { bellReason, canFlipNow, fruitTotals, isOut, tops, type BellAction, type BellState, type SeatIndex } from "./engine";

/**
 * 과일 종 땡! AI (룰북 §8). 봇은 테이블에 펼쳐진 카드만 본다 — 엎은 더미 순서는 보지 않는다.
 * 종칠 조건은 늘 "보이는" 정보라서, 실력 차이는 **알아차리는 시간**과 **헛손질**로만 낸다.
 *
 * - 알아차리는 시간: 로그정규분포. 중앙값 Lv.1 ≈ 1.4초 → Lv.10 ≈ 0.56초, 흔들림 σ 0.5 (보통 사람 0.8초 안팎).
 * - 헛손질: 한 과일이 4나 6개일 때(아깝게 5가 아닐 때) 레벨별 확률로 잘못 친다. Lv.1 16% → Lv.10 1%.
 * - 뒤집기: 내 차례가 오면 0.55~1.1초 뒤 (사람 손 속도). 레벨과 무관.
 */

interface Plan {
  seq: number;
  /** 종을 칠 방장 시각 (치지 않으면 Infinity) */
  ringAt: number;
}

export interface BotMemory {
  plans: Map<SeatIndex, Plan>;
  flips: Map<SeatIndex, { turnAt: number; at: number }>;
}

export function createBotMemory(): BotMemory {
  return { plans: new Map(), flips: new Map() };
}

const clampLv = (level: number) => Math.max(1, Math.min(10, level));

export function botMedianReact(level: number): number {
  return Math.round(1400 * Math.pow(560 / 1400, (clampLv(level) - 1) / 9));
}
export function botMistakeRate(level: number): number {
  return Math.max(0.01, 0.16 - (clampLv(level) - 1) * (0.15 / 9));
}
const SIGMA = 0.5;

function gauss(rng: () => number): number {
  const u = Math.max(1e-9, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function sampleReact(level: number, rng: () => number): number {
  return Math.round(Math.max(280, Math.min(5000, botMedianReact(level) * Math.exp(gauss(rng) * SIGMA))));
}

/** 아깝게 5가 아닌 테이블 — 헛손질이 나올 수 있는 모양. */
export function nearMiss(t: readonly (number | null)[]): boolean {
  if (t.some((c) => c !== null && CARDS[c].fruit === MONKEY)) return false;
  return fruitTotals(t).some((v) => v === 4 || v === 6);
}

/**
 * 이번 틱에 봇들이 할 행동. `bots`: 자리 → 레벨. 호스트만 부르고, 돌려준 행동을 사람 입력과 똑같이 applyAction에 넣는다.
 * 같은 테이블(seq)에서 한 봇은 종을 한 번만 노린다.
 */
export function runBots(s: BellState, now: number, bots: Map<SeatIndex, BotLevel | number>, mem: BotMemory, rng: () => number): BellAction[] {
  if (s.phase !== "play" || bots.size === 0) return [];
  const out: BellAction[] = [];
  const table = tops(s);
  const ring = bellReason(table) !== null;
  const near = !ring && nearMiss(table);
  for (const [seat, level] of bots) {
    if (seat >= s.playerCount || isOut(s, seat)) continue;
    // 종
    let plan = mem.plans.get(seat);
    if (!plan || plan.seq !== s.seq) {
      let ringAt = Infinity;
      if (ring) ringAt = s.changedAt + sampleReact(level, rng);
      else if (near && rng() < botMistakeRate(level)) ringAt = s.changedAt + Math.round(sampleReact(level, rng) * 0.9);
      plan = { seq: s.seq, ringAt };
      mem.plans.set(seat, plan);
    }
    if (now >= plan.ringAt && s.lockUntil[seat] <= now && !s.pending.some((p) => p.seat === seat)) {
      plan.ringAt = Infinity;
      out.push({ type: "ring", seat, seq: s.seq, rt: now - s.changedAt });
      continue;
    }
    // 뒤집기
    if (s.turn === seat) {
      let f = mem.flips.get(seat);
      if (!f || f.turnAt !== s.turnAt) {
        f = { turnAt: s.turnAt, at: s.turnAt + 550 + Math.round(rng() * 550) };
        mem.flips.set(seat, f);
      }
      // 종칠 조건이 보이면 (알아차렸다면) 뒤집지 않고 종을 기다린다.
      const waiting = plan.ringAt !== Infinity;
      if (!waiting && now >= f.at && canFlipNow(s, seat, now)) {
        f.at = Infinity;
        out.push({ type: "flip", seat });
      }
    }
  }
  return out;
}
