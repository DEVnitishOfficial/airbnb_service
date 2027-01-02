import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SECURE_COOKIES, SESSION_COOKIE } from "@/lib/config";
import { gateway } from "@/lib/api/gateway";
import { isApiError } from "@/lib/api/errors";
import { userSchema, type User } from "@/lib/api/schemas";

// The session is the gateway's JWT in an httpOnly cookie: page scripts can't
// read it, so an XSS bug can't steal it. Only this server sends it on.

const FALLBACK_MAX_AGE = 60 * 60; // when the token carries no expiry

/** Seconds until the token expires, read from its payload (the gateway verifies it, not us). */
export function tokenMaxAge(token: string, now = Date.now()): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
    if (typeof payload.exp === "number") return Math.max(0, Math.floor(payload.exp - now / 1000));
  } catch {
    // not a JWT we can read; fall back
  }
  return FALLBACK_MAX_AGE;
}

export async function setSession(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: SECURE_COOKIES,
    sameSite: "lax",
    path: "/",
    maxAge: tokenMaxAge(token),
  });
}

export async function clearSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function getToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** The signed-in user, or null for a guest or an expired session. Once per request. */
export const getViewer = cache(async (): Promise<User | null> => {
  const token = await getToken();
  if (!token) return null;
  try {
    const { data } = await gateway("/profile", { token, schema: userSchema });
    return data;
  } catch (error) {
    if (isApiError(error) && error.code === "UNAUTHORIZED") return null;
    throw error;
  }
});

/**
 * The session token for a page that needs a signed-in guest. Without one, the
 * visitor is sent to sign in and brought back to `returnTo` afterwards.
 */
export async function requireToken(returnTo: string): Promise<string> {
  const token = await getToken();
  if (!token) redirect(signInHref(returnTo));
  return token;
}

/** Where a signed-out visitor goes, coming back to `returnTo`. */
export function signInHref(returnTo: string): string {
  return `/signin?next=${encodeURIComponent(returnTo)}`;
}

/**
 * Runs a signed-in request for a page; if the gateway says the session has
 * expired, the visitor signs in again and comes back to `returnTo`.
 */
export async function orSignIn<T>(returnTo: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (isApiError(error) && error.code === "UNAUTHORIZED") redirect(signInHref(returnTo));
    throw error;
  }
}
