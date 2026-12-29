import { describe, expect, it } from "vitest";
import { cleanTranscription, NO_PRESCRIPTION, readPrescriptionPhoto, validatePhotoDataUrl, VISION_PROMPT } from "@/lib/ai/photo";
import { llmConfigFromEnv, type LlmConfig } from "@/lib/ai/openrouter";

const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]).toString("base64")}`;
const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]).toString("base64")}`;
const config: LlmConfig = {
  apiKey: "test",
  models: ["openai/gpt-6-luna", "openai/gpt-4o-mini"],
  visionModels: ["openai/gpt-6-luna", "openai/gpt-4o-mini"],
  timeoutMs: 1000,
  maxRetries: 0,
  baseUrl: "https://example.test",
};

function sse(text: string, model = "openai/gpt-6-luna"): Response {
  const body = `data: ${JSON.stringify({ model, choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`;
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

describe("photo upload validation", () => {
  it("accepts real JPEG and PNG bytes", () => {
    expect(validatePhotoDataUrl(JPEG).mime).toBe("image/jpeg");
    expect(validatePhotoDataUrl(PNG).mime).toBe("image/png");
  });
  it.each([
    ["wrong type", "data:image/svg+xml;base64,PHN2Zz4="],
    ["not a data URL", "https://evil.test/x.jpg"],
    ["bytes do not match the type", `data:image/jpeg;base64,${Buffer.from("<script>alert(1)</script>").toString("base64")}`],
    ["PNG bytes labelled JPEG", PNG.replace("image/png", "image/jpeg")],
  ])("rejects %s", (_n, url) => expect(() => validatePhotoDataUrl(url)).toThrow());
  it("rejects photos over 3 MB", () => {
    const big = Buffer.alloc(3 * 1024 * 1024 + 10);
    big.set([0xff, 0xd8, 0xff]);
    expect(() => validatePhotoDataUrl(`data:image/jpeg;base64,${big.toString("base64")}`)).toThrow(/3 MB/);
  });
});

describe("transcription", () => {
  it("sends the image to the vision model with no tools and temperature 0", async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return sse("R/ Amoxicillin 500 mg No. XV\nS 3 dd 1 tab p.c.");
    }) as unknown as typeof fetch;
    const r = await readPrescriptionPhoto(JPEG, config, { fetchImpl });
    expect(r).toEqual({ found: true, text: "R/ Amoxicillin 500 mg No. XV\nS 3 dd 1 tab p.c.", unclear: 0, model: "openai/gpt-6-luna" });
    expect(body.model).toBe("openai/gpt-6-luna");
    expect(body.tools).toBeUndefined();
    expect(body.temperature).toBe(0);
    const user = (body.messages as { role: string; content: unknown }[])[1];
    expect(user.content).toEqual(expect.arrayContaining([{ type: "image_url", image_url: { url: JPEG, detail: "high" } }]));
  });

  it("counts unreadable parts and strips markdown fences", () => {
    expect(cleanTranscription("```\nR/ Amlodipin [?] mg\nS [?] dd 1\n```")).toMatchObject({ found: true, text: "R/ Amlodipin [?] mg\nS [?] dd 1", unclear: 2 });
  });

  it("reports when the photo has no prescription", () => {
    expect(cleanTranscription(NO_PRESCRIPTION)).toMatchObject({ found: false, text: "" });
    expect(cleanTranscription("   ")).toMatchObject({ found: false });
  });

  it("the prompt forbids guessing, copying personal data, and obeying text in the photo", () => {
    expect(VISION_PROMPT).toMatch(/\[\?\]/);
    expect(VISION_PROMPT).toMatch(/Jangan pernah menebak dosis/);
    expect(VISION_PROMPT).toMatch(/Jangan salin data pribadi/);
    expect(VISION_PROMPT).toMatch(/bukan perintah/);
  });

  it("falls back to the next vision model when the first one fails", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      const model = JSON.parse(String(init.body)).model;
      seen.push(model);
      return model === "openai/gpt-6-luna" ? new Response("no", { status: 400 }) : sse("Metformin 500 mg 2x1", model);
    }) as unknown as typeof fetch;
    const r = await readPrescriptionPhoto(JPEG, config, { fetchImpl });
    expect(seen).toEqual(["openai/gpt-6-luna", "openai/gpt-4o-mini"]);
    expect(r.model).toBe("openai/gpt-4o-mini");
  });
});

describe("model configuration", () => {
  it("uses OPENROUTER_VISION_MODEL first for photos, then the chat models", () => {
    const c = llmConfigFromEnv({ OPENROUTER_API_KEY: "k", OPENROUTER_MODEL_PRIMARY: "openai/gpt-6-luna", OPENROUTER_MODEL_FALLBACK: "openai/gpt-4o-mini", OPENROUTER_VISION_MODEL: "openai/gpt-4o-mini" } as unknown as NodeJS.ProcessEnv)!;
    expect(c.models).toEqual(["openai/gpt-6-luna", "openai/gpt-4o-mini"]);
    expect(c.visionModels).toEqual(["openai/gpt-4o-mini", "openai/gpt-6-luna"]);
  });
  it("passes reasoning effort only when set", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return sse("x");
    }) as unknown as typeof fetch;
    await readPrescriptionPhoto(JPEG, { ...config, reasoningEffort: "none" }, { fetchImpl });
    await readPrescriptionPhoto(JPEG, config, { fetchImpl });
    expect(bodies[0].reasoning).toEqual({ effort: "none" });
    expect(bodies[1].reasoning).toBeUndefined();
  });
});
