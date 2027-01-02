import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  booking: { findMany: vi.fn(), updateMany: vi.fn() },
  payment: { findMany: vi.fn() },
}));
const payments = vi.hoisted(() => ({
  applySucceededIntent: vi.fn(),
  cancelOpenPayment: vi.fn(),
  settlePaymentForClosedBooking: vi.fn(),
  PAYMENT_GRACE_MS: 5 * 60 * 1000,
}));
const stripeApi = vi.hoisted(() => ({ paymentIntents: { retrieve: vi.fn() } }));
const stripeClient = vi.hoisted(() => ({
  paymentsEnabled: vi.fn(() => true),
  stripe: () => stripeApi,
}));
vi.mock("../services/payment.service", () => payments);
vi.mock("../payments/stripe.client", () => stripeClient);
// The run lock: free unless a test says another instance holds it
const lock = vi.hoisted(() => ({ release: vi.fn(async () => {}) }));
const redlock = vi.hoisted(() => ({ acquire: vi.fn() }));
const task = vi.hoisted(() => ({ stop: vi.fn() }));
vi.mock("../prisma/client", () => ({ default: prisma }));
vi.mock("../config/redis.config", () => ({ redlock }));
vi.mock("node-cron", () => ({ default: { schedule: vi.fn(() => task) } }));
vi.mock("../services/bookingEmails", () => ({ sendBookingEmail: vi.fn(async () => true) }));
vi.mock("axios", () => ({ default: { post: vi.fn() } }));
vi.mock("../config", () => ({
  serverConfig: {
    INTERNAL_SERVICE_TOKEN: "internal-token-for-tests",
    HOTEL_SERVICE_URL: "http://hotel-service:3001/",
  },
}));

import axios from "axios";
import { ExecutionError } from "redlock";
import cron from "node-cron";
import { sendBookingEmail } from "../services/bookingEmails";
import {
  RELEASE_BATCH_SIZE,
  releaseExpiredBookings,
  sendReviewReminders,
  startBookingCleanupCronJob,
  stopBookingCleanupCronJob,
  withCleanupLock,
} from "./bookingCleanup.cron";

const now = new Date("2027-01-10T10:00:00Z");
const releaseCall = (bookingId: number) => [
  "http://hotel-service:3001/api/v1/rooms/release",
  { bookingId },
  { headers: { "X-Internal-Token": "internal-token-for-tests" }, timeout: 5000 },
];
const markReleased = (id: number) => ({
  where: { id, status: "EXPIRED", releaseAt: null },
  data: { releaseAt: expect.any(Date) },
});

beforeEach(() => {
  vi.clearAllMocks();
  redlock.acquire.mockResolvedValue(lock);
  prisma.booking.updateMany.mockResolvedValue({ count: 1 });
  // One expired booking to release; no cancelled ones unless a test adds them
  prisma.booking.findMany.mockImplementation(async ({ where }) =>
    where.status === "EXPIRED" ? [{ id: 11 }] : [],
  );
  prisma.payment.findMany.mockResolvedValue([]);
  stripeClient.paymentsEnabled.mockReturnValue(true);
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
      where: {
        status: "PENDING",
        expiredAt: { lt: now },
        // A hold with a card payment that could still succeed waits for step 1b
        OR: [
          { payment: { is: null } },
          { payment: { status: { notIn: ["PENDING", "SUCCEEDED"] } } },
        ],
      },
      data: { status: "EXPIRED" },
    });
  });
});

describe("card payments in the cleanup run", () => {
  const lapsedHold = (status: "PENDING" | "SUCCEEDED") => ({
    id: 31,
    payment: { id: 5, intentId: "pi_31", status },
  });
  const withLapsed = (hold: ReturnType<typeof lapsedHold>) =>
    prisma.booking.findMany.mockImplementation(async ({ where }) =>
      where.status === "PENDING" ? [hold] : [],
    );

  it("looks at paid holds only a grace period after their expiry", async () => {
    await releaseExpiredBookings(now);
    expect(prisma.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "PENDING",
          expiredAt: { lt: new Date("2027-01-10T09:55:00Z") },
          payment: { status: { in: ["PENDING", "SUCCEEDED"] } },
        },
      }),
    );
  });

  it("expires a lapsed hold once its payment is cancelled", async () => {
    withLapsed(lapsedHold("PENDING"));
    payments.cancelOpenPayment.mockResolvedValue(true);

    await releaseExpiredBookings(now);

    expect(payments.cancelOpenPayment).toHaveBeenCalledWith({
      id: 5,
      intentId: "pi_31",
      status: "PENDING",
    });
    expect(prisma.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 31, status: "PENDING" },
      data: { status: "EXPIRED" },
    });
  });

  it("keeps the hold while its payment can't be cancelled yet (processing, or paid)", async () => {
    withLapsed(lapsedHold("PENDING"));
    payments.cancelOpenPayment.mockResolvedValue(false);

    await releaseExpiredBookings(now);

    expect(prisma.booking.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 31, status: "PENDING" } }),
    );
  });

  it("finishes confirming a hold that was paid but not confirmed", async () => {
    withLapsed(lapsedHold("SUCCEEDED"));
    stripeApi.paymentIntents.retrieve.mockResolvedValue({ id: "pi_31", status: "succeeded" });

    await releaseExpiredBookings(now);

    expect(payments.applySucceededIntent).toHaveBeenCalledWith({
      id: "pi_31",
      status: "succeeded",
    });
    expect(payments.cancelOpenPayment).not.toHaveBeenCalled();
  });

  it("settles the payments of cancelled and expired bookings left unsettled", async () => {
    prisma.payment.findMany.mockResolvedValue([{ bookingId: 41 }, { bookingId: 42 }]);

    await releaseExpiredBookings(now);

    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ["PENDING", "SUCCEEDED", "REFUND_PENDING"] },
          booking: { status: { in: ["CANCELLED", "EXPIRED"] } },
        },
      }),
    );
    expect(payments.settlePaymentForClosedBooking).toHaveBeenCalledWith(41);
    expect(payments.settlePaymentForClosedBooking).toHaveBeenCalledWith(42);
  });

  it("touches no payment when Stripe isn't configured", async () => {
    stripeClient.paymentsEnabled.mockReturnValue(false);
    withLapsed(lapsedHold("PENDING"));
    prisma.payment.findMany.mockResolvedValue([{ bookingId: 41 }]);

    await releaseExpiredBookings(now);

    expect(payments.cancelOpenPayment).not.toHaveBeenCalled();
    expect(payments.settlePaymentForClosedBooking).not.toHaveBeenCalled();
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

  it("retries the release of a cancelled booking, without a mail", async () => {
    prisma.booking.findMany.mockImplementation(async ({ where }) =>
      where.status === "CANCELLED" ? [{ id: 21 }] : [],
    );

    await releaseExpiredBookings(now);

    expect(axios.post).toHaveBeenCalledWith(...releaseCall(21));
    expect(prisma.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 21, status: "CANCELLED", releaseAt: null },
      data: { releaseAt: expect.any(Date) },
    });
    expect(sendBookingEmail).not.toHaveBeenCalled();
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
  it("stops scheduling and waits for the run in progress", async () => {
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

    finishExpiring();
    await run;
    await stopping;
    // The run finished its work, including freeing the rooms, before the stop returned
    expect(axios.post).toHaveBeenCalledWith(...releaseCall(11));
    expect(stopped).toBe(true);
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

describe("sendReviewReminders", () => {
  it("reminds guests of confirmed stays that are over, once each", async () => {
    const stay = { id: 21, contactEmail: "guest@example.com" };
    prisma.booking.findMany.mockResolvedValue([stay]);

    await sendReviewReminders(now);

    expect(prisma.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "CONFIRMED",
          checkOutDate: { lt: now },
          reviewReminderAt: null,
          contactEmail: { not: null },
        },
      }),
    );
    expect(prisma.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 21, reviewReminderAt: null },
      data: { reviewReminderAt: now },
    });
    expect(sendBookingEmail).toHaveBeenCalledWith("review-reminder", stay);
  });

  it("gives the claim back when the reminder could not be queued, so a later run retries", async () => {
    prisma.booking.findMany.mockResolvedValue([{ id: 21, contactEmail: "guest@example.com" }]);
    vi.mocked(sendBookingEmail).mockResolvedValueOnce(false);

    await sendReviewReminders(now);

    expect(prisma.booking.updateMany).toHaveBeenLastCalledWith({
      where: { id: 21, reviewReminderAt: now },
      data: { reviewReminderAt: null },
    });
  });

  it("keeps the claim once the reminder is queued", async () => {
    prisma.booking.findMany.mockResolvedValue([{ id: 21, contactEmail: "guest@example.com" }]);

    await sendReviewReminders(now);

    expect(prisma.booking.updateMany).toHaveBeenCalledTimes(1);
  });

  it("does not remind again when another run already claimed the booking", async () => {
    prisma.booking.findMany.mockResolvedValue([{ id: 21 }]);
    prisma.booking.updateMany.mockResolvedValue({ count: 0 });

    await sendReviewReminders(now);

    expect(sendBookingEmail).not.toHaveBeenCalled();
  });
});

describe("withCleanupLock", () => {
  it("runs the job while holding the lock, then releases it", async () => {
    const job = vi.fn(async () => {});
    await expect(withCleanupLock(job)).resolves.toBe(true);
    expect(redlock.acquire).toHaveBeenCalledWith(["locks:booking-cleanup"], 55_000, {
      retryCount: 0,
    });
    expect(job).toHaveBeenCalledTimes(1);
    expect(lock.release).toHaveBeenCalledTimes(1);
  });

  it("skips the tick when another instance holds the lock", async () => {
    redlock.acquire.mockRejectedValueOnce(new ExecutionError("held", []));
    const job = vi.fn(async () => {});
    await expect(withCleanupLock(job)).resolves.toBe(false);
    expect(job).not.toHaveBeenCalled();
  });

  it("releases the lock when the job fails", async () => {
    await expect(withCleanupLock(async () => Promise.reject(new Error("db down")))).rejects.toThrow(
      "db down",
    );
    expect(lock.release).toHaveBeenCalledTimes(1);
  });
});
