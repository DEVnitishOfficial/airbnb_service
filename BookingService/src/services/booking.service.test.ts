import { beforeEach, describe, expect, it, vi } from "vitest";

// Everything the service talks to (MySQL via Prisma, Redis, HotelService) is replaced,
// so these tests check the service's own decisions.
const tx = { booking: { findUnique: vi.fn() } };
vi.mock("../prisma/client", () => ({
  default: {
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    booking: { findFirst: vi.fn(async () => null) },
  },
}));
vi.mock("../repositories/booking.repository", () => ({
  cancelBooking: vi.fn(async () => ({})),
  checkBookingCreatorAndCurrentUserIsSame: vi.fn(),
  confirmPendingBooking: vi.fn(),
  createBooking: vi.fn(async () => ({ id: 11 })),
  createIdempotencyKey: vi.fn(),
  finalizeIdempotencyKey: vi.fn(),
  getIdemPotencyKeyWithLock: vi.fn(),
}));
vi.mock("./bookingEmails", () => ({ sendBookingEmail: vi.fn(async () => {}) }));
vi.mock("../api/hotel.api", () => ({
  getAvailableRooms: vi.fn(),
  updateBookingIdToRoom: vi.fn(),
}));
const stripeClient = vi.hoisted(() => ({ paymentsEnabled: vi.fn(() => false) }));
vi.mock("../payments/stripe.client", () => stripeClient);
const lock = { release: vi.fn(async () => ({})) };
vi.mock("../config/redis.config", () => ({ redlock: { acquire: vi.fn(async () => lock) } }));
vi.mock("../config", () => ({
  serverConfig: { LOCK_TTL: 1000, INTERNAL_SERVICE_TOKEN: "internal-token-for-tests" },
}));
vi.mock("axios", () => ({
  default: {
    post: vi.fn(),
    isAxiosError: (e: unknown) => Boolean((e as { isAxiosError?: boolean })?.isAxiosError),
  },
}));

import axios from "axios";
import { getAvailableRooms, updateBookingIdToRoom } from "../api/hotel.api";
import { redlock } from "../config/redis.config";
import { ExecutionError } from "redlock";
import {
  cancelBooking,
  checkBookingCreatorAndCurrentUserIsSame,
  confirmPendingBooking,
  createBooking,
  createIdempotencyKey,
  finalizeIdempotencyKey,
  getIdemPotencyKeyWithLock,
} from "../repositories/booking.repository";
import PrismaClient from "../prisma/client";
import { sendBookingEmail } from "./bookingEmails";
import { confirmBookingService, createBookingService } from "./booking.service";

const key = "key-1";
const pendingKey = { idemKey: key, bookingId: 11, finalized: false };

describe("confirmBookingService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getIdemPotencyKeyWithLock).mockResolvedValue(pendingKey as never);
    vi.mocked(checkBookingCreatorAndCurrentUserIsSame).mockResolvedValue(true);
    vi.mocked(confirmPendingBooking).mockResolvedValue({ id: 11, status: "CONFIRMED" } as never);
  });

  it("confirms the owner's booking", async () => {
    await expect(confirmBookingService(key, "7")).resolves.toEqual({
      id: 11,
      status: "CONFIRMED",
    });
    expect(finalizeIdempotencyKey).toHaveBeenCalledWith(tx, key);
    expect(axios.post).not.toHaveBeenCalled();
    expect(sendBookingEmail).toHaveBeenCalledWith("confirmed", { id: 11, status: "CONFIRMED" });
  });

  it("refuses to confirm by key alone while card payment is on", async () => {
    stripeClient.paymentsEnabled.mockReturnValueOnce(true);

    await expect(confirmBookingService(key, "7")).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringMatching(/by card/),
    });
    expect(confirmPendingBooking).not.toHaveBeenCalled();
    expect(sendBookingEmail).not.toHaveBeenCalled();
  });

  it("mails nothing when the confirmation fails", async () => {
    vi.mocked(confirmPendingBooking).mockResolvedValue(null as never);
    tx.booking.findUnique.mockResolvedValue({ id: 11, status: "EXPIRED" });

    await expect(confirmBookingService(key, "7")).rejects.toMatchObject({ statusCode: 409 });
    expect(sendBookingEmail).not.toHaveBeenCalled();
  });

  it("rejects another user with 403 and never releases the owner's rooms", async () => {
    vi.mocked(checkBookingCreatorAndCurrentUserIsSame).mockResolvedValue(false);

    await expect(confirmBookingService(key, "8")).rejects.toMatchObject({ statusCode: 403 });
    expect(confirmPendingBooking).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("rejects an unknown key with 404 and releases nothing", async () => {
    vi.mocked(getIdemPotencyKeyWithLock).mockResolvedValue(null as never);

    await expect(confirmBookingService(key, "7")).rejects.toMatchObject({ statusCode: 404 });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("answers a repeated confirmation with the booking, and mails only once", async () => {
    vi.mocked(getIdemPotencyKeyWithLock).mockResolvedValue({
      ...pendingKey,
      finalized: true,
    } as never);
    tx.booking.findUnique.mockResolvedValue({ id: 11, status: "CONFIRMED" });

    await expect(confirmBookingService(key, "7")).resolves.toEqual({
      id: 11,
      status: "CONFIRMED",
    });
    expect(confirmPendingBooking).not.toHaveBeenCalled();
    expect(sendBookingEmail).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("reports a confirmed booking cancelled since with 409", async () => {
    vi.mocked(getIdemPotencyKeyWithLock).mockResolvedValue({
      ...pendingKey,
      finalized: true,
    } as never);
    tx.booking.findUnique.mockResolvedValue({ id: 11, status: "CANCELLED" });

    await expect(confirmBookingService(key, "7")).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringMatching(/cancelled/),
    });
  });

  it("checks the owner before answering a repeated confirmation", async () => {
    vi.mocked(getIdemPotencyKeyWithLock).mockResolvedValue({
      ...pendingKey,
      finalized: true,
    } as never);
    vi.mocked(checkBookingCreatorAndCurrentUserIsSame).mockResolvedValue(false);

    await expect(confirmBookingService(key, "8")).rejects.toMatchObject({ statusCode: 403 });
    expect(tx.booking.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ["expired by the cleanup job", { status: "EXPIRED" }, /expired/],
    ["cancelled", { status: "CANCELLED" }, /cancelled/],
    ["already confirmed", { status: "CONFIRMED" }, /confirmed/],
    ["still pending but past its expiry", { status: "PENDING" }, /expired, please book again/],
  ])("refuses a booking that is %s with 409, and releases nothing", async (_, booking, message) => {
    vi.mocked(confirmPendingBooking).mockResolvedValue(null);
    tx.booking.findUnique.mockResolvedValue({ id: 11, ...booking });

    await expect(confirmBookingService(key, "7")).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringMatching(message),
    });
    expect(finalizeIdempotencyKey).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("asks to confirm only a pending, unexpired booking", async () => {
    await confirmBookingService(key, "7");
    expect(confirmPendingBooking).toHaveBeenCalledWith(tx, 11, expect.any(Date));
  });

  it("reports a failed confirmation write and keeps the rooms reserved for a retry", async () => {
    const failure = new Error("db down");
    vi.mocked(confirmPendingBooking).mockRejectedValueOnce(failure);

    await expect(confirmBookingService(key, "7")).rejects.toBe(failure);
    expect(finalizeIdempotencyKey).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("keeps the rooms reserved when finalizing the key fails", async () => {
    // The transaction rolls the booking back to PENDING, so its rooms must stay held
    const failure = new Error("db down");
    vi.mocked(finalizeIdempotencyKey).mockRejectedValueOnce(failure);

    await expect(confirmBookingService(key, "7")).rejects.toBe(failure);
    expect(axios.post).not.toHaveBeenCalled();
  });
});

describe("createBookingService", () => {
  const input = {
    userId: 7,
    contactEmail: "guest@example.com",
    hotelId: 4,
    totalGuests: 2,
    roomCategoryId: 3,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // HotelService's inclusive range also returns the check-out day (room 3)
    vi.mocked(getAvailableRooms).mockResolvedValue({
      data: [
        { id: 1, roomCategoryId: 3, dateOfAvailability: "2027-01-10", price: "2500.00" },
        { id: 2, roomCategoryId: 3, dateOfAvailability: "2027-01-11", price: "3000.50" },
        { id: 3, roomCategoryId: 3, dateOfAvailability: "2027-01-12", price: "3000.00" },
      ],
    });
  });

  it("stores the contact email and mails the pending booking", async () => {
    await createBookingService({
      ...input,
      checkInDate: "2027-01-10" as unknown as Date,
      checkOutDate: "2027-01-12" as unknown as Date,
    });

    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ contactEmail: "guest@example.com" }),
    );
    expect(sendBookingEmail).toHaveBeenCalledWith("pending", { id: 11 });
  });

  it("prices and reserves only the nights of the stay, in minor units", async () => {
    await createBookingService({
      ...input,
      checkInDate: "2027-01-10" as unknown as Date,
      checkOutDate: "2027-01-12" as unknown as Date,
    });

    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, bookingAmount: 550050 }),
    );
    expect(updateBookingIdToRoom).toHaveBeenCalledWith(11, [1, 2]);
  });

  it("locks each room of the stay, so overlapping stays contend for the shared rooms", async () => {
    await createBookingService({
      ...input,
      checkInDate: "2027-01-10" as unknown as Date,
      checkOutDate: "2027-01-12" as unknown as Date,
    });

    expect(redlock.acquire).toHaveBeenCalledWith(["room:1", "room:2"], 1000);
    expect(lock.release).toHaveBeenCalledTimes(1);
  });

  it("cancels the booking with 409 when HotelService finds a room already taken", async () => {
    vi.mocked(updateBookingIdToRoom).mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 409 },
    });

    await expect(
      createBookingService({
        ...input,
        checkInDate: "2027-01-10" as unknown as Date,
        checkOutDate: "2027-01-12" as unknown as Date,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(cancelBooking).toHaveBeenCalledWith(11);
    expect(createIdempotencyKey).not.toHaveBeenCalled();
    expect(lock.release).toHaveBeenCalledTimes(1);
  });

  it("keeps the booking PENDING, with its expiry, when the reservation outcome is unknown", async () => {
    // A reset connection: HotelService may have committed the assignment
    vi.mocked(updateBookingIdToRoom).mockRejectedValueOnce({
      isAxiosError: true,
      code: "ECONNRESET",
    });

    await expect(
      createBookingService({
        ...input,
        checkInDate: "2027-01-10" as unknown as Date,
        checkOutDate: "2027-01-12" as unknown as Date,
      }),
    ).rejects.toMatchObject({ statusCode: 500 });
    // Not cancelled, so the cleanup cron (which only scans PENDING) still frees the rooms
    expect(cancelBooking).not.toHaveBeenCalled();
    // No key, so the guest can neither confirm nor cancel a booking with unknown rooms
    expect(createIdempotencyKey).not.toHaveBeenCalled();
    expect(lock.release).toHaveBeenCalledTimes(1);
  });

  it("creates the confirmation key only after the rooms are held", async () => {
    await createBookingService({
      ...input,
      checkInDate: "2027-01-10" as unknown as Date,
      checkOutDate: "2027-01-12" as unknown as Date,
    });

    expect(createIdempotencyKey).toHaveBeenCalledWith(expect.any(String), 11);
    expect(vi.mocked(updateBookingIdToRoom).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(createIdempotencyKey).mock.invocationCallOrder[0],
    );
  });

  it("writes the expiry with the booking, so a later failure is still cleaned up", async () => {
    const before = Date.now();
    await createBookingService({
      ...input,
      checkInDate: "2027-01-10" as unknown as Date,
      checkOutDate: "2027-01-12" as unknown as Date,
    });

    const { expiredAt } = vi.mocked(createBooking).mock.calls[0][0] as { expiredAt: Date };
    expect(expiredAt.getTime()).toBeGreaterThanOrEqual(before + 10 * 60 * 1000);
  });

  it("checks for duplicates only among live bookings, so a cancelled attempt can retry", async () => {
    await createBookingService({
      ...input,
      checkInDate: "2027-01-10" as unknown as Date,
      checkOutDate: "2027-01-12" as unknown as Date,
    });

    expect(PrismaClient.booking.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN"] },
        userId: 7,
      }),
    });
  });

  it("answers with the hold's price and expiry, so the guest can see the countdown", async () => {
    const expiredAt = new Date("2027-01-01T10:10:00Z");
    vi.mocked(createBooking).mockResolvedValueOnce({
      id: 11,
      bookingAmount: 550050,
      expiredAt,
    } as never);

    const result = await createBookingService({
      ...input,
      checkInDate: "2027-01-10" as unknown as Date,
      checkOutDate: "2027-01-12" as unknown as Date,
    });

    expect(result).toMatchObject({
      bookingId: 11,
      bookingAmount: 550050,
      expiresAt: "2027-01-01T10:10:00.000Z",
    });
  });

  it("refuses a second live booking for the same stay with 409", async () => {
    vi.mocked(PrismaClient.booking.findFirst).mockResolvedValueOnce({ id: 5 } as never);

    await expect(
      createBookingService({
        ...input,
        checkInDate: "2027-01-10" as unknown as Date,
        checkOutDate: "2027-01-12" as unknown as Date,
      }),
    ).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(/trips/) });
    expect(createBooking).not.toHaveBeenCalled();
  });

  it("returns 409 and writes nothing when the room locks are held by another request", async () => {
    vi.mocked(redlock.acquire).mockRejectedValueOnce(new ExecutionError("busy", []));

    await expect(
      createBookingService({
        ...input,
        checkInDate: "2027-01-10" as unknown as Date,
        checkOutDate: "2027-01-12" as unknown as Date,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(createBooking).not.toHaveBeenCalled();
  });

  it("rejects a stay longer than the limit before calling HotelService", async () => {
    await expect(
      createBookingService({
        ...input,
        checkInDate: "2027-01-01" as unknown as Date,
        checkOutDate: "9999-12-31" as unknown as Date,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(getAvailableRooms).not.toHaveBeenCalled();
  });

  it("uses the same normalized dates for availability, pricing and the stored booking", async () => {
    await createBookingService({
      ...input,
      checkInDate: "2027-01-10T12:00:00Z" as unknown as Date,
      checkOutDate: "2027-01-12T12:00:00Z" as unknown as Date,
    });

    const midnightIn = new Date("2027-01-10T00:00:00.000Z");
    const midnightOut = new Date("2027-01-12T00:00:00.000Z");
    expect(getAvailableRooms).toHaveBeenCalledWith(3, midnightIn, midnightOut);
    expect(createBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        checkInDate: midnightIn,
        checkOutDate: midnightOut,
        bookingAmount: 550050,
      }),
    );
  });

  it("rejects a stay with a missing night before locking or writing anything", async () => {
    vi.mocked(getAvailableRooms).mockResolvedValue({
      data: [{ id: 1, roomCategoryId: 3, dateOfAvailability: "2027-01-10", price: "2500.00" }],
    });

    await expect(
      createBookingService({
        ...input,
        checkInDate: "2027-01-10" as unknown as Date,
        checkOutDate: "2027-01-12" as unknown as Date,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(redlock.acquire).not.toHaveBeenCalled();
    expect(createBooking).not.toHaveBeenCalled();
  });
});
