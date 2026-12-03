import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { choChar, oneView, pendingSeats, solversOf, type Act, type EngineAction, type GameState, type Seat } from "./engine";
import { PUZZLES, VOCAB, categoryOf, diffCells, puzzlePool } from "./puzzles";

/**
 * 한끗 차이 봇 (boardGameRule/한끗차이 §8). 언제나 자기 좌석 보기(`oneView`)만 본다.
 *
 * 사람처럼 보이게 하는 두 장치:
 *  - **어휘**: 레벨이 낮을수록 아는 단어가 적다(Lv.1 55% ~ Lv.10 전부). 모르는 정답은 못 맞힌다.
 *  - **떠올리기**: 아는 단어도 처음부터 다 떠오르지 않는다. 스텝이 지날수록, 바뀐 칸을 알수록,
 *    (옛 귓속말 단서가 있으면) 떠오를 확률이 오른다(단어마다 고정된 문턱이라 한 번 떠오르면 계속 떠오름).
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
  /** 아직 바뀐 칸일 수 있는(짚어 볼 만한) 칸. */
  allowed: number[];
  /** 바뀐 칸을 전부 안다면 그 칸들, 아니면 null. */
  knownCells: number[] | null;
  /** 후보 단어와 그 단어가 바꾸는 칸들. */
  candidates: { word: string; cells: number[]; weight: number }[];
  confidence: number;
}

/** 지금 이 봇이 떠올린 후보와 확신도. */
export function botThink(v: GameState, seat: Seat, level: BotLevel): BotThought {
  const shown = v.puzzle.shown;
  const n = shown.length;
  const k = v.options.changes;
  const probed = v.probes[seat] ?? [];
  const hit = v.puzzle.cells; // 내가 짚어서 찾은 바뀐 칸(보기에 남아 있는 것)
  const misses = probed.filter((p) => !hit.includes(p));
  const open = Array.from({ length: n }, (_, i) => i).filter((i) => !probed.includes(i));
  // 남은 바뀐 칸 수만큼만 칸이 남았으면 그 칸들도 바뀐 칸이다.
  const knownCells = hit.length >= k ? [...hit] : open.length === k - hit.length ? [...hit, ...open].sort((a, b) => a - b) : null;
  const allowed = hit.length >= k ? [] : open;
  const hints = v.hints[seat] ?? [];
  const cat = hints.find((h) => h.kind === "cat")?.value ?? null;
  const cho = hints.find((h) => h.kind === "cho")?.value ?? null;

  // 남이 바뀐 칸을 찾은 뒤 외친 단어(틀렸어도)는 그 칸을 가리킨다.
  const posBoost = Array(n).fill(1);
  for (const { events } of v.log) {
    for (const e of events) {
      if (e.kind !== "guess" || e.seat === seat || !e.word || !(v.hits[e.seat] > 0)) continue;
      for (const p of diffCells(shown, e.word) ?? []) posBoost[p] += 2 / k;
    }
  }

  const located = knownCells !== null ? 1.8 : hit.length > 0 ? 1.35 : 1;
  const recall = Math.min(0.97, (0.04 + 0.04 * level) * (1 + 0.5 * (v.step - 1)) * located * (cat ? 1.5 : 1) * (cho ? 2.6 : 1) * (k > 1 ? 0.8 : 1));
  const candidates: BotThought["candidates"] = [];
  for (const { word, weight } of VOCAB) {
    if (word.length !== n || v.wrong.includes(word) || !knows(level, word)) continue;
    const cells = diffCells(shown, word);
    if (!cells || cells.length !== k) continue;
    if (cells.some((p) => misses.includes(p)) || hit.some((p) => !cells.includes(p))) continue;
    if (cho && cells.map((p) => choChar(word[p])).join("") !== cho) continue;
    const wc = categoryOf(word);
    if (cat && wc && wc !== cat) continue;
    if (hash("recall", seat, shown, word) > recall) continue;
    const boost = cells.reduce((x, p) => x * posBoost[p], 1);
    candidates.push({ word, cells, weight: weight * boost * (cat && !wc ? 0.35 : 1) });
  }
  candidates.sort((a, b) => b.weight - a.weight || (a.word < b.word ? -1 : 1));
  const sum = candidates.reduce((x, c) => x + c.weight, 0);
  const covered = new Set(candidates.flatMap((c) => c.cells));
  const emptyPos = allowed.filter((p) => !covered.has(p)).length;
  const confidence = candidates.length ? candidates[0].weight / (sum + (2 * emptyPos) / k + 1) : 0;
  return { allowed, knownCells, candidates, confidence };
}

function stepAct(v: GameState, seat: Seat, level: BotLevel, rng: () => number): Act {
  const think = botThink(v, seat, level);
  const top = think.candidates[0];
  const othersFound = solversOf(v).some((i) => i !== seat && v.found[i]);
  let threshold = 0.3 + 0.04 * level;
  if (othersFound && think.knownCells !== null) threshold -= 0.12; // 서둘러야 한다
  const lastStep = v.step >= v.maxSteps;

  if (top && (think.confidence >= threshold || lastStep)) return { kind: "guess", word: top.word };
  if (think.knownCells === null && !v.found[seat] && think.allowed.length > 0) {
    if (level <= 3) return { kind: "probe", pos: think.allowed[0] }; // 버릇: 왼쪽부터
    const mass = think.allowed.map((p) => think.candidates.filter((c) => c.cells.includes(p)).reduce((x, c) => x + c.weight, 0));
    const best = Math.max(...mass);
    const pick = best > 0 ? think.allowed[mass.indexOf(best)] : think.allowed[Math.floor(rng() * think.allowed.length)];
    return { kind: "probe", pos: pick };
  }
  // 더 짚을 칸이 없다: 웬만큼 확신하면 외치고, 아니면 이번 스텝은 생각만 한다(사람이 시간을 넘기는 것과 같음).
  if (top && think.confidence >= threshold * 0.6) return { kind: "guess", word: top.word };
  return { kind: "pass" };
}

/** 출제자 봇: 문제 은행에서 난이도에 맞는 문제를 고른다(중간 난이도가 출제자 점수에 유리). */
function composeAction(v: GameState, seat: Seat, rng: () => number): EngineAction {
  const pool = puzzlePool(v.options.difficulty, v.options.changes);
  const p = PUZZLES[pool[Math.floor(rng() * pool.length)]];
  const cells = diffCells(p.answer, p.shown) ?? [];
  return { type: "COMPOSE", seat, stage: v.stage, answer: p.answer, cells, syllables: cells.map((i) => p.shown[i]).join(""), category: p.category };
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel, rng: () => number = Math.random): EngineAction | null {
  const v = state.viewer === seat ? state : oneView(state, seat);
  if (!pendingSeats(v).includes(seat)) return null;
  if (v.phase === "reveal" || v.phase === "roundEnd") return { type: "READY", seat, stage: v.stage };
  if (v.phase === "compose") return composeAction(v, seat, rng);
  if (v.phase === "step") return { type: "ACT", seat, stage: v.stage, act: stepAct(v, seat, level, rng) };
  return null;
}
