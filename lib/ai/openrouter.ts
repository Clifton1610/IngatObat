/**
 * Server-side OpenRouter client (OpenAI-compatible chat completions API).
 *
 * - Streaming via SSE.
 * - Retries with exponential backoff + jitter on timeouts, network errors,
 *   408/409/425/429 and 5xx.
 * - Falls back to the next configured model when a model keeps failing
 *   (or rejects the request, e.g. no tool support).
 * - Retries/fallback only happen BEFORE any output was streamed; a stream
 *   that breaks midway is reported as an error rather than silently restarted.
 *
 * The API key is read from the server environment only and never sent to
 * the browser.
 */

/** Multimodal message part (OpenAI format): text, or an image as a data URL. */
export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } };

export interface ChatMessageParam {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null | ContentPart[];
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface ToolDefinition {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export type StreamChunk =
  | { type: "text"; text: string }
  | { type: "tool_call"; index: number; id?: string; name?: string; argsDelta?: string }
  | { type: "finish"; reason: string | null; model: string };

export interface LlmConfig {
  apiKey: string;
  models: string[];
  /** Models used to read photos (must accept image input). Defaults to `models`. */
  visionModels: string[];
  /** Optional `reasoning.effort` for reasoning models (e.g. "none", "low"). */
  reasoningEffort?: string;
  timeoutMs: number;
  maxRetries: number;
  baseUrl: string;
  appUrl?: string;
}

export class LlmError extends Error {
  constructor(message: string, public retryable: boolean, public status?: number) {
    super(message);
  }
}

export function llmConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LlmConfig | null {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;
  const models = [env.OPENROUTER_MODEL_PRIMARY, env.OPENROUTER_MODEL_FALLBACK]
    .map((m) => m?.trim())
    .filter((m): m is string => Boolean(m));
  const chatModels = models.length ? models : ["openai/gpt-4o-mini"];
  const vision = env.OPENROUTER_VISION_MODEL?.trim();
  return {
    apiKey,
    models: chatModels,
    visionModels: vision ? [vision, ...chatModels.filter((m) => m !== vision)] : chatModels,
    reasoningEffort: env.OPENROUTER_REASONING_EFFORT?.trim() || undefined,
    timeoutMs: Number(env.OPENROUTER_TIMEOUT_MS) || 30_000,
    maxRetries: Number.isFinite(Number(env.OPENROUTER_MAX_RETRIES)) ? Number(env.OPENROUTER_MAX_RETRIES) : 2,
    baseUrl: env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
    appUrl: env.APP_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined),
  };
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const backoffMs = (attempt: number) => 500 * 2 ** attempt + Math.floor(Math.random() * 250);

export interface StreamOptions {
  messages: ChatMessageParam[];
  tools?: ToolDefinition[];
  temperature?: number;
  /** Override the model list for this request (e.g. vision models). */
  models?: string[];
  signal?: AbortSignal;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  onRetry?: (info: { model: string; attempt: number; error: string }) => void;
}

/** Stream a chat completion, trying each model with retries until one starts streaming. */
export async function* streamChatCompletion(config: LlmConfig, opts: StreamOptions): AsyncGenerator<StreamChunk> {
  const doFetch = opts.fetchImpl ?? fetch;
  const wait = opts.sleepImpl ?? sleep;
  let lastError: unknown = null;

  for (const model of opts.models ?? config.models) {
    for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
      // The caller's deadline/cancel ends everything: no more retries or fallback models.
      if (opts.signal?.aborted) throw new LlmError("Dibatalkan", false);
      let started = false;
      try {
        const res = await fetchWithTimeout(doFetch, config, model, opts);
        for await (const chunk of parseSse(res, config.timeoutMs, model)) {
          started = true;
          yield chunk;
        }
        return;
      } catch (err) {
        if (started) throw err; // never replay a half-streamed answer
        if (opts.signal?.aborted) throw new LlmError("Dibatalkan", false);
        lastError = err;
        const retryable = err instanceof LlmError ? err.retryable : true;
        const msg = err instanceof Error ? err.message : String(err);
        opts.onRetry?.({ model, attempt, error: msg });
        if (!retryable) break; // e.g. 400/404: this model cannot serve the request, try the next one
        if (attempt < config.maxRetries) await wait(backoffMs(attempt));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new LlmError("Semua model gagal merespons.", false);
}

async function fetchWithTimeout(doFetch: typeof fetch, config: LlmConfig, model: string, opts: StreamOptions): Promise<Response> {
  const controller = new AbortController();
  // controller: connect timeout for this attempt (cleared once headers arrive).
  // opts.signal: the caller's deadline, which also aborts the body while it streams.
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const res = await doFetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      signal: opts.signal ? AbortSignal.any([controller.signal, opts.signal]) : controller.signal,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        ...(config.appUrl ? { "HTTP-Referer": config.appUrl } : {}),
        "X-Title": "IngatObat",
      },
      body: JSON.stringify({
        model,
        messages: opts.messages,
        ...(opts.tools?.length ? { tools: opts.tools, tool_choice: "auto", parallel_tool_calls: false } : {}),
        temperature: opts.temperature ?? 0.3,
        ...(config.reasoningEffort ? { reasoning: { effort: config.reasoningEffort } } : {}),
        stream: true,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new LlmError(`OpenRouter ${res.status} (${model}): ${text.slice(0, 200)}`, RETRYABLE_STATUS.has(res.status), res.status);
    }
    if (!res.body) throw new LlmError("Respons tanpa body", true);
    return res;
  } catch (err) {
    if (err instanceof LlmError) throw err;
    if ((err as Error).name === "AbortError") {
      if (opts.signal?.aborted) throw new LlmError("Dibatalkan", false);
      throw new LlmError(`Timeout ${config.timeoutMs}ms (${model})`, true);
    }
    throw new LlmError(`Gagal terhubung (${model}): ${(err as Error).message}`, true);
  } finally {
    clearTimeout(timer);
  }
}

/** Parse an OpenAI-style SSE stream, enforcing an idle timeout between chunks. */
export async function* parseSse(res: Response, idleTimeoutMs: number, model: string): AsyncGenerator<StreamChunk> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finishReason: string | null = null;
  let servedModel = model;

  const readWithTimeout = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new LlmError(`Stream idle > ${idleTimeoutMs}ms`, true)), idleTimeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    while (true) {
      const { value, done } = await readWithTimeout();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue; // comments like ": OPENROUTER PROCESSING"
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          yield { type: "finish", reason: finishReason, model: servedModel };
          return;
        }
        let json: {
          model?: string;
          error?: { message?: string; code?: number };
          choices?: {
            delta?: { content?: string | null; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] };
            finish_reason?: string | null;
          }[];
        };
        try {
          json = JSON.parse(data);
        } catch {
          continue;
        }
        if (json.error) throw new LlmError(`Stream error: ${json.error.message ?? "unknown"}`, true, json.error.code);
        if (json.model) servedModel = json.model;
        const choice = json.choices?.[0];
        if (!choice) continue;
        if (choice.delta?.content) yield { type: "text", text: choice.delta.content };
        for (const tc of choice.delta?.tool_calls ?? []) {
          yield { type: "tool_call", index: tc.index, id: tc.id, name: tc.function?.name, argsDelta: tc.function?.arguments };
        }
        if (choice.finish_reason) finishReason = choice.finish_reason;
      }
    }
    yield { type: "finish", reason: finishReason, model: servedModel };
  } finally {
    reader.releaseLock();
  }
}
