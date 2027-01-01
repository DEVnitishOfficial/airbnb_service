import { createHash, timingSafeEqual } from "crypto";
import { NextFunction, Request, Response } from "express";
import { errorBody } from "../utils/envelope";

// The gateway adds this header to every request it forwards, and services add it
// when they call each other. A request without it reached this service's port
// directly, bypassing the gateway's sign-in and role checks.
export const INTERNAL_TOKEN_HEADER = "X-Internal-Token";
export const MIN_INTERNAL_TOKEN_BYTES = 32;

// Liveness checks stay open so a load balancer or Docker can probe the service.
const OPEN_PATHS = /^\/api\/v[12]\/ping(\/health)?\/?$/;

/** Throws at startup when the token is missing or too short to be safe. */
export function assertInternalToken(token: string | undefined): string {
  if (!token || Buffer.byteLength(token) < MIN_INTERNAL_TOKEN_BYTES) {
    throw new Error(
      `INTERNAL_SERVICE_TOKEN must be set to at least ${MIN_INTERNAL_TOKEN_BYTES} bytes`,
    );
  }
  return token;
}

// Hashing first gives both sides the same length, which timingSafeEqual requires,
// so neither the length nor the content of the token leaks through timing.
const digest = (value: string) => createHash("sha256").update(value).digest();

/** Rejects every request, except liveness checks, that lacks the internal token. */
export function requireInternalToken(expected: string) {
  const configured = Buffer.byteLength(expected) >= MIN_INTERNAL_TOKEN_BYTES;
  const expectedDigest = digest(expected);

  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "GET" && OPEN_PATHS.test(req.path)) {
      next();
      return;
    }
    const sent = req.get(INTERNAL_TOKEN_HEADER);
    // Fails closed: with no usable token configured, nothing gets through
    if (configured && typeof sent === "string" && timingSafeEqual(digest(sent), expectedDigest)) {
      next();
      return;
    }
    res.status(401).json(errorBody(401, "Unauthorized"));
  };
}
