import { NextFunction, Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import logger from "../config/logger.config";
import { asyncLocalStorage } from "../utils/helpers/request.helpers";

export const CORRELATION_HEADER = "X-Correlation-ID";

// An id from the gateway or another service is kept only if it looks like one:
// short, and without characters that could break a log line or a header.
const VALID_ID = /^[A-Za-z0-9._:-]{8,64}$/;

/** The caller's correlation id if it is well formed, otherwise a new one. */
export function correlationIdFrom(sent: string | undefined): string {
  return sent && VALID_ID.test(sent) ? sent : uuidv4();
}

/**
 * Keeps the gateway's correlation id (or makes one), returns it in the
 * response, makes it available to every log line and outgoing call made for
 * the request, and logs the request once it is answered.
 */
export const attachCorrelationIdMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const correlationId = correlationIdFrom(req.get(CORRELATION_HEADER));
  req.headers["x-correlation-id"] = correlationId;
  res.setHeader(CORRELATION_HEADER, correlationId);

  const start = Date.now();
  asyncLocalStorage.run({ correlationId }, () => {
    res.on("finish", () => {
      const level = res.statusCode >= 500 ? "error" : "info";
      logger.log(level, "request", {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });
};
