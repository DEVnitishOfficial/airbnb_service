import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { UnauthorizedError } from "../utils/errors/app.error";

// Set by the API gateway from the verified JWT. The gateway overwrites any value a
// client sends, so this header is the only trusted source of the caller's identity.
// User IDs in request bodies are never trusted.
export const USER_ID_HEADER = "x-user-id";
// Also set by the gateway from the verified JWT; optional (older tokens may lack it)
export const USER_EMAIL_HEADER = "x-user-email";
const gatewayEmailSchema = z.email().max(254);

// A positive integer written plainly (no sign, decimals or exponent) that fits in a
// JavaScript number without losing precision.
export const gatewayUserIdSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER));

export function requireGatewayUser(req: Request, res: Response, next: NextFunction): void {
  const result = gatewayUserIdSchema.safeParse(req.headers[USER_ID_HEADER]);
  if (!result.success) {
    next(new UnauthorizedError("Missing or invalid user identity"));
    return;
  }

  res.locals.userId = result.data;
  const email = gatewayEmailSchema.safeParse(req.headers[USER_EMAIL_HEADER]);
  res.locals.userEmail = email.success ? email.data : null;
  next();
}
