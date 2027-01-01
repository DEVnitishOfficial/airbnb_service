import { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/errors/app.error";
import { errorBody } from "../utils/envelope";
import logger, { errorField } from "../config/logger.config";

export const genericErrorHandler = (
  err: AppError,
  req: Request,
  res: Response,
  // Express recognizes an error handler by its four parameters
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  next: NextFunction,
) => {
  // Only our own AppErrors (and Express's own 4xx, such as a malformed JSON
  // body) carry a statusCode and a message meant for clients. Anything else (a
  // database or library error) may describe queries or file paths, so the
  // client gets a generic message and the details stay in the server log.
  if (typeof err?.statusCode === "number" && err.statusCode < 500) {
    // A client mistake, not a fault here: kept out of the error log
    logger.debug("request refused", { status: err.statusCode, reason: err.message });
    res.status(err.statusCode).json(errorBody(err.statusCode, err.message));
    return;
  }
  const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
  logger.error("request failed", errorField(err));
  res.status(status).json(errorBody(status, "Internal server error"));
};

/** Answers an unknown route in the envelope instead of Express's HTML page. */
export const notFoundHandler = (req: Request, res: Response) => {
  res.status(404).json(errorBody(404, "Route not found"));
};
