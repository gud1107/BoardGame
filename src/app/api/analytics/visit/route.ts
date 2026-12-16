import { allowCaller } from "@/lib/security/rateLimit";
import { NextRequest, NextResponse } from "next/server";
import { recordVisit } from "@/lib/analytics/localStore";
import { isAutomatedClient, isClaudeTestClient } from "@/lib/analytics/playCounts";
import { recordVisitorVisit } from "@/lib/analytics/visitors";
import { clientIp } from "@/lib/analytics/clientIp";
import { CLAUDE_DEVICE_ID, CLAUDE_NICKNAME } from "@/lib/analytics/claude";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface VisitBody {
  deviceId?: string;
  path?: string;
  nickname?: string;
  /** Client's `navigator.webdriver` — true under Playwright (Claude's test runs). */
  automated?: boolean;
  referrer?: string;
}

/**
 * Records one visit into the local file store (see `src/lib/analytics/localStore.ts`
 * — replaces the old `site_visit_log` Supabase table). Called via
 * `navigator.sendBeacon`, so the body may arrive as a Blob with no explicit
 * content-type — `request.json()` still parses it fine either way.
 */
export async function POST(request: NextRequest) {
  if (!(await allowCaller(request, { name: "analytics-visit", max: 120, windowSec: 60 }))) return NextResponse.json({ ok: true });
  const body = (await request.json().catch(() => null)) as VisitBody | null;
  if (!body?.deviceId || !body.path) return NextResponse.json({ error: "invalid body" }, { status: 400 });

  recordVisit(body.deviceId);

  // Durable per-device record for the /visitors page (who came, who came back).
  // Claude's test browsers are kept, but as "🤖 클로드" (claude.ts); other bots are dropped.
  const userAgent = request.headers.get("user-agent");
  const isClaude = isClaudeTestClient(userAgent, body.automated);
  if (!isClaude && isAutomatedClient(userAgent, body.automated)) return NextResponse.json({ ok: true });
  await recordVisitorVisit({
    deviceId: isClaude ? CLAUDE_DEVICE_ID : body.deviceId,
    path: body.path,
    userAgent,
    nickname: isClaude ? CLAUDE_NICKNAME : body.nickname,
    ip: clientIp(request),
    referrer: body.referrer,
  });

  return NextResponse.json({ ok: true });
}
