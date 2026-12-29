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
  serverConfig: { INTERNAL_SERVICE_TOKEN: "internal-token-for-tests" },
}));

import axios from "axios";
import { releaseExpiredBookings } from "./bookingCleanup.cron";

const now = new Date("2027-01-10T10:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  prisma.booking.findMany.mockResolvedValue([{ id: 11 }]);
});

describe("releaseExpiredBookings", () => {
  it("expires a pending booking with a conditional update, then frees its rooms", async () => {
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });

    await releaseExpiredBookings(now);

    expect(prisma.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 11, status: "PENDING", expiredAt: { lt: now } },
      data: { status: "EXPIRED", releaseAt: expect.any(Date) },
    });
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining("/rooms/release"),
      { bookingId: 11 },
      { headers: { "X-Internal-Token": "internal-token-for-tests" } },
    );
  });

  it("leaves the rooms alone when the guest confirmed after the list was read", async () => {
    // The booking was PENDING when listed, but the conditional update now matches nothing
    prisma.booking.updateMany.mockResolvedValue({ count: 0 });

    await releaseExpiredBookings(now);

    expect(axios.post).not.toHaveBeenCalled();
  });
});
