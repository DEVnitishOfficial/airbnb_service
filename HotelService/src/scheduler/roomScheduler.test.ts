import { describe, expect, it, vi } from "vitest";

const findLatestDates = vi.hoisted(() => vi.fn());
const task = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));

vi.mock("node-cron", () => ({ default: { schedule: vi.fn(() => task) } }));
vi.mock("../config", () => ({ serverConfig: { ROOM_CRON: "* * * * *" } }));
vi.mock("../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));
vi.mock("../repositories/room.repository", () => ({
  default: vi.fn(function RoomRepository() {
    return { findLatestDatesForAllCategories: findLatestDates };
  }),
}));
vi.mock("../repositories/roomCategory.repository", () => ({
  default: vi.fn(function RoomCategoryRepository() {
    return {};
  }),
}));
vi.mock("../producers/roomGeneration.producer", () => ({ addRoomGenerationJobToQueue: vi.fn() }));

import cron from "node-cron";
import { startRoomSchedulerCronJob, stopRoomSchedulerCronJob } from "./roomScheduler";

describe("stopRoomSchedulerCronJob", () => {
  it("stops scheduling, then waits for the run in progress", async () => {
    await startRoomSchedulerCronJob();
    const scheduled = vi.mocked(cron.schedule).mock.calls[0][1] as () => Promise<void>;

    // A run still reading the room categories when the stop arrives
    let finishRun!: () => void;
    findLatestDates.mockImplementationOnce(
      () => new Promise((resolve) => (finishRun = () => resolve([]))),
    );
    const run = scheduled();

    let stopped = false;
    const stopping = stopRoomSchedulerCronJob().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(task.stop).toHaveBeenCalledTimes(1);
    expect(stopped).toBe(false);

    finishRun();
    await run;
    await stopping;
    expect(stopped).toBe(true);
  });

  it("starts no run for a tick that fires after the stop", async () => {
    await startRoomSchedulerCronJob();
    const calls = vi.mocked(cron.schedule).mock.calls;
    const scheduled = calls[calls.length - 1][1] as () => Promise<void>;
    findLatestDates.mockClear();

    await stopRoomSchedulerCronJob();
    // node-cron delivers a due tick on its own timer, which stop() does not cancel
    await scheduled();

    expect(findLatestDates).not.toHaveBeenCalled();
  });
});
