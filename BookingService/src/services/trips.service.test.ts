import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  booking: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
}));
vi.mock("../prisma/client", () => ({ default: prisma }));
vi.mock("axios", () => ({ default: { post: vi.fn() } }));
const payments = vi.hoisted(() => ({ settlePaymentForClosedBooking: vi.fn() }));
vi.mock("./payment.service", () => payments);
vi.mock("../config", () => ({
  serverConfig: {
    INTERNAL_SERVICE_TOKEN: "internal-token-for-tests",
    HOTEL_SERVICE_URL: "http://hotel-service:3001/",
  },
}));
vi.mock("../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));

import axios from "axios";
import { cancelTripService, getTripService, listTripsService, toTripView } from "./trips.service";

const now = new Date("2027-01-10T10:00:00Z");

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    userId: 7,
    hotelId: 4,
    roomCategoryId: 3,
    checkInDate: new Date("2027-02-01T00:00:00Z"),
    checkOutDate: new Date("2027-02-03T00:00:00Z"),
    totalGuests: 2,
    bookingAmount: 550050,
    status: "CONFIRMED",
    expiredAt: new Date("2027-01-10T10:10:00Z"),
    createdAt: new Date("2027-01-10T10:00:00Z"),
    updatedAt: new Date("2027-01-10T10:00:00Z"),
    releaseAt: null,
    contactEmail: "guest@example.com",
    reviewReminderAt: null,
    idempotencyKey: { idemKey: "key" },
    ...overrides,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(axios.post).mockResolvedValue({ data: {} });
  prisma.booking.updateMany.mockResolvedValue({ count: 1 });
  prisma.booking.findFirst.mockResolvedValue(row({ status: "CANCELLED" }));
});

describe("toTripView", () => {
  it("shows calendar days and minor units, and no contact email", () => {
    const view = toTripView(row(), now);
    expect(view).toMatchObject({
      checkInDate: "2027-02-01",
      checkOutDate: "2027-02-03",
      bookingAmount: 550050,
      status: "CONFIRMED",
    });
    expect(view.payment).toBeNull();
    expect(view).not.toHaveProperty("contactEmail");
    expect(view).not.toHaveProperty("userId");
  });

  it("reports a hold past its expiry as expired before the cleanup job does", () => {
    const view = toTripView(
      row({ status: "PENDING", expiredAt: new Date("2027-01-10T09:59:00Z") }),
      now,
      true,
    );
    expect(view.status).toBe("EXPIRED");
    expect(view).not.toHaveProperty("idempotencyKey");
  });

  it("includes the confirm key only for a live hold, and only when asked", () => {
    expect(toTripView(row({ status: "PENDING" }), now, true).idempotencyKey).toBe("key");
    expect(toTripView(row({ status: "PENDING" }), now)).not.toHaveProperty("idempotencyKey");
    expect(toTripView(row(), now, true)).not.toHaveProperty("idempotencyKey");
  });

  it("reports a hold whose rooms were never held (no key yet) as failed", () => {
    const view = toTripView(row({ status: "PENDING", idempotencyKey: null }), now, true);
    expect(view.status).toBe("FAILED");
    expect(view).not.toHaveProperty("idempotencyKey");
  });
});

describe("toTripView payment", () => {
  it("shows the card payment's state, and nothing of Stripe", () => {
    const payment = { status: "SUCCEEDED", amount: 550050, currency: "gbp" };
    expect(toTripView(row({ payment }), now).payment).toEqual(payment);
  });
});

describe("listTripsService", () => {
  it("lists only the caller's bookings, a page at a time", async () => {
    prisma.booking.findMany.mockResolvedValue([row()]);
    prisma.booking.count.mockResolvedValue(21);

    const { trips, meta } = await listTripsService(7, 3, 10, now);

    expect(prisma.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 7 }, skip: 20, take: 10 }),
    );
    expect(prisma.booking.count).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(trips).toHaveLength(1);
    expect(trips[0]).not.toHaveProperty("idempotencyKey");
    expect(meta).toEqual({ page: 3, limit: 10, total: 21, totalPages: 3 });
  });
});

describe("getTripService", () => {
  it("answers 404 for another guest's booking", async () => {
    prisma.booking.findFirst.mockResolvedValue(null);
    await expect(getTripService(8, 11, now)).rejects.toMatchObject({ statusCode: 404 });
    expect(prisma.booking.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 11, userId: 8 } }),
    );
  });
});

describe("cancelTripService", () => {
  it("cancels only the caller's live booking before check-in, then frees its rooms", async () => {
    await cancelTripService(7, 11, now);

    expect(prisma.booking.updateMany).toHaveBeenNthCalledWith(1, {
      where: {
        id: 11,
        userId: 7,
        status: { in: ["PENDING", "CONFIRMED"] },
        checkInDate: { gt: now },
        OR: [{ status: "CONFIRMED" }, { expiredAt: { gt: now }, idempotencyKey: { isNot: null } }],
      },
      data: { status: "CANCELLED" },
    });
    expect(axios.post).toHaveBeenCalledWith(
      "http://hotel-service:3001/api/v1/rooms/release",
      { bookingId: 11 },
      expect.objectContaining({ timeout: 5000 }),
    );
    expect(prisma.booking.updateMany).toHaveBeenLastCalledWith({
      where: { id: 11, status: "CANCELLED", releaseAt: null },
      data: { releaseAt: expect.any(Date) },
    });
    // Its card payment is cancelled, or refunded if already taken
    expect(payments.settlePaymentForClosedBooking).toHaveBeenCalledWith(11);
  });

  it("still cancels when the release fails, leaving it for the cleanup job", async () => {
    vi.mocked(axios.post).mockRejectedValue(new Error("hotel down"));

    await expect(cancelTripService(7, 11, now)).resolves.toMatchObject({ status: "CANCELLED" });
    expect(prisma.booking.updateMany).toHaveBeenCalledTimes(1); // releaseAt not recorded
  });

  it.each([
    ["someone else's booking", null, 404, /not found/],
    ["already cancelled", row({ status: "CANCELLED" }), 409, /cancelled/],
    ["a lapsed hold", row({ status: "PENDING", expiredAt: now }), 409, /expired/],
    [
      "a hold whose rooms were never held",
      row({ status: "PENDING", idempotencyKey: null }),
      409,
      /didn't go through/,
    ],
    ["a stay that has started", row({ status: "CONFIRMED" }), 409, /started/],
  ])("refuses %s and frees nothing", async (_, booking, statusCode, message) => {
    prisma.booking.updateMany.mockResolvedValueOnce({ count: 0 });
    prisma.booking.findFirst.mockResolvedValue(booking);

    await expect(cancelTripService(7, 11, now)).rejects.toMatchObject({
      statusCode,
      message: expect.stringMatching(message),
    });
    expect(axios.post).not.toHaveBeenCalled();
    expect(payments.settlePaymentForClosedBooking).not.toHaveBeenCalled();
  });
});
