import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { completeWithChain, hasBudgetFor } from "./chain";
import { QuotaError, extractText, type Provider } from "./providers";
import { resetQuotaMemory, takeOne } from "./quota";
import { advance, createMatch, type MatchRecord } from "@/lib/secureMatch/core";
import { prepareBotTurn } from "@/lib/secureMatch/llmBots";
import { liarSecure } from "@/games/liarGame/secure";
import { buildPrompt, cleanLine, refineLiarBotAction } from "@/games/liarGame/llmChat";
import { DEFEND_LINES, applyAction, chooseBotAction, currentPlan, startGame, type EngineAction, type GameState } from "@/games/liarGame/engine";

// No Supabase in tests → quota uses the per-instance memory counter.
vi.mock("@/lib/supabase/serviceClient", () => ({ getServiceSupabase: () => null }));

function provider(id: string, impl: Provider["complete"], dailyLimit = 100): Provider & { calls: number } {
  const p = {
    id,
    dailyLimit,
    calls: 0,
    complete: async (prompt: Parameters<Provider["complete"]>[0], signal: AbortSignal) => {
      p.calls++;
      return impl(prompt, signal);
    },
  };
  return p;
}

beforeEach(() => resetQuotaMemory());

describe("free provider chain", () => {
  it("returns the first provider's answer", async () => {
    const a = provider("a", async () => "안녕하세요");
    const b = provider("b", async () => "두번째");
    expect(await completeWithChain({ system: "", user: "", maxTokens: 10 }, { providers: [a, b] })).toEqual({ text: "안녕하세요", provider: "a" });
    expect(b.calls).toBe(0);
  });

  it("falls through on quota errors and skips that provider for the rest of the UTC day", async () => {
    const a = provider("a", async () => {
      throw new QuotaError("429");
    });
    const b = provider("b", async () => "ok");
    expect((await completeWithChain({ system: "", user: "", maxTokens: 10 }, { providers: [a, b] }))?.provider).toBe("b");
    await completeWithChain({ system: "", user: "", maxTokens: 10 }, { providers: [a, b] });
    expect(a.calls).toBe(1);
  });

  it("gives up on a slow provider inside the time budget", async () => {
    const slow = provider("slow", (_p, signal) => new Promise((_, rej) => signal.addEventListener("abort", () => rej(new Error("aborted")))));
    const t0 = Date.now();
    expect(await completeWithChain({ system: "", user: "", maxTokens: 10 }, { providers: [slow], timeoutMs: 300 })).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it("never goes past the app's own daily limit", async () => {
    const a = provider("a", async () => "ok", 2);
    for (let i = 0; i < 5; i++) await completeWithChain({ system: "", user: "", maxTokens: 10 }, { providers: [a] });
    expect(a.calls).toBe(2);
    expect(await takeOne("a", 2, Date.now())).toBe(false);
  });

  it("budget check needs a provider with the whole reserve left", async () => {
    const a = provider("a", async () => "ok", 3);
    expect(await hasBudgetFor(3, { providers: [a] })).toBe(true);
    await completeWithChain({ system: "", user: "", maxTokens: 10 }, { providers: [a] });
    expect(await hasBudgetFor(3, { providers: [a] })).toBe(false);
    expect(await hasBudgetFor(1, { providers: [] })).toBe(false);
  });

  it("reads both OpenAI-style and Workers-AI-style bodies", () => {
    expect(extractText({ choices: [{ message: { content: "a" } }] })).toBe("a");
    expect(extractText({ result: { response: "b" } })).toBe("b");
    expect(extractText({ result: { choices: [{ message: { content: "c" } }] } })).toBe("c");
    expect(extractText({})).toBe("");
  });

  it("has no providers without keys", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("CLOUDFLARE_AI_TOKEN", "");
    expect(await completeWithChain({ system: "", user: "", maxTokens: 10 })).toBeNull();
    vi.unstubAllEnvs();
  });
});

/** A 4-player game in the discuss phase with everyone's descriptions in. */
function discussState(seed = 11): GameState {
  let s = startGame(4, seed, { rounds: 2 });
  const lines = ["국물이 빨개요", "밥이랑 먹어요", "뚝배기에 나와요", "엄마가 해줘요"];
  for (let seat = 0; seat < 4; seat++) s = applyAction(s, { type: "DESCRIBE", seat, text: lines[seat] });
  expect(s.phase).toBe("discuss");
  return s;
}

describe("liar bot chat lines", () => {
  it("sends only public information to the LLM", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = discussState(seed);
      const plan = currentPlan(s);
      const accuse: Extract<EngineAction, { type: "CHAT" }> = { type: "CHAT", seat: 0, text: "x", mention: 2 };
      const p = buildPrompt(s, 0, accuse);
      const all = p.system + p.user;
      expect(all).not.toContain(plan.word);
      if (plan.fakeWord) expect(all).not.toContain(plan.fakeWord);
      expect(all).not.toMatch(/라이어는|liar.?seat/i);
      expect(p.user).toContain(plan.category);
    }
  });

  it("keeps a good accusation and fixes up quotes", () => {
    const s = discussState();
    expect(cleanLine(s, 0, '"{m}님 뚝배기 얘기는 좀 뜬금없지 않아요? 🤔"', true)).toBe("{m}님 뚝배기 얘기는 좀 뜬금없지 않아요? 🤔");
    expect(cleanLine(s, 0, "답변: 제 설명 딱 맞잖아요!\n(설명)", false)).toBe("제 설명 딱 맞잖아요!");
  });

  it("drops lines that leak the word, name labels, miss {m}, or run long", () => {
    const s = discussState();
    const plan = currentPlan(s);
    expect(cleanLine(s, 1, `{m}님 ${plan.word} 맞죠?`, true)).toBeNull();
    expect(cleanLine(s, 0, "참가자3님이 수상해요", true)).toBeNull();
    expect(cleanLine(s, 0, "저 사람 수상해요", true)).toBeNull();
    expect(cleanLine(s, 0, "{m}님 {m}님", true)).toBeNull();
    expect(cleanLine(s, 0, "{m}님 수상해요", false)).toBeNull();
    expect(cleanLine(s, 0, "가".repeat(80), false)).toBeNull();
    expect(cleanLine(s, 0, "", false)).toBeNull();
  });

  it("only rewords accuse/defend chat and keeps the chosen target", async () => {
    const s = discussState();
    const llm = vi.fn(async () => "{m}님 설명이 다른 분들이랑 결이 달라요");
    const out = await refineLiarBotAction(s, 0, { type: "CHAT", seat: 0, text: "x", mention: 3 }, llm);
    expect(out).toEqual({ type: "CHAT", seat: 0, text: "{m}님 설명이 다른 분들이랑 결이 달라요", mention: 3 });
    expect(await refineLiarBotAction(s, 0, { type: "READY", seat: 0 }, llm)).toBeNull();
    expect(await refineLiarBotAction(s, 0, { type: "CHAT", seat: 0, text: "그냥 잡담" }, llm)).toBeNull();
    expect(await refineLiarBotAction(s, 0, { type: "CHAT", seat: 0, text: "x", mention: 3 }, async () => null)).toBeNull();
  });

  it("a reworded defence still counts — the bot doesn't defend again every turn", () => {
    let s = discussState();
    s = applyAction(s, { type: "CHAT", seat: 1, text: "{m}님 수상해요", mention: 0 });
    const first = chooseBotAction(s, 0, 5, () => 0.1);
    expect(first).toMatchObject({ type: "CHAT", defend: true });
    expect(DEFEND_LINES).toContain((first as { text: string }).text);
    s = applyAction(s, { ...(first as Extract<EngineAction, { type: "CHAT" }>), text: "제 설명 진짜 딱 맞는데 억울해요 😢" });
    const second = chooseBotAction(s, 0, 5, () => 0.1);
    expect(second?.type === "CHAT" && second.defend).toBeFalsy();
  });

  it("humans can't set the defend flag through the server", () => {
    const s = discussState();
    expect(liarSecure.clientAction(s, 1, { type: "CHAT", text: "안녕", defend: true })).toEqual({ type: "CHAT", seat: 1, text: "안녕" });
  });
});

describe("secure match bot turn with LLM", () => {
  function matchWithDueBot(): MatchRecord {
    // Seats 1-3 are bots, seat 0 human. Fast-forward bots until the discuss phase has a bot due.
    let rec = createMatch(liarSecure as never, {
      id: "liar-game:t",
      game: "liar-game",
      playerCount: 4,
      options: { rounds: 2 },
      seatHashes: { "0": "h" },
      bots: { "1": 5, "2": 5, "3": 5 },
      seed: 5,
      now: 0,
    });
    let state = applyAction(rec.state as GameState, { type: "DESCRIBE", seat: 0, text: "국물이 빨개요" });
    rec = { ...rec, state };
    let now = 0;
    for (let i = 0; i < 40 && (rec.state as GameState).phase === "describe"; i++) {
      now += 4000;
      rec = advance(liarSecure as never, rec, now, Math.random).rec;
    }
    state = rec.state as GameState;
    expect(state.phase).toBe("discuss");
    // Human accuses bot 1 so a defence is due next.
    state = applyAction(state, { type: "CHAT", seat: 0, text: "{m}님 수상해요", mention: 1 });
    return { ...rec, state, stageAt: now, botDueAt: now + 1 };
  }

  afterEach(() => vi.restoreAllMocks());

  it("plays the LLM line when quota is there", async () => {
    const rec = matchWithDueBot();
    const now = rec.botDueAt! + 1;
    const turn = await prepareBotTurn(liarSecure as never, rec, now, () => 0.1, {
      budget: async () => true,
      line: async () => "제 설명 다시 보시면 딱 맞아요, 억울해요!",
    });
    expect(turn.rec.llm).toBe(true);
    const next = advance(liarSecure as never, turn.rec, now, () => 0.1, turn.override).rec;
    const chat = (next.state as GameState).chat;
    expect(chat.some((m) => m.text === "제 설명 다시 보시면 딱 맞아요, 억울해요!" && m.defend)).toBe(true);
  });

  it("falls back to the rule-based line without quota, and remembers that for the match", async () => {
    const rec = matchWithDueBot();
    const now = rec.botDueAt! + 1;
    const line = vi.fn(async () => "쓰이면 안 되는 문장");
    const turn = await prepareBotTurn(liarSecure as never, rec, now, () => 0.1, { budget: async () => false, line });
    expect(turn.rec.llm).toBe(false);
    expect(line).not.toHaveBeenCalled();
    const next = advance(liarSecure as never, turn.rec, now, () => 0.1, turn.override).rec;
    expect((next.state as GameState).chat.some((m) => m.text === "쓰이면 안 되는 문장")).toBe(false);
    expect(next.llm).toBe(false);
  });

  it("does nothing when no bot is due", async () => {
    const rec = { ...matchWithDueBot(), botDueAt: null };
    const turn = await prepareBotTurn(liarSecure as never, rec, 10, () => 0.1, { budget: async () => true });
    expect(turn.override).toBeUndefined();
    expect(turn.rec).toBe(rec);
  });
});
