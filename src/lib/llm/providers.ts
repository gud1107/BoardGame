/**
 * Free-tier LLM providers for bot chat lines (server only).
 *
 * Each provider is used only while it has a key in the environment, and each
 * one answers a quota/limit error with an HTTP error, never a charge, on the
 * free plans this is meant for (Groq free plan, Cloudflare Workers AI free
 * plan). The chain in `chain.ts` tries them in order and the caller falls
 * back to the game's own rule-based lines, so a missing key, an exhausted
 * quota or a slow answer only means "no LLM line this time".
 *
 * Keys: GROQ_API_KEY (+ GROQ_MODEL), CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN
 * (+ CLOUDFLARE_AI_MODEL). See docs/llm-bots.md.
 */

export interface ChatPrompt {
  system: string;
  user: string;
  /** Upper bound for the reply, in output tokens. */
  maxTokens: number;
}

export interface Provider {
  id: string;
  /** Requests per UTC day this app allows itself (kept under the provider's free limit). */
  dailyLimit: number;
  complete(prompt: ChatPrompt, signal: AbortSignal): Promise<string>;
}

/** Thrown for 429 / quota answers — the chain then skips the provider until the next UTC day. */
export class QuotaError extends Error {}

function intEnv(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
  if (res.status === 429) throw new QuotaError(`${url} 429`);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    // Cloudflare reports an exhausted daily allocation with a 4xx body mentioning neurons/limit.
    if (/neuron|quota|daily|rate.?limit/i.test(text) && res.status < 500) throw new QuotaError(`${res.status} ${text.slice(0, 120)}`);
    throw new Error(`${res.status} ${text.slice(0, 200)}`);
  }
  return res.json();
}

/** Reads the first assistant text from an OpenAI-style or Workers-AI-style body. */
export function extractText(body: unknown): string {
  const b = body as {
    choices?: { message?: { content?: unknown } }[];
    result?: { response?: unknown; choices?: { message?: { content?: unknown } }[] };
  };
  const candidates = [b?.choices?.[0]?.message?.content, b?.result?.response, b?.result?.choices?.[0]?.message?.content];
  for (const c of candidates) if (typeof c === "string" && c.trim()) return c;
  return "";
}

function groq(): Provider | null {
  const key = process.env.GROQ_API_KEY;
  if (!key) return null;
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
  return {
    id: "groq",
    dailyLimit: intEnv("GROQ_DAILY_LIMIT", 900),
    async complete(p, signal) {
      const body = await postJson(
        "https://api.groq.com/openai/v1/chat/completions",
        { authorization: `Bearer ${key}` },
        {
          model,
          messages: [
            { role: "system", content: p.system },
            { role: "user", content: p.user },
          ],
          // Reasoning models spend part of the budget thinking — leave room for the line itself.
          max_tokens: p.maxTokens + 400,
          temperature: 0.9,
        },
        signal,
      );
      return extractText(body);
    },
  };
}

function cloudflare(): Provider | null {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_AI_TOKEN;
  if (!account || !token) return null;
  const model = process.env.CLOUDFLARE_AI_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  return {
    id: "cloudflare",
    dailyLimit: intEnv("CLOUDFLARE_DAILY_LIMIT", 300),
    async complete(p, signal) {
      const body = await postJson(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${model}`,
        { authorization: `Bearer ${token}` },
        {
          messages: [
            { role: "system", content: p.system },
            { role: "user", content: p.user },
          ],
          max_tokens: p.maxTokens,
          temperature: 0.9,
        },
        signal,
      );
      return extractText(body);
    },
  };
}

/** Providers in the order the chain tries them. Empty when no key is set (the usual local setup). */
export function configuredProviders(): Provider[] {
  if (process.env.LLM_BOTS === "off") return [];
  return [groq(), cloudflare()].filter((p): p is Provider => p !== null);
}
