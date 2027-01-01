import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  assertInternalToken,
  INTERNAL_TOKEN_HEADER,
  MIN_INTERNAL_TOKEN_BYTES,
  requireInternalToken,
} from "./internalToken.middleware";

const token = "t".repeat(MIN_INTERNAL_TOKEN_BYTES);

function appWith(expected: string) {
  const app = express();
  app.use(requireInternalToken(expected));
  app.all(/.*/, (_req, res) => {
    res.status(200).json({ reached: true });
  });
  return app;
}

describe("requireInternalToken", () => {
  const app = appWith(token);

  it("lets a request with the internal token through", async () => {
    const res = await request(app).post("/api/v1/anything").set(INTERNAL_TOKEN_HEADER, token);
    expect(res.status).toBe(200);
  });

  it.each([
    ["no token", undefined],
    ["a wrong token", "w".repeat(MIN_INTERNAL_TOKEN_BYTES)],
    ["a prefix of the token", token.slice(0, -1)],
    ["an empty token", ""],
  ])("rejects a request with %s with 401", async (_, sent) => {
    const req = request(app).post("/api/v1/anything");
    if (sent !== undefined) req.set(INTERNAL_TOKEN_HEADER, sent);
    const res = await req;
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      success: false,
      message: "Unauthorized",
      error: { code: "UNAUTHORIZED" },
    });
  });

  it.each(["/api/v1/ping", "/api/v1/ping/health", "/api/v2/ping/"])(
    "leaves the liveness check GET %s open",
    async (path) => {
      expect((await request(app).get(path)).status).toBe(200);
    },
  );

  it.each([
    ["POST to ping", "post", "/api/v1/ping"],
    ["a path that only starts like ping", "get", "/api/v1/pingx"],
    ["a path below health", "get", "/api/v1/ping/health/x"],
  ])("still requires the token for %s", async (_, method, path) => {
    const res = await (method === "post" ? request(app).post(path) : request(app).get(path));
    expect(res.status).toBe(401);
  });

  it("rejects everything when no usable token is configured, even an empty header", async () => {
    const res = await request(appWith("")).post("/api/v1/anything").set(INTERNAL_TOKEN_HEADER, "");
    expect(res.status).toBe(401);
  });
});

describe("assertInternalToken", () => {
  it.each([undefined, "", "s".repeat(MIN_INTERNAL_TOKEN_BYTES - 1)])(
    "refuses to start with %s",
    (value) => {
      expect(() => assertInternalToken(value)).toThrow(/INTERNAL_SERVICE_TOKEN/);
    },
  );

  it("accepts a token of the minimum length", () => {
    expect(assertInternalToken(token)).toBe(token);
  });
});
