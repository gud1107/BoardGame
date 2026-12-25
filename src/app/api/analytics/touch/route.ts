import { allowCaller } from "@/lib/security/rateLimit";
import { getServiceSupabase } from "@/lib/supabase/serviceClient";
import { NextRequest, NextResponse } from "next/server";
import { getGameMeta } from "@/games/registry";
import { isAutomatedClient } from "@/lib/analytics/playCounts";
import { getSupabase } from "@/lib/supabase/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const count = (n: unknown): number | null => (typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 1000 ? n : null);

/**
 * Mis-tap proxy sink (see `src/lib/analytics/touchSignals.ts`), written through
 * the `log_touch_signal` RPC (`supabase/touch_signals.sql`). Production only,
 * automated browsers (Claude's test runs included) dropped — they tap with
 * pixel precision and would only dilute the numbers. Counts only, no identity;
 * `sid` is a random per-board-session id so repeated snapshots update one row.
 */
export async function POST(request: NextRequest) {
  if (!(await allowCaller(request, { name: "analytics-touch", max: 30, windowSec: 60 }))) return NextResponse.json({ ok: true });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const nums = b ? ([b.turns, b.timeouts, b.armedTimeouts, b.flips, b.later, b.quickLater, b.fails, b.quickFails].map(count) as (number | null)[]) : [];
  if (
    !b ||
    typeof b.gameId !== "string" ||
    typeof b.sid !== "string" ||
    !UUID.test(b.sid) ||
    (b.pointer !== "coarse" && b.pointer !== "fine") ||
    (b.width !== "phone" && b.width !== "tablet" && b.width !== "desktop") ||
    nums.some((n) => n === null)
  ) {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  if (!getGameMeta(b.gameId)?.playable) return NextResponse.json({ ok: true });
  if (process.env.VERCEL_ENV !== "production") return NextResponse.json({ ok: true });
  if (isAutomatedClient(request.headers.get("user-agent"), b.automated === true)) return NextResponse.json({ ok: true });

  const [turns, timeouts, armedTimeouts, flips, later, quickLater, fails, quickFails] = nums as number[];
  const supabase = getServiceSupabase() ?? getSupabase();
  if (supabase) {
    try {
      await supabase.rpc("log_touch_signal", {
        p_sid: b.sid,
        p_game_id: b.gameId,
        p_pointer: b.pointer,
        p_width: b.width,
        p_confirm: b.confirm === true,
        p_finished: b.finished === true,
        p_turns: turns,
        p_timeouts: timeouts,
        p_armed_timeouts: armedTimeouts,
        p_flips: flips,
        p_later: later,
        p_quick_later: quickLater,
        p_fails: fails,
        p_quick_fails: quickFails,
      });
    } catch {
      // Best-effort.
    }
  }
  return NextResponse.json({ ok: true });
}
