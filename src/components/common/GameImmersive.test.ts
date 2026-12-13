import { describe, expect, it } from "vitest";
import { MY_TURN_RE } from "./GameImmersive";

describe("MY_TURN_RE (🔔 내 차례 tab alert)", () => {
  it.each(["내 차례예요!", "당신의 차례", "내 턴", "나의 순서입니다", "🎯 내차례"])("matches %s", (t) => {
    expect(MY_TURN_RE.test(t)).toBe(true);
  });
  it.each(["상대 차례", "민수님의 차례", "아직 내 차례가 아니에요", "봇 턴 진행 중"])("ignores %s", (t) => {
    expect(MY_TURN_RE.test(t)).toBe(false);
  });
});
