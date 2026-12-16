import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { clientIp } from "@/lib/analytics/clientIp";
import { getServiceSupabase } from "@/lib/supabase/serviceClient";

/**
 * Fixed-window request limits for public routes. `shared` limits are counted
 * in the database (`rate_limit_take`, supabase/security_hardening.sql) so all
 * Vercel instances share them; until that SQL is run, and for cheap analytics
 * calls, each instance counts in memory.
 */
interface Limit {
  name: string;
  max: number;
  windowSec: number;
  shared?: boolean;
}

const memory = new Map<string, { start: number; hits: number }>();
const MAX_KEYS = 10_000;

export function takeFromMemory(key: string, max: number, windowSec: number, now: number): boolean {
  const cur = memory.get(key);
  if (!cur || now - cur.start >= windowSec * 1000) {
    if (memory.size >= MAX_KEYS) memory.clear();
    memory.set(key, { start: now, hits: 1 });
    return max >= 1;
  }
  cur.hits++;
  return cur.hits <= max;
}

/** True when the call may go ahead. `subject` is hashed, so no raw IP is stored. */
export async function allowRequest(subject: string, limit: Limit): Promise<boolean> {
  const key = `${limit.name}:${createHash("sha256").update(subject).digest("hex").slice(0, 32)}`;
  if (!takeFromMemory(key, limit.max, limit.windowSec, Date.now())) return false;
  if (!limit.shared) return true;
  const sb = getServiceSupabase();
  if (!sb) return true;
  try {
    const { data, error } = await sb.rpc("rate_limit_take", { p_key: key, p_window_sec: limit.windowSec, p_max: limit.max });
    return error ? true : data === true;
  } catch {
    return true;
  }
}

export function allowCaller(request: NextRequest, limit: Limit): Promise<boolean> {
  return allowRequest(clientIp(request) ?? "unknown", limit);
}
