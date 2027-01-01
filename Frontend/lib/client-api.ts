import { ApiError, toApiError } from "./api/errors";

// The browser's calls to this app's own route handlers. Errors arrive in the
// same envelope as the gateway's and become the same ApiError.

export async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    throw new ApiError(
      0,
      "UNAVAILABLE",
      "You seem to be offline. Check your connection and try again.",
    );
  }
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const retryAfter = Number(response.headers.get("Retry-After"));
    throw toApiError(response.status, payload, {
      retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    });
  }
  return (payload as { data: T }).data;
}
