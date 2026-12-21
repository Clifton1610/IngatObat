"use client";
/** Small fetch wrapper for client components. */

export interface ApiError {
  code: string;
  message: string;
  fields?: Record<string, string>;
  [key: string]: unknown;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: ApiError };

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    });
  } catch {
    return { ok: false, status: 0, error: { code: "network", message: "Tidak dapat terhubung. Periksa koneksi internet Anda." } };
  }
  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/api/auth/login")) {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/masuk";
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, status: res.status, error: data.error ?? { code: "unknown", message: "Terjadi kesalahan." } };
  }
  return { ok: true, data: data as T };
}
