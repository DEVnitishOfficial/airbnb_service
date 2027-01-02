import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
// The request this server is answering, as next/headers gives it
const incoming = vi.hoisted(() => new Headers());
vi.mock("next/headers", () => ({ headers: async () => incoming }));

const { gateway } = await import("./gateway");
const { ApiError } = await import("./errors");

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("gateway", () => {
  it("returns validated data and meta, and sends the token and visitor address", async () => {
    incoming.set("x-forwarded-for", "203.0.113.7");
    fetchMock.mockResolvedValue(
      reply(200, {
        success: true,
        data: [{ id: "4" }],
        meta: { page: 1, limit: 12, total: 1, totalPages: 1 },
      }),
    );
    const result = await gateway("/things", {
      schema: z.array(z.object({ id: z.coerce.number() })),
      token: "jwt",
    });

    expect(result).toEqual({
      data: [{ id: 4 }],
      meta: { page: 1, limit: 12, total: 1, totalPages: 1 },
    });
    const [url, init] = fetchMock.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(url).toBe("http://localhost:3000/things");
    expect(headers.Authorization).toBe("Bearer jwt");
    expect(headers["X-Forwarded-For"]).toBe("203.0.113.7");
    expect(headers["X-Correlation-ID"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("turns the error envelope into an ApiError with code, retry time and reference", async () => {
    fetchMock.mockResolvedValue(
      reply(
        429,
        { success: false, message: "Too many requests", error: { code: "RATE_LIMITED" } },
        { "Retry-After": "42", "X-Correlation-ID": "abc-123-reference" },
      ),
    );
    const error = await gateway("/signin", { method: "POST", body: {}, schema: z.string() }).catch(
      (e) => e,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      retryAfter: 42,
      reference: "abc-123-reference",
    });
  });

  it("maps a status without an envelope to its code", async () => {
    fetchMock.mockResolvedValue(new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(gateway("/x", { schema: z.unknown() })).rejects.toMatchObject({
      status: 502,
      code: "UNAVAILABLE",
    });
  });

  it("reports an unreachable gateway as UNAVAILABLE, without its address", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed: connect ECONNREFUSED 10.0.0.5:3000"));
    const error = await gateway("/x", { schema: z.unknown() }).catch((e) => e);

    expect(error).toMatchObject({ status: 503, code: "UNAVAILABLE" });
    expect(error.message).not.toContain("10.0.0.5");
  });

  it("refuses a success whose data has the wrong shape", async () => {
    fetchMock.mockResolvedValue(reply(200, { success: true, data: { unexpected: true } }));
    await expect(gateway("/x", { schema: z.array(z.string()) })).rejects.toMatchObject({
      status: 502,
      code: "INTERNAL_ERROR",
    });
  });
});
