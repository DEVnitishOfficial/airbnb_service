import { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/errors/app.error";

export const genericErrorHandler = (
  err: AppError,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  console.log("error from generic error handler", err);
  // Unknown errors have no statusCode; stack traces stay in the server log
  res.status(err.statusCode || 500).json({ success: false, message: err.message });
};
