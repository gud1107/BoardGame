import { QuotaError, configuredProviders, type ChatPrompt, type Provider } from "./providers";
import { isExhausted, markExhausted, takeOne, usedToday } from "./quota";

/**
 * Tries each free provider in order (Groq → Cloudflare) inside one time
 * budget and returns the first usable answer, or null. Null is the normal
 * "no LLM" result — callers always have a rule-based line ready.
 */

export interface ChainResult {
  text: string;
  provider: string;
}

export interface ChainOptions {
  /** Whole budget across providers; a bot is waiting on this. */
  timeoutMs?: number;
  now?: number;
  providers?: Provider[];
}

export const DEFAULT_TIMEOUT_MS = 1600;

export async function completeWithChain(prompt: ChatPrompt, opts: ChainOptions = {}): Promise<ChainResult | null> {
  const providers = opts.providers ?? configuredProviders();
  if (providers.length === 0) return null;
  const now = opts.now ?? Date.now();
  const deadline = Date.now() + (opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  for (const p of providers) {
    const left = deadline - Date.now();
    if (left < 150) break;
    if (isExhausted(p.id, now)) continue;
    if (!(await takeOne(p.id, p.dailyLimit, now))) continue;
    try {
      const text = await p.complete(prompt, AbortSignal.timeout(left));
      if (text.trim()) return { text, provider: p.id };
    } catch (e) {
      if (e instanceof QuotaError) markExhausted(p.id, now);
      else if (process.env.NODE_ENV !== "test") console.warn(`[llm] ${p.id} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return null;
}

/**
 * Whether a whole match can run on LLM lines: some provider still has at
 * least `reserve` requests left today. Deciding once per match keeps one
 * game from switching voices halfway when the quota runs low.
 */
export async function hasBudgetFor(reserve: number, opts: { now?: number; providers?: Provider[] } = {}): Promise<boolean> {
  const providers = opts.providers ?? configuredProviders();
  const now = opts.now ?? Date.now();
  for (const p of providers) {
    if (isExhausted(p.id, now)) continue;
    try {
      if (p.dailyLimit - (await usedToday(p.id, now)) >= reserve) return true;
    } catch {
      // counter unreadable — try the next provider
    }
  }
  return false;
}
