// Every service answers in one envelope:
//   { success: true,  message, data }
//   { success: false, message, error: { code, details? } }
// code is stable for clients to branch on; message is for people.

/** Names an HTTP status for clients: the same codes in every service. */
export function errorCode(status: number): string {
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
    case 503:
      return "UNAVAILABLE";
  }
  return status >= 500 ? "INTERNAL_ERROR" : "BAD_REQUEST";
}

export type ErrorEnvelope = {
  success: false;
  message: string;
  error: { code: string; details?: unknown };
};

export function errorBody(
  status: number,
  message: string,
  options: { code?: string; details?: unknown } = {},
): ErrorEnvelope {
  const error: ErrorEnvelope["error"] = { code: options.code ?? errorCode(status) };
  if (options.details !== undefined) {
    error.details = options.details;
  }
  return { success: false, message, error };
}
