import { describe, expect, it } from "vitest";
import {
  ANGEL_GRADUATE_AFTER,
  ANGEL_TURN_GAP_MS,
  ANGEL_TURN_LOOPS,
  afterMatchEnd,
  angelLine,
  angelQuiet,
  bubbleMs,
  firstSentence,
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
  it("intro keeps only the first sentence of the objective", () => {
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
  it("firstSentence falls back to the whole text", () => {
    expect(firstSentence("문장 하나")).toBe("문장 하나");
    expect(firstSentence("AI 봇 Lv.1~10과 3.5점 차이로 겨루는 대결 게임이에요. 둘째.")).toBe("AI 봇 Lv.1~10과 3.5점 차이로 겨루는 대결 게임이에요.");
    expect(firstSentence("첫 문장은 스무 글자를 넘기는 충분히 긴 문장. 둘째.")).toBe("첫 문장은 스무 글자를 넘기는 충분히 긴 문장.");
    // a too-short first sentence keeps the next one (오목: "1:1 오목.")
    expect(firstSentence("1:1 오목. 흑이 먼저, 번갈아 돌을 둬요. 5개를 이으면 승리.")).toBe("1:1 오목. 흑이 먼저, 번갈아 돌을 둬요.");
  });
  it("bubbleMs stays within 5~11s", () => {
    expect(bubbleMs("짧")).toBe(5_000);
    expect(bubbleMs("가".repeat(500))).toBe(11_000);
  });
});
