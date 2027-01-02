import { describe, expect, it } from "vitest";
import { botDisplayName } from "./botNaming";
import { nameParts } from "./SeatName";

const onPhone = (s: string) => nameParts(s).filter((p) => !p.level).map((p) => p.text).join("");

describe("SeatName", () => {
  it("keeps the bot's number and drops the level tag on phones", () => {
    expect(onPhone(botDisplayName(1, 5))).toBe("🤖 봇 2");
    expect(onPhone(`✔ ${botDisplayName(0, 10)}`)).toBe("✔ 🤖 봇 1");
    expect(onPhone(botDisplayName(0))).toBe("🤖 봇 1"); // boards that strip the level themselves
  });
  it("never changes a human name", () => {
    for (const name of ["점심왕", "[Lv.99] 최강자", "AI 봇", "AI"]) expect(onPhone(name)).toBe(name);
  });
  it("shows the whole text on wider screens", () => {
    const s = `${botDisplayName(0, 5)} · ${botDisplayName(2, 5)}`;
    expect(nameParts(s).map((p) => p.text).join("")).toBe(s);
  });
});
