// The gateway's error envelope, shared by server and browser code:
//   { success: false, message, error: { code, details? } }
// `code` is stable and is what the UI branches on; `message` is for people.

export const ERROR_CODES = [
  "BAD_REQUEST",
  "VALIDATION_FAILED",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "UNAVAILABLE",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type ErrorBody = {
  success: false;
  message: string;
  error: { code: ErrorCode; details?: string };
  /** Seconds to wait before retrying, on RATE_LIMITED */
  retryAfter?: number;
  /** The request's correlation id, shown to the user as a support reference */
  reference?: string;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: string;
  readonly retryAfter?: number;
  readonly reference?: string;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    extra: { details?: string; retryAfter?: number; reference?: string } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = extra.details;
    this.retryAfter = extra.retryAfter;
    this.reference = extra.reference;
  }

  toBody(): ErrorBody {
    return {
      success: false,
      message: this.message,
      error: { code: this.code, ...(this.details ? { details: this.details } : {}) },
      ...(this.retryAfter !== undefined ? { retryAfter: this.retryAfter } : {}),
      ...(this.reference ? { reference: this.reference } : {}),
    };
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** The code for an HTTP status, matching the gateway's own mapping. */
export function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return "BAD_REQUEST";
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 429:
      return "RATE_LIMITED";
    case 502:
    case 503:
    case 504:
      return "UNAVAILABLE";
    default:
      return status >= 500 ? "INTERNAL_ERROR" : "BAD_REQUEST";
  }
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

/** Reads an error envelope, tolerating bodies that are not one. */
export function toApiError(
  status: number,
  body: unknown,
  extra: { retryAfter?: number; reference?: string } = {},
): ApiError {
  const envelope = (body ?? {}) as Partial<ErrorBody>;
  const code = isErrorCode(envelope.error?.code) ? envelope.error.code : codeForStatus(status);
  const message =
    typeof envelope.message === "string" && envelope.message ? envelope.message : "Request failed";
  return new ApiError(status, code, message, {
    details: typeof envelope.error?.details === "string" ? envelope.error.details : undefined,
    retryAfter: extra.retryAfter ?? envelope.retryAfter,
    reference: extra.reference ?? envelope.reference,
  });
}
