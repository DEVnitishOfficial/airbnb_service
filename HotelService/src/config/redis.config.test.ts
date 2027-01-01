import { describe, expect, it, vi } from "vitest";

vi.mock("ioredis", () => ({ default: vi.fn() }));

import { redisRetryDelay } from "./redis.config";

describe("redisRetryDelay", () => {
  it("backs off exponentially and stops growing at 10s", () => {
    expect([1, 2, 3, 4].map(redisRetryDelay)).toEqual([200, 400, 800, 1600]);
    expect(redisRetryDelay(30)).toBe(10_000);
  });
});
