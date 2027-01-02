import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";

const gateway = vi.fn();
const setSession = vi.fn();
vi.mock("@/lib/api/gateway", () => ({ gateway }));
vi.mock("@/lib/session", () => ({ setSession }));

const { POST } = await import("./route");

function signUp(body: unknown) {
  return POST(
    new Request("http://localhost:3100/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify(body),
    }),
  );
}

const valid = { username: "ann", email: "ann@example.com", password: "correct horse" };

beforeEach(() => {
  gateway.mockReset();
  setSession.mockReset();
});

describe("POST /api/auth/signup", () => {
  it("creates the account and signs in", async () => {
    gateway
      .mockResolvedValueOnce({ data: { id: 7, username: "ann" } })
      .mockResolvedValueOnce({ data: "header.payload.signature" });

    const response = await signUp(valid);
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(setSession).toHaveBeenCalledWith("header.payload.signature");
    expect(body.data).toEqual({ id: 7, username: "ann", email: "ann@example.com", signedIn: true });
  });

  it("still reports the new account when only the sign-in step fails", async () => {
    gateway
      .mockResolvedValueOnce({ data: { id: 7, username: "ann" } })
      .mockRejectedValueOnce(new ApiError(429, "RATE_LIMITED", "Too many requests"));

    const response = await signUp(valid);
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.data.signedIn).toBe(false);
    expect(setSession).not.toHaveBeenCalled();
  });

  it("passes a failed sign-up through", async () => {
    gateway.mockRejectedValueOnce(new ApiError(409, "CONFLICT", "Email taken"));
    const response = await signUp(valid);
    expect(response.status).toBe(409);
    expect(gateway).toHaveBeenCalledTimes(1);
  });

  it("refuses a password over bcrypt's 72 bytes, counted in bytes", async () => {
    const response = await signUp({ ...valid, password: "é".repeat(40) }); // 40 letters, 80 bytes
    expect(response.status).toBe(400);
    expect(gateway).not.toHaveBeenCalled();
  });
});
