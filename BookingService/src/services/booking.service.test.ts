import { beforeEach, describe, expect, it, vi } from "vitest";

// Everything the service talks to (MySQL via Prisma, Redis, HotelService) is replaced,
// so these tests check the service's own decisions.
const tx = {};
vi.mock("../prisma/client", () => ({
  default: {
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    booking: { findFirst: vi.fn(async () => null) },
  },
}));
vi.mock("../repositories/booking.repository", () => ({
  checkBookingCreatorAndCurrentUserIsSame: vi.fn(),
  confirmBooking: vi.fn(),
  createBooking: vi.fn(async () => ({ id: 11 })),
  createIdempotencyKey: vi.fn(),
  finalizeIdempotencyKey: vi.fn(),
  getIdemPotencyKeyWithLock: vi.fn(),
  updateExpiryTimeOfCreatedBooking: vi.fn(),
}));
vi.mock("../api/hotel.api", () => ({
  getAvailableRooms: vi.fn(),
  updateBookingIdToRoom: vi.fn(),
}));
vi.mock("../config/redis.config", () => ({ redlock: { acquire: vi.fn() } }));
vi.mock("../config", () => ({ serverConfig: { LOCK_TTL: 1000 } }));
vi.mock("axios", () => ({ default: { post: vi.fn() } }));

import axios from "axios";
import { getAvailableRooms } from "../api/hotel.api";
import {
  checkBookingCreatorAndCurrentUserIsSame,
  confirmBooking,
  createBooking,
  finalizeIdempotencyKey,
  getIdemPotencyKeyWithLock,
} from "../repositories/booking.repository";
import { confirmBookingService, createBookingService } from "./booking.service";

const key = "key-1";
const pendingKey = { idemKey: key, bookingId: 11, finalized: false };

describe("confirmBookingService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getIdemPotencyKeyWithLock).mockResolvedValue(pendingKey as never);
    vi.mocked(checkBookingCreatorAndCurrentUserIsSame).mockResolvedValue(true);
    vi.mocked(confirmBooking).mockResolvedValue({ id: 11, status: "CONFIRMED" } as never);
  });

  it("confirms the owner's booking", async () => {
    await expect(confirmBookingService(key, "7")).resolves.toEqual({
      id: 11,
      status: "CONFIRMED",
    });
    expect(finalizeIdempotencyKey).toHaveBeenCalledWith(tx, key);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("rejects another user with 403 and never releases the owner's rooms", async () => {
    vi.mocked(checkBookingCreatorAndCurrentUserIsSame).mockResolvedValue(false);

    await expect(confirmBookingService(key, "8")).rejects.toMatchObject({ statusCode: 403 });
    expect(confirmBooking).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("rejects an unknown key with 404 and releases nothing", async () => {
    vi.mocked(getIdemPotencyKeyWithLock).mockResolvedValue(null as never);

    await expect(confirmBookingService(key, "7")).rejects.toMatchObject({ statusCode: 404 });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("rejects a finalized booking with 400 and releases nothing", async () => {
    vi.mocked(getIdemPotencyKeyWithLock).mockResolvedValue({
      ...pendingKey,
      finalized: true,
    } as never);

    await expect(confirmBookingService(key, "7")).rejects.toMatchObject({ statusCode: 400 });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("releases the rooms and reports the failure when the confirmation write fails", async () => {
    const failure = new Error("db down");
    vi.mocked(confirmBooking).mockRejectedValue(failure);

    await expect(confirmBookingService(key, "7")).rejects.toBe(failure);
    expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/rooms/release"), {
      bookingId: 11,
    });
  });

  it("still reports the original failure when the release also fails", async () => {
    const failure = new Error("db down");
    vi.mocked(confirmBooking).mockRejectedValue(failure);
    vi.mocked(axios.post).mockRejectedValue(new Error("hotel service down"));

    await expect(confirmBookingService(key, "7")).rejects.toBe(failure);
  });
});

describe("createBookingService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAvailableRooms).mockResolvedValue({
      data: [
        { id: 1, roomCategoryId: 3, dateOfAvailability: "2027-01-10", price: "2500.00" },
        { id: 2, roomCategoryId: 3, dateOfAvailability: "2027-01-11", price: "3000.00" },
        { id: 3, roomCategoryId: 3, dateOfAvailability: "2027-01-12", price: "3000.00" },
      ],
    });
  });

  it("stores the amount computed from room prices", async () => {
    await createBookingService({
      userId: 7,
      hotelId: 4,
      totalGuests: 2,
      checkInDate: "2027-01-10" as unknown as Date,
      checkOutDate: "2027-01-12" as unknown as Date,
      roomCategoryId: 3,
    });

    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, bookingAmount: 5500 }),
    );
  });
});
