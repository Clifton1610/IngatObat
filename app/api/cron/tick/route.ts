import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { runTick } from "@/lib/worker-tick";

/**
 * Scheduler entry point for serverless hosting (replaces the long-running
 * worker process). Call it every minute, e.g. from cron-job.org:
 *   GET https://<app>/api/cron/tick   with header  Authorization: Bearer <CRON_SECRET>
 * Every step is idempotent, so overlapping or repeated calls are safe.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: Request) {
  const auth = cronAuthorized(req);
  if (auth === "not_configured") {
    return NextResponse.json({ error: "CRON_SECRET belum diatur (minimal 16 karakter)." }, { status: 503 });
  }
  if (auth === "unauthorized") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = Date.now();
  try {
    const result = await runTick(new Date());
    return NextResponse.json({ ok: true, ...result, ms: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[cron] tick failed", err);
    return NextResponse.json({ ok: false, error: "tick failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
