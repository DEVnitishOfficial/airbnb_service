import { NextFunction, Request, Response } from "express";

// Set by the API gateway from the verified JWT. The gateway overwrites any value a
// client sends, so this header is the only trusted source of the caller's identity.
// User IDs in request bodies are never trusted.
export const USER_ID_HEADER = "x-user-id";

// A positive integer with no sign, decimals, exponent or surrounding spaces.
const POSITIVE_INT = /^[1-9]\d*$/;

export type GatewayUserLocals = { userId: number };

export function requireGatewayUser(req: Request, res: Response, next: NextFunction): void {
  const raw = req.headers[USER_ID_HEADER];
  const userId = typeof raw === "string" && POSITIVE_INT.test(raw) ? Number(raw) : NaN;

  if (!Number.isSafeInteger(userId)) {
    res.status(401).json({ success: false, message: "Missing or invalid user identity" });
    return;
  }

  res.locals.userId = userId;
  next();
}
