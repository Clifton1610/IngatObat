import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createUser, resetDb } from "./helpers";

const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]).toString("base64")}`;
let userId = "";
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), getSessionUser: async () => ({ id: userId, email: "t@test.local", name: "T" }) }));

const post = async (body: unknown) => {
  const { POST } = await import("@/app/api/prescription/photo/route");
  return POST(new Request("http://localhost/api/prescription/photo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), undefined as never);
};

describe("POST /api/prescription/photo", () => {
  beforeEach(async () => {
    await resetDb();
    userId = (await createUser()).id;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("explains that the feature needs an AI key in demo mode", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const res = await post({ image: JPEG, consent: true });
    expect(res.status).toBe(503);
  });

  it("requires explicit consent", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "k");
    expect((await post({ image: JPEG })).status).toBe(400);
    expect((await post({ image: JPEG, consent: false })).status).toBe(400);
  });

  it("returns the transcription and stores nothing", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "k");
    vi.stubEnv("OPENROUTER_MODEL_PRIMARY", "openai/gpt-6-luna");
    vi.stubGlobal("fetch", async () =>
      new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "R/ Amlodipin 5 mg\nS 1 dd 1 tab mane" } }] })}\n\ndata: [DONE]\n\n`, { status: 200 }),
    );
    const res = await post({ image: JPEG, consent: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ found: true, text: "R/ Amlodipin 5 mg\nS 1 dd 1 tab mane", unclear: 0 });
    expect(await prisma.chatMessage.count()).toBe(0);
    expect(await prisma.medication.count()).toBe(0);
    expect(await prisma.pendingAction.count()).toBe(0);
  });

  it("rejects a file that is not really an image", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "k");
    const fake = `data:image/jpeg;base64,${Buffer.from("not an image").toString("base64")}`;
    expect((await post({ image: fake, consent: true })).status).toBe(400);
  });

  it("is rate limited per account", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "k");
    vi.stubGlobal("fetch", async () => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "x" } }] })}\n\ndata: [DONE]\n\n`, { status: 200 }));
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await post({ image: JPEG, consent: true })).status);
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
    expect(codes[5]).toBe(429);
  });
});
