import { allowCaller } from "@/lib/security/rateLimit";
import { getServiceSupabase } from "@/lib/supabase/serviceClient";
import { NextRequest, NextResponse } from "next/server";
import { getGameMeta } from "@/games/registry";
import { isAutomatedClient } from "@/lib/analytics/playCounts";
import { getSupabase } from "@/lib/supabase/client";
import { ANGEL_ANALYTICS_EVENTS } from "@/lib/analytics/angelEvents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface AngelBody {
  deviceId?: string;
  gameId?: string;
  event?: string;
  detail?: string;
  automated?: boolean;
}

const EVENTS = new Set<string>(ANGEL_ANALYTICS_EVENTS);

/**
 * 😇 천사 도우미 stats sink for /admin/games' 😇 천사 tab — see
 * src/lib/analytics/angelEvents.ts and supabase/angel_events.sql. Production
 * only (local dev shares the Supabase project); every automated browser,
 * Claude's included, is dropped so test runs don't skew the first-match
 * completion rates. The RPC validates every value itself. Best-effort.
 */
export async function POST(request: NextRequest) {
  if (!(await allowCaller(request, { name: "analytics-angel", max: 60, windowSec: 60 }))) return NextResponse.json({ ok: true });
  const body = (await request.json().catch(() => null)) as AngelBody | null;
  if (!body?.gameId || !body.event || !EVENTS.has(body.event)) {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  if (!getGameMeta(body.gameId)?.playable) return NextResponse.json({ ok: true });
  if (process.env.VERCEL_ENV !== "production") return NextResponse.json({ ok: true });
  if (isAutomatedClient(request.headers.get("user-agent"), body.automated)) return NextResponse.json({ ok: true });

  const supabase = getServiceSupabase() ?? getSupabase();
  if (supabase) {
    try {
      await supabase.rpc("log_angel_event", {
        p_device_id: body.deviceId ?? null,
        p_game_id: body.gameId,
        p_event: body.event,
        p_detail: body.detail ?? "",
      });
    } catch {
      // Best-effort.
    }
  }
  return NextResponse.json({ ok: true });
}
