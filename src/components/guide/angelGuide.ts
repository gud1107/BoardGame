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
/** How long a folded line (both corners crowded) waits behind the angel before it gives up. */
export const ANGEL_FOLDED_MS = 60_000;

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

/** Turn lines said this match and when the last one was said. */
export interface TurnClock {
  turn: number;
  lastTurnAt: number;
}

/**
 * A "my turn" signal → which turn-flow step to say (`step`), and the clock
 * once it has been said (`said`). While the player is reading an expanded
 * bubble nothing is said and nothing is counted: the 2-loop cap counts lines
 * actually heard, so a skipped turn only delays the next step, never drops it.
 */
export function turnLine(c: TurnClock, steps: number, now: number, reading: boolean): { step: number; said: TurnClock } | null {
  if (reading || !shouldSpeakTurn(c.turn, steps, now - c.lastTurnAt)) return null;
  return { step: c.turn % steps, said: { turn: c.turn + 1, lastTurnAt: now } };
}

/** Folded lines the player let expire (never opened) before the angel stops wiggling for the match. */
export const ANGEL_NUDGE_IGNORED_MAX = 2;

/* Wiggle timeline — keep in step with .angel-nudge in globals.css (30s delay, 6s cycles × 2, the shake at 84–96% of a cycle). */
const NUDGE_DELAY_MS = 30_000;
const NUDGE_CYCLE_MS = 6_000;
const NUDGE_CYCLES = 2;
/** First shake starts here; anything opened before it was noticed without the wiggle. */
const NUDGE_FIRST_SHAKE_MS = NUDGE_DELAY_MS + NUDGE_CYCLE_MS * 0.84;
/** A few seconds after the last shake to react; later opens came after the angel went still. */
const NUDGE_REACT_UNTIL_MS = NUDGE_DELAY_MS + NUDGE_CYCLE_MS * NUDGE_CYCLES + 6_000;

/** For a folded line: will the angel wiggle for it? (analytics detail of `fold_seen`) */
export type FoldKind = "nudge" | "quiet";
/** When a folded line was opened (analytics detail of `fold_open`): before the wiggle, during it, after it, or with the wiggle off. */
export type FoldOpenTiming = "early" | "nudged" | "late" | "quiet";

export function foldOpenTiming(msFolded: number, kind: FoldKind): FoldOpenTiming {
  if (kind === "quiet") return "quiet";
  if (msFolded < NUDGE_FIRST_SHAKE_MS) return "early";
  return msFolded < NUDGE_REACT_UNTIL_MS ? "nudged" : "late";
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
  /** Turn-flow steps never heard this match (match-end says one of them instead of a tip). */
  missed?: number[];
}

/**
 * Turn-flow steps the player never heard this match: the opening line reads
 * step 0, turn lines read steps 0,1,2… in order. A short match (one Love Letter
 * round), turns skipped while reading "더 보기", or a game with no turn signal
 * can end before the last ones.
 */
export function missedSteps(steps: number, turnSaid: number, startSaid: boolean): number[] {
  const heard = (i: number) => (i === 0 && startSaid) || i < turnSaid;
  return Array.from({ length: Math.max(0, steps) }, (_, i) => i).filter((i) => !heard(i));
}

/** What the angel says, split into its fixed lead-in and the rule text (the part that may be shortened). */
export function angelParts(
  event: AngelEvent,
  summary: RoomRulebookSummary,
  c: AngelCounters,
  shorts?: Readonly<Record<number, string>>,
): { lead: string; body: string } | null {
  const flow = summary.turnFlow;
  const rules = summary.specialRules;
  switch (event) {
    case "intro":
      return { lead: "반가워요! 이 게임을 옆에서 도와줄 천사예요 😇 🎯 이런 게임이에요: ", body: introSummary(summary.objective) };
    case "match-start":
      return flow[0] ? { lead: "판이 시작됐어요! 👉 먼저 이것부터: ", body: flow[0] } : null;
    case "my-turn": {
      if (!flow.length) return null;
      const i = c.turn % flow.length;
      return { lead: `내 차례예요! (${i + 1}/${flow.length}) `, body: flow[i] };
    }
    case "idle":
      return c.tip < rules.length ? { lead: "💡 알아두면 좋아요: ", body: rules[c.tip] } : null;
    case "match-end": {
      const tip = rules.length ? rules[c.plays % rules.length] : flow[flow.length - 1];
      const left = ANGEL_GRADUATE_AFTER - (c.plays + 1);
      const tail = left > 0 ? ` (${left}판 더 하면 졸업이에요 🎓)` : "";
      // A step never heard this match matters more than a tip: say it (short form when there is one).
      const missed = (c.missed ?? []).filter((i) => i >= 0 && i < flow.length);
      if (missed.length) {
        const i = missed[c.plays % missed.length];
        const rest = missed.length > 1 ? ` · 나머지 ${missed.length - 1}개는 📖 룰 전체에서` : "";
        return { lead: "수고했어요! 이번 판에 못 들은 단계예요 👉 ", body: `(${i + 1}/${flow.length}) ${shorts?.[i] ?? flow[i]}${rest}${tail}` };
      }
      return tip ? { lead: "수고했어요! 다음 판엔 이것도 노려 보세요: ", body: tip + tail } : { lead: "수고했어요!", body: tail };
    }
    case "graduate":
      return {
        lead: `벌써 ${ANGEL_GRADUATE_AFTER}판! `,
        body: "이제 혼자서도 충분해요 🎓 천사는 여기서 졸업할게요. 📖 룰 버튼에서 언제든 다시 부를 수 있어요.",
      };
  }
}

/** What the angel says, or null when it has nothing new (e.g. idle tips used up). */
export function angelLine(
  event: AngelEvent,
  summary: RoomRulebookSummary,
  c: AngelCounters,
  shorts?: Readonly<Record<number, string>>,
): string | null {
  const p = angelParts(event, summary, c, shorts);
  return p ? p.lead + p.body : null;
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

/**
 * The first match ended. A takeover bot finishing the seat (disconnect → bot) is
 * not a completion: it is logged apart as `first_takeover`, so the admin tab can
 * tell "finished it" from "dropped out and a bot finished it".
 */
export function firstMatchEnd(
  mark: string | null,
  botPlayed = false,
): { mark: string; cohort: AngelCohort; event: "first_complete" | "first_takeover" } | null {
  const m = mark?.match(/^started:(angel|declined|none)$/);
  return m ? { mark: "done", cohort: m[1] as AngelCohort, event: botPlayed ? "first_takeover" : "first_complete" } : null;
}

/* ── 자리 고르기: 판의 버튼·카드를 덜 가리는 쪽, 둘 다 붐비면 접어 두기 ───── */

/** Hit-test result for one spot: DOM controls and canvas points (canvas hit areas are invisible to the DOM). */
export interface SpotTargets {
  dom: number;
  canvas: number;
}

/** Both spots have at least this many DOM controls under them (out of 12 points) → start folded. */
export const ANGEL_CROWDED = 4;

/**
 * Bottom-left unless the top-left spot covers strictly less (canvas counts a
 * quarter: a 3D table is mostly scenery). When both spots sit on several real
 * buttons/cards, the bubble starts folded into the angel icon (a dot says
 * there is something to read; a tap opens it).
 */
export function pickPlacement(bottom: SpotTargets, top: SpotTargets): { at: "bottom" | "top"; folded: boolean } {
  const score = (t: SpotTargets) => t.dom + t.canvas / 4;
  return {
    at: score(top) < score(bottom) ? "top" : "bottom",
    folded: Math.min(bottom.dom, top.dom) >= ANGEL_CROWDED,
  };
}

/* ── 판 도중 말풍선은 짧게: 앞부분만, 나머지는 "더 보기" ─────────────────── */

/** Longest in-match rule text (after the lead-in) before the rest folds behind "더 보기" — about three bubble lines at 360px with the lead. */
export const COMPACT_MAX = 46;
const COMPACT_MIN = 16;
/** Break points and how much a clean clause break is worth over a bare space (in characters). */
const SEPARATORS: [string, number][] = [
  [" — ", 8],
  [" - ", 8],
  [": ", 6],
  [" · ", 5],
  [", ", 4],
  [" / ", 3],
  [" ", 0],
];

/** Brackets and quotes all closed: a cut never strands "(매수" or "“준비". */
export function isBalanced(s: string): boolean {
  const count = (re: RegExp) => s.match(re)?.length ?? 0;
  return count(/\(/g) === count(/\)/g) && count(/“/g) === count(/”/g) && count(/\[/g) === count(/\]/g) && count(/"/g) % 2 === 0;
}

/**
 * The head of a long line, cut at the last natural break (" — ", ": ", ", ",
 * " · ", a space) that fits `max` and leaves brackets closed. `more` = there
 * is a rest to show behind "더 보기".
 */
export function compactLine(text: string, max = COMPACT_MAX): { head: string; more: boolean } {
  if (text.length <= max) return { head: text, more: false };
  const clean = (h: string) => h.replace(/[\s,:;·—-]+$/, "").trim();
  // Longest head wins, with a few characters' credit for a clause break over a bare space.
  let best: { head: string; score: number } | null = null;
  for (const [sep, bonus] of SEPARATORS) {
    for (let i = text.indexOf(sep); i >= 0 && i <= max; i = text.indexOf(sep, i + 1)) {
      const head = clean(text.slice(0, i));
      if (head.length < COMPACT_MIN || head.length > max || !isBalanced(head)) continue;
      const score = head.length + bonus;
      if (!best || score > best.score) best = { head, score };
    }
  }
  if (best) return { head: best.head, more: true };
  // No clean break fits because of a long aside "(…)": try again without the asides (full text stays behind 더 보기).
  const plain = stripParens(text);
  if (plain !== text) return { head: compactLine(plain, max).head, more: true };
  // Still nothing: hard cut, then back off to before any bracket/quote left open.
  let head = clean(text.slice(0, max));
  while (!isBalanced(head)) {
    const open = Math.max(head.lastIndexOf("("), head.lastIndexOf("“"), head.lastIndexOf("["), head.lastIndexOf('"'));
    if (open <= 0) break;
    head = clean(head.slice(0, open));
  }
  return { head, more: true };
}

/** In-match events get the short form; the intro and the end-of-match lines are read at leisure. */
export function compactEvent(event: AngelEvent): boolean {
  return event === "match-start" || event === "my-turn" || event === "idle";
}

/** Which turn-flow step an in-match line reads (match-start = the first step), or -1 for other events. */
export function turnStep(event: AngelEvent, summary: RoomRulebookSummary, c: AngelCounters): number {
  const n = summary.turnFlow.length;
  if (!n) return -1;
  if (event === "match-start") return 0;
  if (event === "my-turn") return c.turn % n;
  return -1;
}

/**
 * The bubble's text: in-match lines show the lead-in plus a short form of the
 * rule; `full` is behind "더 보기". A turn step uses its hand-written short
 * line (`angelShortLines.ts`) when there is one — a machine cut can drop the
 * half that matters ("…포기" without what giving up does); other long lines
 * fall back to the clause-break head with "…".
 */
export function angelBubble(
  event: AngelEvent,
  summary: RoomRulebookSummary,
  c: AngelCounters,
  shorts?: Readonly<Record<number, string>>,
): { text: string; full: string } | null {
  const p = angelParts(event, summary, c, shorts);
  if (!p) return null;
  const full = p.lead + p.body;
  if (!compactEvent(event)) return { text: full, full };
  const short = shorts?.[turnStep(event, summary, c)];
  if (short && p.body.length > COMPACT_MAX) return { text: p.lead + short, full };
  const { head, more } = compactLine(p.body);
  return { text: more ? `${p.lead}${head}…` : full, full };
}
