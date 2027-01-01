import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({ serverConfig: { INTERNAL_SERVICE_TOKEN: "t".repeat(32) } }));

import { internalHeaders } from "../api/internalHeaders";
import { attachCorrelationIdMiddleware, correlationIdFrom } from "./correlation.middleware";

const app = express();
app.use(attachCorrelationIdMiddleware);
// Answers with the headers this service would send to HotelService
app.get("/calls", (_req, res) => {
  res.json(internalHeaders());
});

describe("correlation id", () => {
  it("keeps the gateway's id, returns it, and forwards it to other services", async () => {
    const res = await request(app).get("/calls").set("X-Correlation-ID", "trace-0001");
    expect(res.headers["x-correlation-id"]).toBe("trace-0001");
    expect(res.body["X-Correlation-ID"]).toBe("trace-0001");
    expect(res.body["X-Internal-Token"]).toBe("t".repeat(32));
  });

  it("makes a new id when none or a malformed one is sent", async () => {
    const res = await request(app).get("/calls").set("X-Correlation-ID", "bad id\twith tab");
    expect(res.headers["x-correlation-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(correlationIdFrom(undefined)).toMatch(/^[0-9a-f-]{36}$/);
    expect(correlationIdFrom("x".repeat(65))).not.toBe("x".repeat(65));
  });

  it("sends no correlation header outside a request, e.g. from the cron", () => {
    expect(internalHeaders()).toEqual({ "X-Internal-Token": "t".repeat(32) });
  });
});
