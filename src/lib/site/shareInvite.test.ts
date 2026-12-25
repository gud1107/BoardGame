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
    expect(await shareInvite("https://x/games/avalon?room=123456")).toBe("shared");
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: "아발론", url: "https://x/games/avalon?room=123456" }));
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("treats a cancelled share sheet as done (no copy, no prompt)", async () => {
    const share = vi.fn(async () => {
      throw new DOMException("cancel", "AbortError");
    });
    const clipboard = vi.fn(async () => {});
    const { prompt } = setup({ coarse: true, share, clipboard });
    expect(await shareInvite("u")).toBe("cancelled");
    expect(clipboard).not.toHaveBeenCalled();
    expect(prompt).not.toHaveBeenCalled();
  });

  it("copies and shows a toast on desktop", async () => {
    const clipboard = vi.fn(async () => {});
    const { appended } = setup({ coarse: false, share: vi.fn(), clipboard });
    expect(await shareInvite("u")).toBe("copied");
    expect(clipboard).toHaveBeenCalledWith("u");
    expect(appended.some((el) => el.id === "invite-share-toast")).toBe(true);
  });

  it("lets a caller with its own label skip the toast", async () => {
    const { appended } = setup({ coarse: false, clipboard: vi.fn(async () => {}) });
    expect(await shareInvite("u", { toast: false })).toBe("copied");
    expect(appended).toHaveLength(0);
  });

  it("falls back to a prompt when copying is blocked", async () => {
    const clipboard = vi.fn(async () => {
      throw new Error("denied");
    });
    const { prompt } = setup({ coarse: false, clipboard });
    expect(await shareInvite("u")).toBe("manual");
    expect(prompt).toHaveBeenCalledWith(expect.any(String), "u");
  });
});
