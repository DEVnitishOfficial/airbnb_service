import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  booking: { findMany: vi.fn(), updateMany: vi.fn() },
  $disconnect: vi.fn(),
}));
const task = vi.hoisted(() => ({ stop: vi.fn() }));
vi.mock("@prisma/client", () => ({
  PrismaClient: vi.fn(function PrismaClient() {
    return prisma;
  }),
}));
vi.mock("node-cron", () => ({ default: { schedule: vi.fn(() => task) } }));
vi.mock("../services/bookingEmails", () => ({ sendBookingEmail: vi.fn(async () => {}) }));
vi.mock("axios", () => ({ default: { post: vi.fn() } }));
vi.mock("../config", () => ({
  serverConfig: {
    INTERNAL_SERVICE_TOKEN: "internal-token-for-tests",
    HOTEL_SERVICE_URL: "http://hotel-service:3001/",
  },
}));

import axios from "axios";
import cron from "node-cron";
import { sendBookingEmail } from "../services/bookingEmails";
import {
  RELEASE_BATCH_SIZE,
  releaseExpiredBookings,
  startBookingCleanupCronJob,
  stopBookingCleanupCronJob,
} from "./bookingCleanup.cron";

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
  it("mails the guest once their expired booking's rooms are freed", async () => {
    await releaseExpiredBookings(now);
    expect(sendBookingEmail).toHaveBeenCalledWith("expired", { id: 11 });
  });

  it("does not mail again when another run already recorded the release", async () => {
    prisma.booking.updateMany
      .mockResolvedValueOnce({ count: 0 }) // nothing newly expired
      .mockResolvedValueOnce({ count: 0 }); // release already recorded
    await releaseExpiredBookings(now);
    expect(sendBookingEmail).not.toHaveBeenCalled();
  });

  it("does not mail while the release keeps failing", async () => {
    vi.mocked(axios.post).mockRejectedValue(new Error("hotel down"));
    await releaseExpiredBookings(now);
    expect(sendBookingEmail).not.toHaveBeenCalled();
  });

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
      select: {
        id: true,
        hotelId: true,
        checkInDate: true,
        checkOutDate: true,
        bookingAmount: true,
        expiredAt: true,
        contactEmail: true,
      },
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

describe("stopBookingCleanupCronJob", () => {
  it("stops scheduling, waits for the run in progress, then closes the database client", async () => {
    startBookingCleanupCronJob();
    const scheduled = vi.mocked(cron.schedule).mock.calls[0][1] as () => Promise<void>;

    // A run that is still expiring bookings when the stop arrives
    let finishExpiring!: () => void;
    prisma.booking.updateMany.mockImplementationOnce(
      () => new Promise((resolve) => (finishExpiring = () => resolve({ count: 1 }))),
    );
    const run = scheduled();

    let stopped = false;
    const stopping = stopBookingCleanupCronJob().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(task.stop).toHaveBeenCalledTimes(1);
    expect(stopped).toBe(false);
    expect(prisma.$disconnect).not.toHaveBeenCalled();

    finishExpiring();
    await run;
    await stopping;
    // The run finished its work, including freeing the rooms, before the client closed
    expect(axios.post).toHaveBeenCalledWith(...releaseCall(11));
    expect(prisma.$disconnect).toHaveBeenCalledTimes(1);
  });

  it("starts no run for a tick that fires after the stop", async () => {
    startBookingCleanupCronJob();
    const calls = vi.mocked(cron.schedule).mock.calls;
    const scheduled = calls[calls.length - 1][1] as () => Promise<void>;

    await stopBookingCleanupCronJob();
    // node-cron delivers a due tick on its own timer, which stop() does not cancel
    await scheduled();

    expect(prisma.booking.updateMany).not.toHaveBeenCalled();
  });
});
