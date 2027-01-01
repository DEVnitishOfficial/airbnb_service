import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({
  findRoomsByCategoryAndDateRange: vi.fn(),
  createForLiveCategory: vi.fn(
    async (_hotelId: number, _categoryId: number, _rooms: { dateOfAvailability: Date }[]) => true,
  ),
}));
vi.mock("../repositories/room.repository", () => ({
  default: vi.fn(function RoomRepository() {
    return repo;
  }),
}));
vi.mock("../repositories/roomCategory.repository", () => ({
  default: vi.fn(function RoomCategoryRepository() {
    return {};
  }),
}));
vi.mock("../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));

import { RoomGenerationJobSchema } from "../dto/roomGeneration.dto";
import { processDateBatch } from "./roomGeneration.service";
import type RoomCategory from "../db/models/roomCategory";

const category = { id: 2, hotelId: 1, price: 2500, roomCount: 3 } as RoomCategory;

beforeEach(() => {
  repo.findRoomsByCategoryAndDateRange.mockReset();
  repo.createForLiveCategory.mockReset().mockResolvedValue(true);
});

describe("RoomGenerationJobSchema", () => {
  const job = {
    roomCategoryId: 2,
    startDate: "2027-02-01T00:00:00.000Z",
    endDate: "2027-02-05T00:00:00.000Z",
  };

  it("accepts a whole number of days per batch", () => {
    expect(RoomGenerationJobSchema.safeParse({ ...job, batchSize: 7 }).success).toBe(true);
  });

  it("rejects a fractional batch size, which would never advance the date", () => {
    expect(RoomGenerationJobSchema.safeParse({ ...job, batchSize: 0.5 }).success).toBe(false);
  });
});

describe("processDateBatch", () => {
  it("looks up existing rows from UTC midnight, so a start with a time of day finds that day's row", async () => {
    // The first day already has its row
    repo.findRoomsByCategoryAndDateRange.mockResolvedValue([{ dateOfAvailability: "2027-01-01" }]);

    await processDateBatch(
      category,
      new Date("2027-01-01T10:00:00Z"),
      new Date("2027-01-03T10:00:00Z"),
    );

    expect(repo.findRoomsByCategoryAndDateRange).toHaveBeenCalledWith(
      2,
      new Date("2027-01-01T00:00:00Z"),
      new Date("2027-01-03T10:00:00Z"),
    );
    const created = repo.createForLiveCategory.mock.calls[0][2] as { dateOfAvailability: Date }[];
    const days = created.map((r) => r.dateOfAvailability.toISOString().slice(0, 10));
    expect(days).toEqual(["2027-01-02"]); // January 1 is not created a second time
  });

  it("gives each new night the category's full room count", async () => {
    repo.findRoomsByCategoryAndDateRange.mockResolvedValue([]);

    await processDateBatch(
      category,
      new Date("2027-01-01T00:00:00Z"),
      new Date("2027-01-02T00:00:00Z"),
    );

    expect(repo.createForLiveCategory.mock.calls[0][2]).toEqual([
      expect.objectContaining({ totalCount: 3, availableCount: 3, roomCategoryId: 2 }),
    ]);
  });

  it("creates nothing and reports retired when the category was deleted meanwhile", async () => {
    repo.findRoomsByCategoryAndDateRange.mockResolvedValue([]);
    repo.createForLiveCategory.mockResolvedValue(false);

    const result = await processDateBatch(
      category,
      new Date("2027-01-01T00:00:00Z"),
      new Date("2027-01-03T00:00:00Z"),
    );

    expect(repo.createForLiveCategory).toHaveBeenCalledWith(1, 2, expect.any(Array));
    expect(result).toEqual({ roomsCreated: 0, dateProcessed: 2, retired: true });
  });
});
