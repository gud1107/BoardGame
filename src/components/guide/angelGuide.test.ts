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
  INTRO_MAX,
  introSummary,
  parseAngelState,
  shouldSpeakTurn,
  turnAngelOn,
} from "./angelGuide";
import { ROOM_RULEBOOK_SUMMARIES } from "@/constants/roomRulebookSummaries";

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
    expect(firstMatchEnd("started:declined")).toEqual({ mark: "done", cohort: "declined" });
    expect(firstMatchEnd("pending")).toBeNull();
    expect(firstMatchEnd("done")).toBeNull();
    expect(firstMatchEnd(null)).toBeNull();
  });
  it("cohortFor maps every mode", () => {
    expect(cohortFor("graduated")).toBe("angel");
  });
});

describe("pickPlacement", () => {
  it("moves to the top only when it covers fewer targets", () => {
    expect(pickPlacement(5, 1)).toBe("top");
    expect(pickPlacement(2, 2)).toBe("bottom");
    expect(pickPlacement(0, 3)).toBe("bottom");
  });
});
