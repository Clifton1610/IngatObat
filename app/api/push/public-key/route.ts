import { handler, json } from "@/lib/api";

/** The VAPID public key is public by design; the private key never leaves the server. */
export const GET = handler(async () => json({ publicKey: process.env.VAPID_PUBLIC_KEY || null }));
