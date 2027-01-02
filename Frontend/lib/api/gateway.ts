import "server-only";

import { headers as requestHeaders } from "next/headers";
import { connection } from "next/server";
import type { z } from "zod";
import { GATEWAY_TIMEOUT_MS, GATEWAY_URL } from "@/lib/config";
import { ApiError, toApiError } from "./errors";

type GatewayOptions<S extends z.ZodType> = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  /** Sent as JSON */
  body?: unknown;
  /** The session's access token, sent as a bearer token */
  token?: string;
  /** Validates `data`; a response that does not match is an error, not a crash later */
  schema: S;
  signal?: AbortSignal;
};

export type GatewayResult<T> = { data: T; meta?: PageMeta };

export type PageMeta = { page: number; limit: number; total: number; totalPages: number };

/**
 * Calls the gateway and returns the validated `data` of its success envelope.
 * Every failure becomes an ApiError with the gateway's code, so callers branch
 * on `code`, never on message text.
 */
export async function gateway<S extends z.ZodType>(
  path: string,
  { method = "GET", body, token, schema, signal }: GatewayOptions<S>,
): Promise<GatewayResult<z.infer<S>>> {
  // Gateway data is per request: this stops prerendering here (the caller is
  // inside a <Suspense> boundary) and allows the random correlation id.
  await connection();
  const reference = crypto.randomUUID();
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-Correlation-ID": reference,
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  // Every call is made for a visitor: pass their address on, so the gateway
  // rate-limits each visitor rather than this server (it trusts the header
  // only from the web app's network)
  const visitor = await visitorAddress();
  if (visitor) headers["X-Forwarded-For"] = visitor;

  let response: Response;
  try {
    response = await fetch(`${GATEWAY_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ?? AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    // Network failure or our own timeout; the details stay in server logs.
    console.error(`gateway ${method} ${path} unreachable (reference ${reference})`);
    throw new ApiError(503, "UNAVAILABLE", "We couldn't reach our servers. Please try again.", {
      reference,
    });
  }

  const payload: unknown = await response.json().catch(() => undefined);
  const responseReference = response.headers.get("X-Correlation-ID") ?? reference;

  if (!response.ok || (payload as { success?: boolean } | undefined)?.success === false) {
    const retryAfter = Number(response.headers.get("Retry-After"));
    throw toApiError(response.status, payload, {
      reference: responseReference,
      retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    });
  }

  const envelope = (payload ?? {}) as { data?: unknown; meta?: PageMeta };
  const parsed = schema.safeParse(envelope.data);
  if (!parsed.success) {
    console.error(
      `gateway ${method} ${path} answered an unexpected shape (reference ${responseReference})`,
      parsed.error.issues.slice(0, 5),
    );
    throw new ApiError(502, "INTERNAL_ERROR", "Something went wrong on our side.", {
      reference: responseReference,
    });
  }
  return { data: parsed.data, meta: envelope.meta };
}

/** The visitor's address chain as it reached this server. */
async function visitorAddress(): Promise<string | null> {
  const incoming = await requestHeaders();
  return incoming.get("x-forwarded-for") ?? incoming.get("x-real-ip");
}
