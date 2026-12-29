import { z } from "zod";
import { handler, json, parseBody, requireUser } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { llmConfigFromEnv } from "@/lib/ai/openrouter";
import { PhotoError, readPrescriptionPhoto } from "@/lib/ai/photo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z.object({
  image: z.string().max(4_500_000),
  /** The user agreed that the photo is sent to the AI provider to be read. */
  consent: z.literal(true, { error: "Persetujuan diperlukan untuk mengirim foto ke penyedia AI." }),
});

/**
 * Read a prescription photo into editable text. Nothing is stored: the
 * transcription comes back to the browser, where the user checks it before
 * sending it to the assistant.
 */
export const POST = handler(async (req) => {
  const user = await requireUser();
  const config = llmConfigFromEnv();
  if (!config) {
    throw new AppError(503, "ai_not_configured", "Membaca foto resep membutuhkan model AI, yang belum diaktifkan di server ini. Silakan ketik resepnya.");
  }
  const [burst, daily] = await Promise.all([
    rateLimit(`photo:${user.id}`, 5, 10 * 60_000),
    rateLimit(`photo-day:${user.id}`, 30, 24 * 60 * 60_000),
  ]);
  if (!burst.ok || !daily.ok) throw new AppError(429, "rate_limited", "Terlalu banyak foto. Coba lagi nanti.");

  const { image } = await parseBody(req, bodySchema);
  try {
    const reading = await readPrescriptionPhoto(image, config);
    return json(reading);
  } catch (err) {
    if (err instanceof PhotoError) throw new AppError(err.status, "invalid_photo", err.message);
    // Log the failure only; never the photo or its text.
    console.error("[photo] reading failed:", err instanceof Error ? err.message.slice(0, 200) : "unknown");
    throw new AppError(502, "photo_failed", "Foto belum bisa dibaca. Coba foto ulang dengan cahaya terang, atau ketik resepnya.");
  }
});
