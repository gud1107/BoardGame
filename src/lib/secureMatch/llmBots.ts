import { completeWithChain, hasBudgetFor } from "@/lib/llm/chain";
import { dueBot, type BotOverride, type LlmLine, type MatchRecord, type SecureGameDef } from "./core";

/**
 * Server glue between secure matches and the free LLM chain (src/lib/llm).
 * When a bot of a `refineBotAction` game is due, this picks its rule-based
 * action first, then gives the LLM one short chance to reword it. Whatever
 * happens — no key, quota spent, timeout, unusable answer — the rule-based
 * action is what `advance` plays.
 */

const DEFAULT_RESERVE = 30;

/** Several devices poke the same due bot; within one instance they share one LLM call. */
const inflight = new Map<string, Promise<unknown>>();

const llmLine: LlmLine = async (prompt) => (await completeWithChain(prompt))?.text ?? null;

export async function prepareBotTurn<S, A>(
  def: SecureGameDef<S, A>,
  rec: MatchRecord,
  now: number,
  rng: () => number,
  deps: { line?: LlmLine; budget?: (reserve: number) => Promise<boolean> } = {},
): Promise<{ rec: MatchRecord; override?: BotOverride<A> }> {
  if (!def.refineBotAction) return { rec };
  const due = dueBot(def, rec, now);
  if (!due) return { rec };
  let next = rec;
  if (next.llm === undefined) {
    const budget = deps.budget ?? ((r: number) => hasBudgetFor(r));
    let on = false;
    try {
      on = await budget(def.llmReserve ?? DEFAULT_RESERVE);
    } catch {
      on = false;
    }
    next = { ...next, llm: on };
  }
  const state = rec.state as S;
  const base = def.botAction(state, due.seat, due.level, rng);
  if (base === null) return { rec: next };
  if (!next.llm) return { rec: next, override: { state, seat: due.seat, action: base } };

  const key = `${rec.id}:${rec.version}:${due.seat}`;
  let job = inflight.get(key) as Promise<A | null> | undefined;
  if (!job) {
    job = def.refineBotAction(state, due.seat, base, deps.line ?? llmLine).catch(() => null);
    inflight.set(key, job);
    void job.finally(() => setTimeout(() => inflight.delete(key), 5000));
  }
  const refined = await job;
  return { rec: next, override: { state, seat: due.seat, action: refined ?? base } };
}
