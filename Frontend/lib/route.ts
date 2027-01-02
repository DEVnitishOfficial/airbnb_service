import "server-only";

import { NextResponse } from "next/server";
import type { z } from "zod";
import { ApiError, isApiError } from "@/lib/api/errors";

// Helpers for this app's route handlers (the browser's only API).

/**
 * True when a state-changing request comes from this site. SameSite=Lax keeps
 * the session cookie off cross-site POSTs, but sign-in sets a cookie rather
 * than reading one, so it needs this check against login CSRF.
 */
export function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite === "same-origin";

  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function errorResponse(error: unknown): NextResponse {
  const apiError = isApiError(error)
    ? error
    : new ApiError(500, "INTERNAL_ERROR", "Something went wrong on our side.");
  if (!isApiError(error)) console.error("route handler failed", error);

  const response = NextResponse.json(apiError.toBody(), { status: apiError.status });
  if (apiError.retryAfter) response.headers.set("Retry-After", String(apiError.retryAfter));
  return response;
}

export const forbiddenOrigin = () =>
  errorResponse(new ApiError(403, "FORBIDDEN", "Cross-site requests are not allowed."));

/** Parses a JSON body, or throws a VALIDATION_FAILED ApiError naming the first problem. */
export async function readBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.infer<S>> {
  const raw: unknown = await request.json().catch(() => undefined);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join(".");
    throw new ApiError(400, "VALIDATION_FAILED", "Check the highlighted fields.", {
      details: field ? `${field}: ${issue.message}` : issue?.message,
    });
  }
  return parsed.data;
}
