import { describe, expect, it } from "vitest";
import { streamChatCompletion, type LlmConfig } from "@/lib/ai/openrouter";

const config: LlmConfig = { apiKey: "test", models: ["primary/model", "fallback/model"], visionModels: ["primary/model"], timeoutMs: 1000, maxRetries: 2, baseUrl: "https://example.test" };

function sse(chunks: object[]): Response {
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

async function collect(gen: AsyncGenerator<unknown>) {
  const out: unknown[] = [];
  for await (const c of gen) out.push(c);
  return out;
}

describe("OpenRouter client", () => {
  it("streams text and tool-call deltas", async () => {
    const fetchImpl = async () =>
      sse([
        { model: "primary/model", choices: [{ delta: { content: "Halo" } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "get_today_schedule", arguments: "{}" } }] } }] },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
      ]);
    const out = await collect(streamChatCompletion(config, { messages: [], fetchImpl: fetchImpl as typeof fetch, sleepImpl: async () => {} }));
    expect(out).toEqual([
      { type: "text", text: "Halo" },
      { type: "tool_call", index: 0, id: "c1", name: "get_today_schedule", argsDelta: "{}" },
      { type: "finish", reason: "tool_calls", model: "primary/model" },
    ]);
  });

  it("retries retryable errors with backoff, then succeeds", async () => {
    const calls: string[] = [];
    const sleeps: number[] = [];
    const fetchImpl = async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)).model);
      return calls.length < 3 ? new Response("busy", { status: 503 }) : sse([{ choices: [{ delta: { content: "ok" } }] }]);
    };
    const out = await collect(
      streamChatCompletion(config, { messages: [], fetchImpl: fetchImpl as typeof fetch, sleepImpl: async (ms) => void sleeps.push(ms) }),
    );
    expect(calls).toEqual(["primary/model", "primary/model", "primary/model"]);
    expect(sleeps).toHaveLength(2);
    expect(sleeps[1]).toBeGreaterThan(sleeps[0] - 250);
    expect(out[0]).toEqual({ type: "text", text: "ok" });
  });

  it("falls back to the next model after retries are exhausted", async () => {
    const calls: string[] = [];
    const fetchImpl = async (_url: string, init: RequestInit) => {
      const model = JSON.parse(String(init.body)).model;
      calls.push(model);
      return model === "primary/model" ? new Response("rate limited", { status: 429 }) : sse([{ choices: [{ delta: { content: "dari fallback" } }] }]);
    };
    const out = await collect(streamChatCompletion(config, { messages: [], fetchImpl: fetchImpl as typeof fetch, sleepImpl: async () => {} }));
    expect(calls).toEqual(["primary/model", "primary/model", "primary/model", "fallback/model"]);
    expect(out[0]).toEqual({ type: "text", text: "dari fallback" });
  });

  it("skips straight to fallback on non-retryable errors (e.g. 400 no tool support)", async () => {
    const calls: string[] = [];
    const fetchImpl = async (_url: string, init: RequestInit) => {
      const model = JSON.parse(String(init.body)).model;
      calls.push(model);
      return model === "primary/model" ? new Response("tools not supported", { status: 400 }) : sse([{ choices: [{ delta: { content: "ok" } }] }]);
    };
    await collect(streamChatCompletion(config, { messages: [], fetchImpl: fetchImpl as typeof fetch, sleepImpl: async () => {} }));
    expect(calls).toEqual(["primary/model", "fallback/model"]);
  });

  it("times out a hanging request and retries", async () => {
    let n = 0;
    const fetchImpl = (_url: string, init: RequestInit) => {
      n++;
      if (n === 1) {
        return new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
      }
      return Promise.resolve(sse([{ choices: [{ delta: { content: "ok" } }] }]));
    };
    const out = await collect(streamChatCompletion({ ...config, timeoutMs: 50 }, { messages: [], fetchImpl: fetchImpl as typeof fetch, sleepImpl: async () => {} }));
    expect(n).toBe(2);
    expect(out[0]).toEqual({ type: "text", text: "ok" });
  });

  it("throws after every model fails", async () => {
    const fetchImpl = async () => new Response("down", { status: 500 });
    await expect(collect(streamChatCompletion(config, { messages: [], fetchImpl: fetchImpl as typeof fetch, sleepImpl: async () => {} }))).rejects.toThrow(/500/);
  });

  it("a caller deadline stops retries and never moves on to the fallback model", async () => {
    const calls: string[] = [];
    const deadline = new AbortController();
    const fetchImpl = async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)).model);
      deadline.abort(); // the turn budget runs out during the first attempt
      return new Response("busy", { status: 503 });
    };
    await expect(
      collect(streamChatCompletion(config, { messages: [], signal: deadline.signal, fetchImpl: fetchImpl as typeof fetch, sleepImpl: async () => {} })),
    ).rejects.toThrow(/Dibatalkan/);
    expect(calls).toEqual(["primary/model"]);
  });

  it("a caller deadline also aborts a reply that is already streaming", async () => {
    const deadline = new AbortController();
    const fetchImpl = async (_url: string, init: RequestInit) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "Halo" } }] })}\n\n`));
          init.signal!.addEventListener("abort", () => controller.error(Object.assign(new Error("aborted"), { name: "AbortError" })));
        },
      });
      return new Response(stream, { status: 200 });
    };
    const out: unknown[] = [];
    await expect(
      (async () => {
        for await (const c of streamChatCompletion({ ...config, timeoutMs: 5000 }, { messages: [], signal: deadline.signal, fetchImpl: fetchImpl as typeof fetch })) {
          out.push(c);
          deadline.abort();
        }
      })(),
    ).rejects.toThrow();
    expect(out).toEqual([{ type: "text", text: "Halo" }]);
  });
});
