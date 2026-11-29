import { getServiceSupabase } from "@/lib/supabase/serviceClient";

/**
 * Daily request counter per provider, shared by every server instance
 * (supabase/llm_quota.sql). Vercel runs many short-lived instances, so a
 * counter in memory alone would let each one spend the whole free quota.
 * When the table or the service key is missing, a per-instance memory counter
 * is used instead — the providers still refuse past their own free limit,
 * so the worst case is a few wasted 429s, never a bill.
 */

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

const memory = new Map<string, number>();
/** Providers that answered "quota exhausted" — skipped until this UTC day ends. */
const exhausted = new Map<string, string>();

let dbBroken = false;

function db() {
  if (dbBroken) return null;
  return getServiceSupabase();
}

function memKey(provider: string, day: string) {
  return `${day}:${provider}`;
}

export function markExhausted(provider: string, now: number) {
  exhausted.set(provider, utcDay(now));
}

export function isExhausted(provider: string, now: number): boolean {
  return exhausted.get(provider) === utcDay(now);
}

/** Requests already spent today. */
export async function usedToday(provider: string, now: number): Promise<number> {
  const day = utcDay(now);
  const sb = db();
  if (sb) {
    const { data, error } = await sb.from("llm_quota").select("used").eq("day", day).eq("provider", provider).maybeSingle();
    if (!error) return Math.max((data as { used?: number } | null)?.used ?? 0, memory.get(memKey(provider, day)) ?? 0);
    dbBroken = true; // table not created yet — stay on the memory counter for this instance
  }
  return memory.get(memKey(provider, day)) ?? 0;
}

/** Atomically takes one request from today's budget. False when the budget is spent. */
export async function takeOne(provider: string, limit: number, now: number): Promise<boolean> {
  if (limit <= 0 || isExhausted(provider, now)) return false;
  const day = utcDay(now);
  const k = memKey(provider, day);
  const sb = db();
  if (sb) {
    const { data, error } = await sb.rpc("llm_quota_take", { p_day: day, p_provider: provider, p_limit: limit });
    if (!error) {
      if (data === true) memory.set(k, (memory.get(k) ?? 0) + 1);
      return data === true;
    }
    dbBroken = true;
  }
  const used = memory.get(k) ?? 0;
  if (used >= limit) return false;
  memory.set(k, used + 1);
  return true;
}

/** Test hook. */
export function resetQuotaMemory() {
  memory.clear();
  exhausted.clear();
  dbBroken = false;
}
