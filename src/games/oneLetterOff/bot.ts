import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { MAX_HINTS, choChar, oneView, pendingSeats, solversOf, type Act, type EngineAction, type GameState, type Seat } from "./engine";
import { PUZZLES, VOCAB, categoryOf, diffIndex, puzzlePool } from "./puzzles";

/**
 * 한끗 차이 봇 (boardGameRule/한끗차이 §8). 언제나 자기 좌석 보기(`oneView`)만 본다.
 *
 * 사람처럼 보이게 하는 두 장치:
 *  - **어휘**: 레벨이 낮을수록 아는 단어가 적다(Lv.1 55% ~ Lv.10 전부). 모르는 정답은 못 맞힌다.
 *  - **떠올리기**: 아는 단어도 처음부터 다 떠오르지 않는다. 스텝이 지날수록, 바뀐 칸을 알수록,
 *    귓속말을 들을수록 떠오를 확률이 오른다(단어마다 고정된 문턱이라 한 번 떠오르면 계속 떠오름).
 * 초보 봇은 무작위가 아니라 버릇이 있다: 항상 왼쪽 칸부터 짚고, 후보가 보이면 성급히 외친다.
 */

function hash(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= 0x9e37;
  }
  return (h >>> 0) / 4294967296;
}

const knows = (level: number, word: string) => hash("vocab", word) < 0.5 + 0.05 * level;

export function botHasWork(s: GameState, seat: Seat): boolean {
  return pendingSeats(s).includes(seat);
}

export interface BotThought {
  allowed: number[];
  knownPos: number | null;
  candidates: { word: string; pos: number; weight: number }[];
  confidence: number;
}

/** 지금 이 봇이 떠올린 후보와 확신도. */
export function botThink(v: GameState, seat: Seat, level: BotLevel): BotThought {
  const shown = v.puzzle.shown;
  const n = shown.length;
  const probed = v.probes[seat] ?? [];
  let allowed = v.puzzle.pos >= 0 ? [v.puzzle.pos] : Array.from({ length: n }, (_, i) => i).filter((i) => !probed.includes(i));
  if (allowed.length === 0) allowed = Array.from({ length: n }, (_, i) => i);
  const knownPos = allowed.length === 1 ? allowed[0] : null;
  const hints = v.hints[seat] ?? [];
  const cat = hints.find((h) => h.kind === "cat")?.value ?? null;
  const cho = hints.find((h) => h.kind === "cho")?.value ?? null;

  // 남이 바뀐 칸을 찾은 뒤 외친 단어(틀렸어도)는 그 칸을 가리킨다.
  const posBoost = Array(n).fill(1);
  for (const { events } of v.log) {
    for (const e of events) {
      if (e.kind !== "guess" || e.seat === seat || !e.word || !v.found[e.seat]) continue;
      const p = diffIndex(shown, e.word);
      if (p >= 0) posBoost[p] += 2;
    }
  }

  const recall = Math.min(0.97, (0.04 + 0.04 * level) * (1 + 0.5 * (v.step - 1)) * (knownPos !== null ? 1.8 : 1) * (cat ? 1.5 : 1) * (cho ? 2.6 : 1));
  const candidates: BotThought["candidates"] = [];
  for (const { word, weight } of VOCAB) {
    if (word.length !== n || v.wrong.includes(word) || !knows(level, word)) continue;
    const p = diffIndex(shown, word);
    if (p < 0 || !allowed.includes(p)) continue;
    if (cho && choChar(word[p]) !== cho) continue;
    const wc = categoryOf(word);
    if (cat && wc && wc !== cat) continue;
    if (hash("recall", seat, shown, word) > recall) continue;
    candidates.push({ word, pos: p, weight: weight * posBoost[p] * (cat && !wc ? 0.35 : 1) });
  }
  candidates.sort((a, b) => b.weight - a.weight || (a.word < b.word ? -1 : 1));
  const sum = candidates.reduce((x, c) => x + c.weight, 0);
  const coveredPos = new Set(candidates.map((c) => c.pos));
  const emptyPos = allowed.filter((p) => !coveredPos.has(p)).length;
  const confidence = candidates.length ? candidates[0].weight / (sum + 2 * emptyPos + 1) : 0;
  return { allowed, knownPos, candidates, confidence };
}

function stepAct(v: GameState, seat: Seat, level: BotLevel, rng: () => number): Act {
  const think = botThink(v, seat, level);
  const top = think.candidates[0];
  const othersFound = solversOf(v).some((i) => i !== seat && v.found[i]);
  let threshold = 0.3 + 0.04 * level;
  if (othersFound && think.knownPos !== null) threshold -= 0.12; // 서둘러야 한다
  const lastStep = v.step >= v.maxSteps;

  if (top && (think.confidence >= threshold || lastStep)) return { kind: "guess", word: top.word };
  if (think.knownPos === null && !v.found[seat]) {
    if (level <= 3) return { kind: "probe", pos: think.allowed[0] }; // 버릇: 왼쪽부터
    const mass = think.allowed.map((p) => think.candidates.filter((c) => c.pos === p).reduce((x, c) => x + c.weight, 0));
    const best = Math.max(...mass);
    const pick = best > 0 ? think.allowed[mass.indexOf(best)] : think.allowed[Math.floor(rng() * think.allowed.length)];
    return { kind: "probe", pos: pick };
  }
  if (v.hintsUsed[seat] < MAX_HINTS) return { kind: "hint" };
  if (top) return { kind: "guess", word: top.word };
  return { kind: "pass" };
}

/** 출제자 봇: 문제 은행에서 난이도에 맞는 문제를 고른다(중간 난이도가 출제자 점수에 유리). */
function composeAction(v: GameState, seat: Seat, rng: () => number): EngineAction {
  const pool = puzzlePool(v.options.difficulty);
  const p = PUZZLES[pool[Math.floor(rng() * pool.length)]];
  const pos = diffIndex(p.answer, p.shown);
  return { type: "COMPOSE", seat, stage: v.stage, answer: p.answer, pos, syllable: p.shown[pos], category: p.category };
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel, rng: () => number = Math.random): EngineAction | null {
  const v = state.viewer === seat ? state : oneView(state, seat);
  if (!pendingSeats(v).includes(seat)) return null;
  if (v.phase === "reveal" || v.phase === "roundEnd") return { type: "READY", seat, stage: v.stage };
  if (v.phase === "compose") return composeAction(v, seat, rng);
  if (v.phase === "step") return { type: "ACT", seat, stage: v.stage, act: stepAct(v, seat, level, rng) };
  return null;
}
