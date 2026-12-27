/** Shared helpers for route handlers: auth, JSON parsing, errors. */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, type SessionUser } from "./auth";
import { AppError } from "./errors";
import { fieldErrors } from "./validation";

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function errorResponse(err: unknown) {
  if (err instanceof AppError) {
    return json({ error: { code: err.code, message: err.message, ...(err.details as object) } }, { status: err.status });
  }
  console.error("[api] unexpected error", err);
  return json({ error: { code: "internal", message: "Terjadi kesalahan pada server." } }, { status: 500 });
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError(401, "unauthorized", "Silakan masuk terlebih dahulu.");
  return user;
}

/**
 * Parse and validate a JSON body. Requiring a JSON content type also blocks
 * simple cross-site form posts (a CSRF layer on top of SameSite cookies).
 */
export async function parseBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  if (!req.headers.get("content-type")?.includes("application/json")) {
    throw new AppError(415, "unsupported_media_type", "Permintaan harus berformat JSON.");
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new AppError(400, "invalid_json", "JSON tidak valid.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, "validation", "Data tidak valid.", { fields: fieldErrors(parsed.error) });
  }
  return parsed.data;
}

/** Wrap a handler so thrown AppErrors become JSON responses. */
export function handler<C>(fn: (req: Request, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      return errorResponse(err);
    }
  };
}
