import { describe, expect, it, vi } from "vitest";

// Capture the job handler the worker is built with, instead of connecting to Redis
const captured = vi.hoisted(() => ({
  handler: undefined as undefined | ((job: unknown) => unknown),
}));
vi.mock("bullmq", () => ({
  Worker: vi.fn(function Worker(_queue: string, handler: (job: unknown) => unknown) {
    captured.handler = handler;
    return { on: vi.fn() };
  }),
}));
vi.mock("../config/redis.config", () => ({ getRedisConnObject: vi.fn() }));
vi.mock("../config/logger.config", () => ({ default: { info: vi.fn(), error: vi.fn() } }));
vi.mock("../services/roomGeneration.service", () => ({ generateRoomsService: vi.fn() }));
vi.mock("../queues/roomGeneration.queue", () => ({
  ROOM_GENERATION_QUEUE: "room-generation-queue",
}));

import { generateRoomsService } from "../services/roomGeneration.service";
import { ROOM_GENERATION_PAYLOAD } from "../producers/roomGeneration.producer";
import { setupRoomGenerationWorker } from "./roomGeneration.processors";

describe("room generation worker", () => {
  it("generates rooms from the payload the producer queued, not the whole job data", async () => {
    setupRoomGenerationWorker();
    const payload = {
      roomCategoryId: 2,
      startDate: "2027-02-01T00:00:00.000Z",
      endDate: "2027-02-05T00:00:00.000Z",
      batchSize: 100,
    };

    await captured.handler!({
      name: ROOM_GENERATION_PAYLOAD,
      data: { payload, correlationId: "c-1" },
    });

    expect(generateRoomsService).toHaveBeenCalledWith(payload);
  });
});
