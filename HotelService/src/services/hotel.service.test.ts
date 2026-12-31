import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({
  create: vi.fn(async (data: object) => ({ id: 1, ...data })),
  update: vi.fn(async (id: number, data: object) => ({ id, ...data })),
}));
vi.mock("../repositories/hotel.repository", () => ({
  HotelRepository: vi.fn(function HotelRepository() {
    return repo;
  }),
}));

import { createHotelService, updateHotelService } from "./hotel.service";

// The routes validate bodies first; these tests show the service is safe on its
// own, even if a body with extra fields ever reaches it.
const smuggled = { rating: 1, ratingCount: 1, id: 999, deletedAt: new Date(), ownerId: 666 };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("hotel service writes only descriptive fields", () => {
  it("drops rating, id and other columns from an update", async () => {
    await updateHotelService(4, { name: "Sea View", ...smuggled } as never);
    expect(repo.update).toHaveBeenCalledWith(4, { name: "Sea View" });
  });

  it("drops them from a new hotel too", async () => {
    const hotel = { name: "Sea View", address: "1 Beach Rd", location: "Goa" };
    await createHotelService({ ...hotel, ...smuggled } as never, 7);
    expect(repo.create).toHaveBeenCalledWith({ ...hotel, ownerId: 7 });
  });
});
