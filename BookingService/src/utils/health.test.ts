import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { healthRouter } from "./health";

const appWith = (checks: Parameters<typeof healthRouter>[0], timeoutMs?: number) => {
  const app = express();
  app.use(healthRouter(checks, timeoutMs));
  return app;
};

describe("health routes", () => {
  it("/health answers without touching any dependency", async () => {
    const run = vi.fn(async () => {});
    const res = await request(appWith([{ name: "database", run }])).get("/health");

    expect(res.status).toBe(200);
    expect(run).not.toHaveBeenCalled();
  });

  it("/ready is 200 when every dependency answers", async () => {
    const res = await request(
      appWith([
        { name: "database", run: async () => {} },
        { name: "redis", run: async () => "PONG" },
      ]),
    ).get("/ready");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, checks: { database: "ok", redis: "ok" } });
  });

  it("/ready is 503 and names the failed dependency, without its error details", async () => {
    const res = await request(
      appWith([
        { name: "database", run: async () => {} },
        {
          name: "redis",
          run: async () => {
            throw new Error("connect ECONNREFUSED 10.0.0.9:6379");
          },
        },
      ]),
    ).get("/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks).toEqual({ database: "ok", redis: "failed" });
    expect(JSON.stringify(res.body)).not.toContain("10.0.0.9");
  });

  it("/ready counts a dependency that does not answer in time as failed", async () => {
    const hang = () => new Promise(() => {});
    const res = await request(appWith([{ name: "elasticsearch", run: hang }], 50)).get("/ready");

    expect(res.status).toBe(503);
    expect(res.body.checks).toEqual({ elasticsearch: "failed" });
  });
});
