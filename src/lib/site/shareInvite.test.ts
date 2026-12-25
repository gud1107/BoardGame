import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shareInvite } from "./shareInvite";

/** Minimal browser globals for the node test environment. */
function setup({ coarse, share, clipboard }: { coarse: boolean; share?: (d: ShareData) => Promise<void>; clipboard?: (t: string) => Promise<void> }) {
  const appended: { id?: string; textContent?: string | null }[] = [];
  const body = { appendChild: (el: { id?: string; textContent?: string | null }) => appended.push(el) };
  const makeEl = () => ({ id: "", textContent: "", style: {} as Record<string, string>, setAttribute() {}, remove() {}, select() {}, value: "" });
  vi.stubGlobal("document", { title: "아발론 · 보드게임 허브", body, getElementById: () => null, createElement: makeEl, execCommand: () => false });
  const prompt = vi.fn();
  vi.stubGlobal("window", { matchMedia: () => ({ matches: coarse }), setTimeout: () => 0, prompt });
  vi.stubGlobal("navigator", { share, clipboard: clipboard ? { writeText: clipboard } : undefined });
  return { appended, prompt };
}

describe("shareInvite", () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it("opens the share sheet on touch devices with the game name", async () => {
    const share = vi.fn(async () => {});
    const clipboard = vi.fn(async () => {});
    setup({ coarse: true, share, clipboard });
    await shareInvite("https://x/games/avalon?room=123456");
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: "아발론", url: "https://x/games/avalon?room=123456" }));
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("treats a cancelled share sheet as done (no copy, no prompt)", async () => {
    const share = vi.fn(async () => {
      throw new DOMException("cancel", "AbortError");
    });
    const clipboard = vi.fn(async () => {});
    const { prompt } = setup({ coarse: true, share, clipboard });
    await shareInvite("u");
    expect(clipboard).not.toHaveBeenCalled();
    expect(prompt).not.toHaveBeenCalled();
  });

  it("copies and shows a toast on desktop", async () => {
    const clipboard = vi.fn(async () => {});
    const { appended } = setup({ coarse: false, share: vi.fn(), clipboard });
    await shareInvite("u");
    expect(clipboard).toHaveBeenCalledWith("u");
    expect(appended.some((el) => el.id === "invite-share-toast")).toBe(true);
  });

  it("falls back to a prompt when copying is blocked", async () => {
    const clipboard = vi.fn(async () => {
      throw new Error("denied");
    });
    const { prompt } = setup({ coarse: false, clipboard });
    await shareInvite("u");
    expect(prompt).toHaveBeenCalledWith(expect.any(String), "u");
  });
});
