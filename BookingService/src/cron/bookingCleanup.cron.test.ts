import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  booking: { findMany: vi.fn(), updateMany: vi.fn() },
}));
vi.mock("@prisma/client", () => ({
  PrismaClient: vi.fn(function PrismaClient() {
    return prisma;
  }),
}));
vi.mock("node-cron", () => ({ default: { schedule: vi.fn(() => ({ start: vi.fn() })) } }));
vi.mock("axios", () => ({ default: { post: vi.fn() } }));
vi.mock("../config", () => ({
  serverConfig: {
    INTERNAL_SERVICE_TOKEN: "internal-token-for-tests",
    HOTEL_SERVICE_URL: "http://hotel-service:3001/",
  },
}));

import axios from "axios";
import { RELEASE_BATCH_SIZE, releaseExpiredBookings } from "./bookingCleanup.cron";

const now = new Date("2027-01-10T10:00:00Z");
const releaseCall = (bookingId: number) => [
  "http://hotel-service:3001/api/v1/rooms/release",
  { bookingId },
  { headers: { "X-Internal-Token": "internal-token-for-tests" } },
];
const markReleased = (id: number) => ({
  where: { id, status: "EXPIRED", releaseAt: null },
  data: { releaseAt: expect.any(Date) },
});

beforeEach(() => {
  vi.clearAllMocks();
  prisma.booking.updateMany.mockResolvedValue({ count: 1 });
  prisma.booking.findMany.mockResolvedValue([{ id: 11 }]);
  vi.mocked(axios.post).mockResolvedValue({ data: {} });
});

describe("releaseExpiredBookings", () => {
  it("expires only bookings that are still pending and past their expiry", async () => {
    await releaseExpiredBookings(now);

    // A booking the guest confirmed meanwhile is no longer PENDING, so it never matches
    expect(prisma.booking.updateMany).toHaveBeenNthCalledWith(1, {
      where: { status: "PENDING", expiredAt: { lt: now } },
      data: { status: "EXPIRED" },
    });
  });

  it("frees the rooms of expired bookings not yet released, then records the release", async () => {
    await releaseExpiredBookings(now);

    expect(prisma.booking.findMany).toHaveBeenCalledWith({
      where: { status: "EXPIRED", releaseAt: null },
      select: { id: true },
      orderBy: { id: "asc" },
      take: RELEASE_BATCH_SIZE,
    });
    expect(axios.post).toHaveBeenCalledWith(...releaseCall(11));
    expect(prisma.booking.updateMany).toHaveBeenLastCalledWith(markReleased(11));
  });

  it("does not record a release that failed, so the next run retries it", async () => {
    prisma.booking.findMany.mockResolvedValue([{ id: 11 }, { id: 12 }]);
    vi.mocked(axios.post).mockRejectedValueOnce(new Error("hotel service down"));

    await releaseExpiredBookings(now);

    // 11 failed: not marked released. 12 still gets its turn.
    expect(prisma.booking.updateMany).not.toHaveBeenCalledWith(markReleased(11));
    expect(axios.post).toHaveBeenCalledWith(...releaseCall(12));
    expect(prisma.booking.updateMany).toHaveBeenCalledWith(markReleased(12));
  });

  it("retries an earlier failed release even when nothing new expired", async () => {
    prisma.booking.updateMany.mockResolvedValueOnce({ count: 0 });

    await releaseExpiredBookings(now);

    expect(axios.post).toHaveBeenCalledWith(...releaseCall(11));
  });
});
