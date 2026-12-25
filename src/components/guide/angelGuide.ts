import type { RoomRulebookSummary } from "@/constants/roomRulebookSummaries";

/**
 * 😇 천사 도우미 — pure rules (what to say, when to stay quiet, when to graduate).
 * The component (`FirstPlayAngel.tsx`) only wires these to page signals.
 *
 * Safety by construction (the "미리 막아야 할 함정" list):
 * - Hidden info / cheating: every line comes from the public 30초 룰 summary.
 *   Nothing reads the game state, so the angel can never leak a hand, a role
 *   or a "best move".
 * - Fairness / meta-gaming: the angel lives only on this device. Nothing is
 *   sent to the room, so other players can't tell who is a beginner (no
 *   "target the newbie" in Mafia-style games).
 * - Realtime games: silent while the match is live — speaks only before the
 *   start and after the end.
 * - Turn timers: bubbles are never modal (no answer needed, the board stays
 *   clickable) and fade on their own.
 * - Fatigue: per match, turn lines stop after two loops of the turn flow and
 *   keep a minimum gap; each idle tip is used once; after
 *   `ANGEL_GRADUATE_AFTER` finished matches the angel graduates by itself.
 */

export type AngelMode = "on" | "off" | "graduated";

export interface AngelState {
  /** undefined = never asked on this device. */
  mode?: AngelMode;
  /** Matches finished with the angel on. */
  plays: number;
}

export const ANGEL_GRADUATE_AFTER = 3;
/** No input for this long during a live turn-based match → one tip. */
export const ANGEL_IDLE_MS = 30_000;
/** Minimum gap between two "내 차례예요" lines. */
export const ANGEL_TURN_GAP_MS = 15_000;
/** Turn lines per match = this many loops through `turnFlow`. */
export const ANGEL_TURN_LOOPS = 2;

export const angelKey = (gameId: string) => `angel-guide:${gameId}`;

export function parseAngelState(raw: string | null | undefined): AngelState {
  if (!raw) return { plays: 0 };
  try {
    const v = JSON.parse(raw) as Partial<AngelState>;
    const mode = v.mode === "on" || v.mode === "off" || v.mode === "graduated" ? v.mode : undefined;
    const plays = typeof v.plays === "number" && Number.isFinite(v.plays) && v.plays > 0 ? Math.floor(v.plays) : 0;
    return { mode, plays };
  } catch {
    return { plays: 0 };
  }
}

/** A finished match with the angel on. Graduates (mode → "graduated") on the Nth. */
export function afterMatchEnd(s: AngelState): { state: AngelState; graduated: boolean } {
  if (s.mode !== "on") return { state: s, graduated: false };
  const plays = s.plays + 1;
  if (plays >= ANGEL_GRADUATE_AFTER) return { state: { mode: "graduated", plays }, graduated: true };
  return { state: { mode: "on", plays }, graduated: false };
}

/** Turning the angel back on by hand restarts the graduation count. */
export function turnAngelOn(): AngelState {
  return { mode: "on", plays: 0 };
}

export type AngelEvent = "intro" | "match-start" | "my-turn" | "idle" | "match-end" | "graduate";

/** Realtime games: quiet while the match is live (a bubble mid-action only gets in the way). */
export function angelQuiet(event: AngelEvent, opts: { realtime: boolean; live: boolean }): boolean {
  if (!opts.realtime || !opts.live) return false;
  return event === "my-turn" || event === "idle" || event === "match-start";
}

/** Should this "my turn" get a line? `spoken` = turn lines already said this match. */
export function shouldSpeakTurn(spoken: number, steps: number, msSinceLast: number): boolean {
  if (steps <= 0) return false;
  if (spoken >= steps * ANGEL_TURN_LOOPS) return false;
  return spoken === 0 || msSinceLast >= ANGEL_TURN_GAP_MS;
}

/** Shorter than this ("1:1 오목.") says nothing on its own. */
const SHORT_SENTENCE = 20;
/** Longest intro summary: about four lines in a 360px bubble. */
export const INTRO_MAX = 90;
/** Words that say how to win — many objectives open with the genre ("1~8인 관찰 공포 게임.") instead. */
const GOAL_RE = /승리|이기|이겨|우승|1등|목표|살아남|버티|탈출|성공|클리어|점수|모아|모으|가장 먼저|맞히/;

/** Sentence breaks need a following space ("3.5점"·"Lv.1" stay whole) and never fall inside quotes (“준비! 탕!”). */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const piece of text.trim().split(/(?<=[.!?])\s+/)) {
    const prev = out[out.length - 1];
    const openQuote = prev !== undefined && ((prev.match(/“/g)?.length ?? 0) > (prev.match(/”/g)?.length ?? 0) || (prev.match(/"/g)?.length ?? 0) % 2 === 1);
    if (openQuote) out[out.length - 1] = `${prev} ${piece}`;
    else out.push(piece);
  }
  return out;
}

const stripParens = (s: string) => s.replace(/\s*\([^()]*\)/g, "").replace(/\s{2,}/g, " ");

/**
 * The intro's one-breath summary of the objective: sentences from the start
 * until one says how to win, without passing `INTRO_MAX` (the full text is one
 * tap away on 📖). Over the limit, parenthetical asides are dropped first.
 */
export function introSummary(text: string): string {
  const sentences = splitSentences(text);
  let out = sentences[0] ?? "";
  for (let i = 1; i < sentences.length; i++) {
    if (out.length >= SHORT_SENTENCE && GOAL_RE.test(out)) break;
    const next = `${out} ${sentences[i]}`;
    if (stripParens(next).length > INTRO_MAX) break;
    out = next;
  }
  return out.length > INTRO_MAX ? stripParens(out) : out;
}

export interface AngelCounters {
  /** Turn lines said this match. */
  turn: number;
  /** Idle tips used this match. */
  tip: number;
  /** Matches finished before this one (picks the end tip). */
  plays: number;
}

/** What the angel says, or null when it has nothing new (e.g. idle tips used up). */
export function angelLine(event: AngelEvent, summary: RoomRulebookSummary, c: AngelCounters): string | null {
  const flow = summary.turnFlow;
  const rules = summary.specialRules;
  switch (event) {
    case "intro":
      return `반가워요! 이 게임을 옆에서 도와줄 천사예요 😇 🎯 이런 게임이에요: ${introSummary(summary.objective)}`;
    case "match-start":
      return flow[0] ? `판이 시작됐어요! 👉 먼저 이것부터: ${flow[0]}` : null;
    case "my-turn": {
      if (!flow.length) return null;
      const i = c.turn % flow.length;
      return `내 차례예요! (${i + 1}/${flow.length}) ${flow[i]}`;
    }
    case "idle":
      return c.tip < rules.length ? `💡 알아두면 좋아요: ${rules[c.tip]}` : null;
    case "match-end": {
      const tip = rules.length ? rules[c.plays % rules.length] : flow[flow.length - 1];
      const left = ANGEL_GRADUATE_AFTER - (c.plays + 1);
      const tail = left > 0 ? ` (${left}판 더 하면 졸업이에요 🎓)` : "";
      return tip ? `수고했어요! 다음 판엔 이것도 노려 보세요: ${tip}${tail}` : `수고했어요!${tail}`;
    }
    case "graduate":
      return `벌써 ${ANGEL_GRADUATE_AFTER}판! 이제 혼자서도 충분해요 🎓 천사는 여기서 졸업할게요. 📖 룰 버튼에서 언제든 다시 부를 수 있어요.`;
  }
}

/** Reading time: long enough for the line, never so long it lingers over the board. */
export function bubbleMs(text: string): number {
  return Math.min(11_000, Math.max(5_000, 3_000 + text.length * 70));
}

/* ── 효과 측정: 첫 판 끝까지 한 비율, 천사 켬 vs 안 켬 ──────────────────── */

/** Who the first match counts for: angel on, said "괜찮아요", or never answered. */
export type AngelCohort = "angel" | "declined" | "none";

export function cohortFor(mode: AngelMode | undefined): AngelCohort {
  if (mode === "on" || mode === "graduated") return "angel";
  if (mode === "off") return "declined";
  return "none";
}

/**
 * Per-game first-match mark in localStorage (`angel-first:<gameId>`):
 * "skip" (not new to this game when first seen) · "pending" (new, no match yet)
 * · "started:<cohort>" (first match began) · "done" (first match finished).
 * Only the first match is measured; an abandoned one stays "started".
 */
export const angelFirstKey = (gameId: string) => `angel-first:${gameId}`;

/** First sight of the game page on this device: new to the game = no 👋 card seen and never asked. */
export function initialFirstMark(existing: string | null, fresh: boolean): string {
  return existing ?? (fresh ? "pending" : "skip");
}

export function firstMatchStart(mark: string | null, mode: AngelMode | undefined): { mark: string; cohort: AngelCohort } | null {
  if (mark !== "pending") return null;
  const cohort = cohortFor(mode);
  return { mark: `started:${cohort}`, cohort };
}

export function firstMatchEnd(mark: string | null): { mark: string; cohort: AngelCohort } | null {
  const m = mark?.match(/^started:(angel|declined|none)$/);
  return m ? { mark: "done", cohort: m[1] as AngelCohort } : null;
}

/** Bottom-left unless the top-left spot covers strictly fewer pressable things (ties stay at the bottom). */
export function pickPlacement(bottomTargets: number, topTargets: number): "bottom" | "top" {
  return topTargets < bottomTargets ? "top" : "bottom";
}
