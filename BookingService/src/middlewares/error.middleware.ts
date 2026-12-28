import { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/errors/app.error";

export const genericErrorHandler = (
  err: AppError,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  console.log("error from generic error handler", err);
  // Only our own AppErrors carry a statusCode and a message meant for clients.
  // Anything else (a Prisma or library error) may describe queries or file paths,
  // so the client gets a generic message and the details stay in the server log.
  if (typeof err?.statusCode === "number" && err.statusCode < 500) {
    res.status(err.statusCode).json({ success: false, message: err.message });
    return;
  }
  res.status(err?.statusCode || 500).json({ success: false, message: "Internal server error" });
};
