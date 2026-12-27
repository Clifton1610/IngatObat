/**
 * Background reminder worker for local development or a VPS. Run alongside
 * the web app:  npm run worker
 * (On Vercel there is no long-running process: a scheduler calls
 * /api/cron/tick instead. See docs/DEPLOY.md.)
 *
 * Reminders do not depend on an open browser tab or chat: this process
 * generates doses, marks missed ones, and sends Web Push every minute.
 */
import "./load-env";
import cron from "node-cron";
import { runTick } from "../lib/worker-tick";
import { pushConfigured } from "../lib/notify/push";
import { prisma } from "../lib/db";

let running = false;

async function tick() {
  // Skip if the previous tick is still running (DB-level claims also guard
  // against duplicates if several workers run at once).
  if (running) return;
  running = true;
  const started = Date.now();
  try {
    const r = await runTick(new Date());
    if (r.generated || r.missed || r.notified || r.housekeeping.length) {
      console.log(`[worker] generated=${r.generated} missed=${r.missed} notified=${r.notified} ${r.housekeeping.join(", ")} (${Date.now() - started}ms)`);
    }
  } catch (err) {
    console.error("[worker] tick failed", err);
  } finally {
    running = false;
  }
}

console.log(`[worker] started. Web Push ${pushConfigured() ? "enabled" : "DISABLED (set VAPID keys in .env)"}.`);
cron.schedule("* * * * *", tick);
tick();

const shutdown = async () => {
  console.log("[worker] shutting down");
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
