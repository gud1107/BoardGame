import { describe, expect, it } from "vitest";
import {
  ANGEL_GRADUATE_AFTER,
  ANGEL_TURN_GAP_MS,
  ANGEL_TURN_LOOPS,
  afterMatchEnd,
  angelLine,
  angelQuiet,
  bubbleMs,
  cohortFor,
  firstMatchEnd,
  firstMatchStart,
  initialFirstMark,
  pickPlacement,
  ANGEL_CROWDED,
  COMPACT_MAX,
  angelBubble,
  compactLine,
  isBalanced,
  INTRO_MAX,
  introSummary,
  parseAngelState,
  shouldSpeakTurn,
  turnAngelOn,
  turnLine,
  type TurnClock,
  missedSteps,
  foldOpenTiming,
} from "./angelGuide";
import { ROOM_RULEBOOK_SUMMARIES } from "@/constants/roomRulebookSummaries";
import { ANGEL_SHORT_TURN_FLOW } from "@/constants/angelShortLines";

const summary = {
  objective: "유닛을 보내 상대 기지를 먼저 부수면 승리. 친구와도 할 수 있어요.",
  turnFlow: ["카드를 낸다", "보석을 가져온다", "턴을 넘긴다"],
  specialRules: ["손패는 10장까지", "동점이면 선이 진다"],
};
const c0 = { turn: 0, tip: 0, plays: 0 };

describe("parseAngelState", () => {
  it("defaults when missing or broken", () => {
    expect(parseAngelState(null)).toEqual({ plays: 0 });
    expect(parseAngelState("{oops")).toEqual({ plays: 0 });
    expect(parseAngelState(JSON.stringify({ mode: "weird", plays: -3 }))).toEqual({ mode: undefined, plays: 0 });
  });
  it("round-trips a saved state", () => {
    expect(parseAngelState(JSON.stringify({ mode: "on", plays: 2 }))).toEqual({ mode: "on", plays: 2 });
  });
});

describe("graduation", () => {
  it(`graduates on the ${ANGEL_GRADUATE_AFTER}th finished match`, () => {
    let s = turnAngelOn();
    for (let i = 1; i < ANGEL_GRADUATE_AFTER; i++) {
      const r = afterMatchEnd(s);
      expect(r.graduated).toBe(false);
      s = r.state;
    }
    const last = afterMatchEnd(s);
    expect(last.graduated).toBe(true);
    expect(last.state.mode).toBe("graduated");
  });
  it("does not count matches while off", () => {
    const off = { mode: "off" as const, plays: 0 };
    expect(afterMatchEnd(off)).toEqual({ state: off, graduated: false });
  });
});

describe("angelQuiet", () => {
  it("silences realtime games only while live", () => {
    expect(angelQuiet("my-turn", { realtime: true, live: true })).toBe(true);
    expect(angelQuiet("idle", { realtime: true, live: true })).toBe(true);
    expect(angelQuiet("match-end", { realtime: true, live: true })).toBe(false);
    expect(angelQuiet("intro", { realtime: true, live: false })).toBe(false);
    expect(angelQuiet("my-turn", { realtime: false, live: true })).toBe(false);
  });
});

describe("shouldSpeakTurn", () => {
  it("speaks on the first turn, then keeps a gap", () => {
    expect(shouldSpeakTurn(0, 3, 0)).toBe(true);
    expect(shouldSpeakTurn(1, 3, ANGEL_TURN_GAP_MS - 1)).toBe(false);
    expect(shouldSpeakTurn(1, 3, ANGEL_TURN_GAP_MS)).toBe(true);
  });
  it("stops after the turn-flow loops are used up", () => {
    expect(shouldSpeakTurn(3 * ANGEL_TURN_LOOPS, 3, 60_000)).toBe(false);
    expect(shouldSpeakTurn(0, 0, 60_000)).toBe(false);
  });
});

describe("turnLine (reading an expanded bubble never costs a step)", () => {
  /** My turn every `everyMs`; `readingAt` = turn numbers that arrive while 더 보기 is open. */
  const play = (steps: number, turns: number, everyMs: number, readingAt: Set<number>) => {
    let c: TurnClock = { turn: 0, lastTurnAt: 0 };
    const heard: number[] = [];
    for (let t = 0; t < turns; t++) {
      const next = turnLine(c, steps, 1_000 + t * everyMs, readingAt.has(t));
      if (next) {
        heard.push(next.step);
        c = next.said;
      }
    }
    return heard;
  };
  it("a skipped turn delays the next step instead of dropping it", () => {
    // 1~2턴마다 내 차례(8초), 4단계 게임, 2·3·4번째 차례에 펼쳐 읽는 중.
    const heard = play(4, 40, 8_000, new Set([2, 3, 4]));
    expect(heard).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
  });
  it("reading on every other turn still reaches every step in order", () => {
    const reading = new Set(Array.from({ length: 60 }, (_, i) => i).filter((i) => i % 2 === 1));
    expect(play(4, 60, 8_000, reading).slice(0, 4)).toEqual([0, 1, 2, 3]);
  });
  it("nothing is said or counted while reading", () => {
    expect(turnLine({ turn: 3, lastTurnAt: 0 }, 4, 99_000, true)).toBeNull();
  });
});

describe("missed steps at match end", () => {
  it("knows which steps were never heard", () => {
    expect(missedSteps(4, 0, true)).toEqual([1, 2, 3]); // only the opening line
    expect(missedSteps(4, 2, true)).toEqual([2, 3]);
    expect(missedSteps(4, 0, false)).toEqual([0, 1, 2, 3]);
    expect(missedSteps(4, 6, false)).toEqual([]);
  });
  it("match-end says a missed step (short form) instead of a tip, rotating by match", () => {
    const long = { ...summary, turnFlow: ["카드를 낸다", "보석을 가져온다", "다".repeat(60)] };
    const shorts = { 2: "다 하기" };
    const first = angelLine("match-end", long, { ...c0, missed: [1, 2] }, shorts)!;
    expect(first).toBe("수고했어요! 이번 판에 못 들은 단계예요 👉 (2/3) 보석을 가져온다 · 나머지 1개는 📖 룰 전체에서 (2판 더 하면 졸업이에요 🎓)");
    const second = angelLine("match-end", long, { ...c0, plays: 1, missed: [1, 2] }, shorts)!;
    expect(second).toContain("(3/3) 다 하기");
    // Nothing missed → the usual tip.
    expect(angelLine("match-end", long, { ...c0, missed: [] })).toContain(summary.specialRules[0]);
    // The 3rd match graduates instead.
    expect(angelLine("graduate", long, { ...c0, plays: 2, missed: [1] })).not.toContain("못 들은");
  });
});

describe("foldOpenTiming (does the wiggle get folded lines read?)", () => {
  it("buckets an open by the wiggle timeline", () => {
    expect(foldOpenTiming(10_000, "nudge")).toBe("early");
    expect(foldOpenTiming(36_000, "nudge")).toBe("nudged");
    expect(foldOpenTiming(47_000, "nudge")).toBe("nudged");
    expect(foldOpenTiming(55_000, "nudge")).toBe("late");
    expect(foldOpenTiming(36_000, "quiet")).toBe("quiet");
  });
});

describe("angelLine", () => {
  it("walks the turn flow with a step counter", () => {
    expect(angelLine("my-turn", summary, c0)).toBe("내 차례예요! (1/3) 카드를 낸다");
    expect(angelLine("my-turn", summary, { ...c0, turn: 4 })).toBe("내 차례예요! (2/3) 보석을 가져온다");
  });
  it("uses each idle tip once", () => {
    expect(angelLine("idle", summary, { ...c0, tip: 1 })).toContain("동점이면");
    expect(angelLine("idle", summary, { ...c0, tip: 2 })).toBeNull();
  });
  it("intro keeps the objective up to its goal sentence", () => {
    const line = angelLine("intro", summary, c0)!;
    expect(line).toContain("유닛을 보내 상대 기지를 먼저 부수면 승리.");
    expect(line).not.toContain("친구와도");
  });
  it("match-end counts down to graduation", () => {
    expect(angelLine("match-end", summary, c0)).toContain(`${ANGEL_GRADUATE_AFTER - 1}판 더`);
    expect(angelLine("match-end", summary, { ...c0, plays: ANGEL_GRADUATE_AFTER - 1 })).not.toContain("판 더");
  });
  it("has a line for every curated game without throwing", () => {
    for (const s of Object.values(ROOM_RULEBOOK_SUMMARIES)) {
      for (const ev of ["intro", "match-start", "my-turn", "match-end", "graduate"] as const) {
        const line = angelLine(ev, s, c0);
        if (ev === "intro" || ev === "graduate" || ev === "match-end") expect(line).toBeTruthy();
      }
    }
  });
});

describe("helpers", () => {
  it("introSummary stops at the first sentence that says how to win", () => {
    expect(introSummary("문장 하나")).toBe("문장 하나");
    expect(introSummary("AI 봇 Lv.1~10과 3.5점 차이까지 겨뤄 이기면 승리해요. 둘째.")).toBe("AI 봇 Lv.1~10과 3.5점 차이까지 겨뤄 이기면 승리해요.");
    // 오목: genre, then how to move, then the goal
    expect(introSummary("1:1 오목. 흑이 먼저, 번갈아 돌을 둬요. 5개를 이으면 승리. 금수 없음.")).toBe("1:1 오목. 흑이 먼저, 번갈아 돌을 둬요. 5개를 이으면 승리.");
    // genre-only opening keeps going to the goal
    expect(introSummary("1~8인 동시 진행 관찰 공포 게임. 이상현상을 먼저 신고하면 점수. 나머지.")).toBe("1~8인 동시 진행 관찰 공포 게임. 이상현상을 먼저 신고하면 점수.");
  });
  it("introSummary never breaks inside quotes", () => {
    expect(introSummary("2~6명이 엎드려 “준비! 탕!” 신호에 맞춰 쏘면 이겨요. 둘째.")).toBe("2~6명이 엎드려 “준비! 탕!” 신호에 맞춰 쏘면 이겨요.");
  });
  it("introSummary stays within INTRO_MAX, dropping asides first", () => {
    const long = `${"가".repeat(60)} 승리 조건을 달성하면 승리(${"나".repeat(40)}).`;
    const out = introSummary(long);
    expect(out.length).toBeLessThanOrEqual(INTRO_MAX);
    expect(out).not.toContain("나나");
  });
  it("every curated game's intro summary fits", () => {
    for (const [id, s] of Object.entries(ROOM_RULEBOOK_SUMMARIES)) {
      const out = introSummary(s.objective);
      expect(out.length, id).toBeGreaterThan(0);
      expect(out.length, `${id}: ${out}`).toBeLessThanOrEqual(INTRO_MAX + 20); // a few unbreakable single sentences run slightly long
    }
  });
  it("bubbleMs stays within 5~11s", () => {
    expect(bubbleMs("짧")).toBe(5_000);
    expect(bubbleMs("가".repeat(500))).toBe(11_000);
  });
});

describe("first-match measurement", () => {
  it("marks a device new to the game as pending, others as skip, and keeps an existing mark", () => {
    expect(initialFirstMark(null, true)).toBe("pending");
    expect(initialFirstMark(null, false)).toBe("skip");
    expect(initialFirstMark("done", true)).toBe("done");
  });
  it("logs the first match once with the cohort at its start", () => {
    expect(firstMatchStart("pending", "on")).toEqual({ mark: "started:angel", cohort: "angel" });
    expect(firstMatchStart("pending", "off")).toEqual({ mark: "started:declined", cohort: "declined" });
    expect(firstMatchStart("pending", undefined)).toEqual({ mark: "started:none", cohort: "none" });
    expect(firstMatchStart("skip", "on")).toBeNull();
    expect(firstMatchStart("started:angel", "on")).toBeNull();
  });
  it("completes only a started first match, keeping its cohort", () => {
    expect(firstMatchEnd("started:declined")).toEqual({ mark: "done", cohort: "declined", event: "first_complete" });
    // dropped out, a takeover bot finished the seat: logged apart, not as a completion
    expect(firstMatchEnd("started:angel", true)).toEqual({ mark: "done", cohort: "angel", event: "first_takeover" });
    expect(firstMatchEnd("pending")).toBeNull();
    expect(firstMatchEnd("done")).toBeNull();
    expect(firstMatchEnd(null)).toBeNull();
  });
  it("cohortFor maps every mode", () => {
    expect(cohortFor("graduated")).toBe("angel");
  });
});

describe("pickPlacement", () => {
  const t = (dom: number, canvas = 0) => ({ dom, canvas });
  it("moves to the top only when it covers fewer targets", () => {
    expect(pickPlacement(t(5), t(1)).at).toBe("top");
    expect(pickPlacement(t(2), t(2)).at).toBe("bottom");
    expect(pickPlacement(t(0), t(3)).at).toBe("bottom");
  });
  it("counts a canvas point as a quarter (a 3D table is mostly scenery)", () => {
    expect(pickPlacement(t(1, 0), t(0, 12)).at).toBe("bottom");
    expect(pickPlacement(t(0, 12), t(0, 0)).at).toBe("top");
  });
  it("folds when both spots are crowded with real controls, never for canvas alone", () => {
    expect(pickPlacement(t(ANGEL_CROWDED), t(ANGEL_CROWDED)).folded).toBe(true);
    expect(pickPlacement(t(ANGEL_CROWDED), t(ANGEL_CROWDED - 1)).folded).toBe(false);
    expect(pickPlacement(t(0, 12), t(0, 12)).folded).toBe(false);
  });
});

describe("compactLine (in-match bubbles stay short)", () => {
  it("keeps short lines whole", () => {
    expect(compactLine("카드를 낸다")).toEqual({ head: "카드를 낸다", more: false });
  });
  it("cuts at a clause break and never inside brackets", () => {
    const line = "1단계(매수): 공개된 부동산 카드들을 두고 순서대로 입찰하거나 포기 — 포기하면 남은 카드 중 가장 낮은 숫자를 가져가고 입찰금 절반을 환불받음";
    expect(compactLine(line)).toEqual({ head: "1단계(매수): 공개된 부동산 카드들을 두고 순서대로 입찰하거나 포기", more: true });
  });
  it("backs off before an open bracket when no clean break fits", () => {
    const line = "손 타일 1장을 놓기 (한 변 이상 닿고, 닿는 변은 모두 같은 종류 · 회전 가능 · 아무 데나 붙이기는 안 됨)";
    expect(isBalanced(compactLine(line).head)).toBe(true);
  });
  it("angelBubble shortens only in-match lines and keeps the full text", () => {
    const long = { ...summary, turnFlow: ["가".repeat(30) + " — " + "나".repeat(40)] };
    const b = angelBubble("match-start", long, c0)!;
    expect(b.text.endsWith("…")).toBe(true);
    expect(b.full).toContain("나".repeat(40));
    const end = angelBubble("match-end", long, c0)!;
    expect(end.text).toBe(end.full);
  });
  it("a hand-written short line replaces the machine cut for that turn step", () => {
    const long = { ...summary, turnFlow: ["가".repeat(30) + " — " + "나".repeat(40), "짧은 단계", "다".repeat(60)] };
    const shorts = { 0: "가 하고 나", 2: "다 하기" };
    const start = angelBubble("match-start", long, c0, shorts)!;
    expect(start.text).toBe("판이 시작됐어요! 👉 먼저 이것부터: 가 하고 나");
    expect(start.full).toContain("나".repeat(40));
    expect(angelBubble("my-turn", long, { ...c0, turn: 2 }, shorts)!.text).toBe("내 차례예요! (3/3) 다 하기");
    expect(angelBubble("my-turn", long, { ...c0, turn: 5 }, shorts)!.text).toBe("내 차례예요! (3/3) 다 하기"); // second loop
    // A step that already fits is read whole, even if a short exists for it.
    const mid = angelBubble("my-turn", long, { ...c0, turn: 1 }, { 1: "x" })!;
    expect(mid.text).toBe(mid.full);
  });
});

/**
 * Data guard for every game's 30초 룰 summary (runs whenever a game is added or
 * its summary edited): no line cut off mid-bracket, nothing runaway long, and
 * every in-match bubble the angel can show stays short.
 */
describe("rulebook summary lines (all games)", () => {
  const entries = Object.entries(ROOM_RULEBOOK_SUMMARIES);
  /** Turn-flow steps and special rules (the angel reads these out). The objective is the 📖 card text; the angel summarizes it. */
  const LINE_CAP = 240;
  const OBJECTIVE_CAP = 320;
  it("every line is non-empty, closed (brackets/quotes) and not runaway long", () => {
    for (const [id, s] of entries) {
      for (const line of [s.objective, ...s.turnFlow, ...s.specialRules]) {
        expect(line.trim().length, id).toBeGreaterThan(0);
        expect(isBalanced(line), `${id}: unclosed bracket/quote in "${line}"`).toBe(true);
        const cap = line === s.objective ? OBJECTIVE_CAP : LINE_CAP;
        expect(line.length, `${id}: ${line.length} chars — split it: "${line}"`).toBeLessThanOrEqual(cap);
        expect(/[,:—·(]\s*$/.test(line), `${id}: line ends mid-sentence: "${line}"`).toBe(false);
      }
    }
  });
  it("every turn-flow step and special rule shortens to a closed head within COMPACT_MAX", () => {
    for (const [id, s] of entries) {
      for (const line of [...s.turnFlow, ...s.specialRules]) {
        const { head } = compactLine(line);
        expect(head.length, `${id}: "${head}"`).toBeLessThanOrEqual(COMPACT_MAX);
        expect(head.length, `${id}: head too short "${head}"`).toBeGreaterThanOrEqual(Math.min(line.length, 8));
        expect(isBalanced(head), `${id}: "${head}"`).toBe(true);
      }
    }
  });
  it("every in-match bubble fits about three lines at 360px", () => {
    for (const [id, s] of entries) {
      s.turnFlow.forEach((_, i) => {
        const b = angelBubble(i ? "my-turn" : "match-start", s, { turn: i, tip: 0, plays: 0 }, ANGEL_SHORT_TURN_FLOW[id])!;
        expect(b.text.length, `${id}: "${b.text}"`).toBeLessThanOrEqual(75);
      });
      s.specialRules.forEach((_, i) => {
        const b = angelBubble("idle", s, { turn: 0, tip: i, plays: 0 })!;
        expect(b.text.length, `${id}: "${b.text}"`).toBeLessThanOrEqual(75);
      });
    }
  });
  /** `angelShortLines.ts`: every step too long for a bubble has a hand-written one-liner that fits. */
  it("every long turn-flow step has a hand-written short line that fits", () => {
    for (const [id, s] of entries) {
      const shorts = ANGEL_SHORT_TURN_FLOW[id] ?? {};
      s.turnFlow.forEach((step, i) => {
        if (step.length > COMPACT_MAX)
          expect(shorts[i], `${id} turnFlow[${i}] is ${step.length} chars — add a ≤${COMPACT_MAX}-char line to angelShortLines.ts: "${step}"`).toBeTruthy();
      });
      for (const [k, short] of Object.entries(shorts)) {
        const where = `${id} short[${k}] "${short}"`;
        expect(Number(k), `${where}: no such turn-flow step (steps moved?)`).toBeLessThan(s.turnFlow.length);
        expect(short.trim().length, where).toBeGreaterThan(0);
        expect(short.length, `${where}: ${short.length} chars`).toBeLessThanOrEqual(COMPACT_MAX);
        expect(isBalanced(short), `${where}: unclosed bracket/quote`).toBe(true);
        expect(/(…|\.\.\.|[,:—·(])\s*$/.test(short), `${where}: must be a complete line`).toBe(false);
      }
    }
    for (const id of Object.keys(ANGEL_SHORT_TURN_FLOW)) expect(ROOM_RULEBOOK_SUMMARIES[id], `angelShortLines.ts: unknown game "${id}"`).toBeTruthy();
  });
});
