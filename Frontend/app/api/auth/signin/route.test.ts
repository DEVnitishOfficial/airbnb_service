import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";

const gateway = vi.fn();
const setSession = vi.fn();
vi.mock("@/lib/api/gateway", () => ({ gateway }));
vi.mock("@/lib/session", () => ({ setSession, forwardedFor: async () => "203.0.113.7" }));

const { POST } = await import("./route");

function signIn(
  body: unknown,
  headers: Record<string, string> = { "sec-fetch-site": "same-origin" },
) {
  return POST(
    new Request("http://localhost:3100/api/auth/signin", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

const valid = { email: "Ann@Example.com", password: "correct horse" };

beforeEach(() => {
  gateway.mockReset();
  setSession.mockReset();
});

describe("POST /api/auth/signin", () => {
  it("keeps the token in the session cookie and returns only the user", async () => {
    gateway
      .mockResolvedValueOnce({ data: "header.payload.signature" })
      .mockResolvedValueOnce({ data: { id: 7, username: "ann", email: "ann@example.com" } });

    const response = await signIn(valid);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(setSession).toHaveBeenCalledWith("header.payload.signature");
    expect(JSON.stringify(body)).not.toContain("header.payload.signature");
    expect(body.data).toEqual({ id: 7, username: "ann", email: "ann@example.com" });
    // The email is normalised, and the visitor's address reaches the gateway for rate limiting
    expect(gateway.mock.calls[0][1]).toMatchObject({
      body: { email: "ann@example.com", password: "correct horse" },
      forwardedFor: "203.0.113.7",
    });
  });

  it("passes the gateway's answer through, with Retry-After on a rate limit", async () => {
    gateway.mockRejectedValue(
      new ApiError(429, "RATE_LIMITED", "Too many requests", { retryAfter: 30 }),
    );
    const response = await signIn(valid);

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect((await response.json()).error.code).toBe("RATE_LIMITED");
    expect(setSession).not.toHaveBeenCalled();
  });

  it("refuses an invalid body before calling the gateway", async () => {
    const response = await signIn({ email: "not-an-email", password: "x" });
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_FAILED");
    expect(gateway).not.toHaveBeenCalled();
  });

  it("refuses a cross-site request (login CSRF)", async () => {
    const response = await signIn(valid, { "sec-fetch-site": "cross-site" });
    expect(response.status).toBe(403);
    expect(gateway).not.toHaveBeenCalled();
  });
});
