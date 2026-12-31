import { NextFunction, Request, Response } from "express";
import { ZodType } from "zod";
import logger from "../config/logger.config";
import { errorBody } from "../utils/envelope";

export type ValidationIssue = { path: string; message: string };

type RequestPart = "body" | "query" | "params";

// Our own error shape, so API clients don't depend on the validation library's internal error format
const toValidationIssues = (
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
): ValidationIssue[] =>
  issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message }));

const validate =
  (part: RequestPart, schema: ZodType) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const result = await schema.safeParseAsync(req[part]);

    if (!result.success) {
      const issues = toValidationIssues(result.error.issues);
      // Log field paths and messages only, never the submitted values (they can contain passwords)
      logger.warn(`request ${part} failed validation`, { issues });
      res
        .status(400)
        .json(
          errorBody(400, `Invalid request ${part}`, { code: "VALIDATION_FAILED", details: issues }),
        );
      return; // the request stops here: the route handler must not run
    }

    next();
  };

export const validateRequestBody = (schema: ZodType) => validate("body", schema);

export const validateQueryParams = (schema: ZodType) => validate("query", schema);

export const validatePathParams = (schema: ZodType) => validate("params", schema);
