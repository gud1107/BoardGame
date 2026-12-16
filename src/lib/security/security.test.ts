import { describe, expect, it } from "vitest";
import { safeNext } from "./safeNext";
import { takeFromMemory } from "./rateLimit";
import { acceptChatMessage } from "@/lib/chat/incoming";
import { checkBugReportPayload } from "@/lib/bugReports/validate";
import { withoutPhone } from "@/lib/bugReports/board";
import { cleanRoomCodeInput, generateRoomCode, isRoomCode } from "@/games/shared/room/roomCode";
import { requestBots, settleTakeovers, touchSeat, type MatchRecord } from "@/lib/secureMatch/core";

describe("safeNext", () => {
  it("keeps same-site paths", () => {
    expect(safeNext("/games/mafia?room=123456#x")).toBe("/games/mafia?room=123456#x");
  });
  it.each(["//evil.com", "/\t/evil.com", "/\n/evil.com", "/\\evil.com", "/.//evil.com", "https://evil.com", "javascript:alert(1)", "", null])("sends %j home", (raw) => {
    expect(safeNext(raw)).toBe("/");
  });
});

it("rate limit resets after its window", () => {
  const take = (now: number) => takeFromMemory("t", 2, 10, now);
  expect([take(0), take(1), take(2), take(10_000)]).toEqual([true, true, false, true]);
});

describe("acceptChatMessage", () => {
  const ok = { id: "1", channel: "c", deviceId: "d", senderName: "n", body: "hi", type: "USER", createdAt: "2026-12-17T00:00:00.000Z" };
  it("keeps a normal message", () => expect(acceptChatMessage(ok)).toEqual(ok));
  it("refuses fake system lines and broken shapes", () => {
    expect(acceptChatMessage({ ...ok, type: "SYSTEM" })).toBeNull();
    expect(acceptChatMessage({ ...ok, body: { a: 1 } })).toBeNull();
    expect(acceptChatMessage(null)).toBeNull();
  });
  it("clips oversized text", () => expect(acceptChatMessage({ ...ok, body: "가".repeat(5000) })!.body).toHaveLength(300));
});

describe("bug report payload", () => {
  const base = { title: "t", description: "d", author: "a" };
  const img = { fileName: "a.png", mimeType: "image/png", dataUrl: "data:image/png;base64,AAAA" };
  it("accepts normal reports", () => {
    expect(checkBugReportPayload({ ...base, attachment: img }, true)).toBeNull();
    expect(checkBugReportPayload({ status: "확인 중" })).toBeNull();
  });
  it("refuses remote images, wrong types, missing and oversized fields", () => {
    expect(checkBugReportPayload({ ...base, attachment: { ...img, dataUrl: "https://evil.com/t.gif" } }, true)).not.toBeNull();
    expect(checkBugReportPayload({ ...base, title: 3 }, true)).toHaveProperty("title");
    expect(checkBugReportPayload({ title: "t", author: "a" }, true)).toHaveProperty("description");
    expect(checkBugReportPayload({ ...base, description: "x".repeat(10_001) }, true)).toHaveProperty("description");
  });
  it("hides the phone number but says there is one", () => {
    const out = withoutPhone({ id: "1", phone: "010-1234-5678" } as never);
    expect(JSON.stringify(out)).not.toContain("1234");
    expect(out.hasPhone).toBe(true);
  });
});

it("room codes are six digits", () => {
  for (let i = 0; i < 200; i++) expect(isRoomCode(generateRoomCode())).toBe(true);
  expect(cleanRoomCodeInput(" 12-34 567 ")).toBe("123456");
  expect(isRoomCode("1234")).toBe(false);
});

describe("bot takeover on the server", () => {
  const match = (bots: Record<string, number> = {}): MatchRecord => {
    let rec = { id: "m", game: "g", version: 1, state: {}, seatHashes: { 0: "a", 1: "b", 2: "c", 3: "d" }, bots, stageKey: "", stageAt: 0, botDueAt: null } as MatchRecord;
    for (const s of [0, 1, 2, 3]) rec = touchSeat(rec, s, 0);
    return rec;
  };
  it("one player can't turn someone else into a bot", () => {
    expect(requestBots(match(), 0, { 1: 5 }, 0).rec.bots).toEqual({});
  });
  it("more than half of the others can", () => {
    const one = requestBots(match(), 0, { 1: 5 }, 0).rec;
    expect(requestBots(one, 0, { 1: 5 }, 0).changed).toBe(false);
    expect(requestBots(one, 2, { 1: 5 }, 0).rec.bots).toEqual({ 1: 5 });
  });
  it("only the seat's owner takes it back, and lobby bots stay", () => {
    const rec = match({ 1: 5, 4: 7 });
    expect(requestBots(rec, 0, {}, 0).rec.bots).toEqual({ 1: 5, 4: 7 });
    expect(requestBots(rec, 1, {}, 0).rec.bots).toEqual({ 4: 7 });
  });
  it("a pending vote passes once absent players stop counting", () => {
    let rec = requestBots(match(), 0, { 1: 5 }, 0).rec;
    expect(settleTakeovers(rec, 10_000).changed).toBe(false);
    rec = touchSeat(rec, 0, 60_000);
    expect(settleTakeovers(rec, 60_000).rec.bots).toEqual({ 1: 5 });
  });
});
