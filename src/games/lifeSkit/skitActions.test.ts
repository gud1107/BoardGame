import { describe, expect, it } from "vitest";
import { ROLE_CAST, ROLES } from "./data";
import { actionOf, skitVoice, spokenLine, stageLine, type SkitAction } from "./skitActions";
import { ROLE_OUTFIT } from "./three/skitCostume";

const labels = ROLES.flatMap((r) => r.scenes.flatMap((s) => s.choices.flatMap((c) => [c.label, ...(c.swap ? [c.swap.label] : [])])));

describe("인생 상황극 연기 동작", () => {
  it("지문이 있는 선택지는 거의 다 구체적인 동작으로 연기된다", () => {
    const narrated = labels.filter((l) => l.replace(/["“][^"”]*["”]/g, "").trim().length > 0);
    const plain = narrated.filter((l) => actionOf(l) === "speak");
    // 손짓하며 말하기로 떨어지는 지문은 소수만
    expect(plain.length / narrated.length).toBeLessThan(0.12);
  });

  it("대표 문구가 맞는 동작으로 간다", () => {
    const cases: [string, SkitAction][] = [
      ["묵묵히 끝까지 쓴다", "sweep"],
      ["엿을 사 먹는다", "eat"],
      ["고개 숙여 사과한다", "bow"],
      ["봇짐 하나 메고 한양으로 떠난다", "leave"],
      ["모아 둔 엽전을 보여 주며 청혼한다", "propose"],
      ["모은 돈으로 주막을 차린다", "open"],
      ["바로 상무 자리에 앉는다", "sit"],
      ["노동청에 신고한다", "call"],
      ["안아서 다시 재운다", "cradle"],
      ["밤새 연습한다", "dance"],
      ["\"저는 그냥 국밥파입니다\"", "speak"],
      ["\"당연하지\" 악수한다", "greet"],
      ["혼란을 틈타 노비 문서를 태운다", "burn"],
    ];
    for (const [l, a] of cases) expect(actionOf(l), l).toBe(a);
  });

  it("말할 대사는 따옴표 속만, 없으면 지문 그대로", () => {
    expect(spokenLine("\"마님, 이것은 가을의 정취이옵니다\"")).toBe("마님, 이것은 가을의 정취이옵니다");
    expect(spokenLine("'폐기 먹방' 채널을 연다")).toBe("폐기 먹방 채널을 연다");
  });

  it("읽을 대사에서 괄호 지문·긴 늘임·겹친 느낌표를 덜어 낸다", () => {
    expect(stageLine("이거 사 줘어어어!!! (바닥에 눕는다)")).toBe("이거 사 줘어어!");
    expect(stageLine("응애애애애!!!")).toBe("응애애!");
    expect(stageLine("어머, 아직 선행 안 시켜요?")).toBe("어머, 아직 선행 안 시켜요?");
  });

  it("모든 배역에 성별·목소리가 있고, 목소리는 또박또박한 범위 안이다", () => {
    for (const r of ROLES) {
      const cast = ROLE_CAST[r.id];
      expect(cast, r.id).toBeDefined();
      const v = skitVoice(cast.g, cast.pitch, 0);
      expect(v.volume).toBe(1);
      expect(v.pitch).toBeGreaterThanOrEqual(0.85);
      expect(v.pitch).toBeLessThanOrEqual(1.2);
    }
    expect(ROLE_CAST.king.g).toBe("m");
    expect(ROLE_CAST.idol.g).toBe("f");
  });

  it("모든 배역에 신분 옷차림이 있다", () => {
    for (const r of ROLES) expect(ROLE_OUTFIT[r.id], r.id).toBeDefined();
  });
});
