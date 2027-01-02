import cron, { ScheduledTask } from "node-cron";
import axios from "axios";
import { ExecutionError } from "redlock";
import prisma from "../prisma/client";
import { redlock } from "../config/redis.config";
import { hotelUrl } from "../api/hotelUrl";
import { internalHeaders } from "../api/internalHeaders";
import { trackRuns } from "../utils/shutdown";
import { sendBookingEmail } from "../services/bookingEmails";
import logger, { errorField } from "../config/logger.config";
import { RELEASE_TIMEOUT_MS, releaseCancelledRooms } from "../services/trips.service";
import {
  applySucceededIntent,
  cancelOpenPayment,
  PAYMENT_GRACE_MS,
  settlePaymentForClosedBooking,
} from "../services/payment.service";
import { paymentsEnabled, stripe } from "../payments/stripe.client";

// How many expired bookings one run tries to free; the rest wait for the next minute
export const RELEASE_BATCH_SIZE = 100;
// How many review reminders one run sends; the rest wait for the next minute
export const REMINDER_BATCH_SIZE = 100;

const bookingForEmail = {
  id: true,
  hotelId: true,
  checkInDate: true,
  checkOutDate: true,
  bookingAmount: true,
  expiredAt: true,
  contactEmail: true,
} as const;

/**
 * Asks guests to review their stay once it is over: confirmed bookings whose
 * checkout has passed. Each booking is claimed with a conditional update
 * before its mail is queued, so it is reminded at most once even if two runs
 * overlap. If the mail can't be queued (Redis down, a timeout), the claim is
 * given back, so a later run tries again; the reminder's fixed job id keeps
 * a timed-out enqueue that did land from being sent twice.
 */
export async function sendReviewReminders(now: Date = new Date()) {
  const due = await prisma.booking.findMany({
    where: {
      status: "CONFIRMED",
      checkOutDate: { lt: now },
      reviewReminderAt: null,
      contactEmail: { not: null },
    },
    select: bookingForEmail,
    orderBy: { id: "asc" },
    take: REMINDER_BATCH_SIZE,
  });
  for (const booking of due) {
    const { count } = await prisma.booking.updateMany({
      where: { id: booking.id, reviewReminderAt: null },
      data: { reviewReminderAt: now },
    });
    if (count === 1 && !(await sendBookingEmail("review-reminder", booking))) {
      await prisma.booking.updateMany({
        where: { id: booking.id, reviewReminderAt: now },
        data: { reviewReminderAt: null },
      });
    }
  }
}

/**
 * Expires PENDING bookings whose time ran out, then frees the rooms of every
 * expired booking whose rooms are not yet known to be free.
 *
 * The two steps are kept apart on purpose:
 * - Expiring is a conditional update. A booking the guest confirmed meanwhile
 *   no longer matches, so it is never expired and its rooms are never touched.
 * - `releaseAt` records that HotelService accepted the release. It is set only
 *   after that call succeeds, so a release that failed (HotelService down, a
 *   timeout) is tried again on the next run instead of being lost. Releasing is
 *   idempotent (it clears rooms held by this booking id), so a retry is safe.
 */
export async function releaseExpiredBookings(now: Date = new Date()) {
  // 1. Expire, but only bookings that are still PENDING and past their expiry,
  //    and have no card payment that could still succeed (step 1b handles those)
  const { count: expired } = await prisma.booking.updateMany({
    where: {
      status: "PENDING",
      expiredAt: { lt: now },
      OR: [{ payment: { is: null } }, { payment: { status: { notIn: OPEN_PAYMENTS } } }],
    },
    data: { status: "EXPIRED" },
  });
  if (expired > 0) {
    logger.info(`Expired ${expired} unconfirmed booking(s).`);
  }

  // 1b. Holds with a card payment, a grace period past their expiry
  await settleLapsedPaidHolds(now);

  // 2. Free the rooms of expired bookings not yet released, including ones a
  //    previous run failed to release
  const toRelease = await prisma.booking.findMany({
    where: { status: "EXPIRED", releaseAt: null },
    select: bookingForEmail,
    orderBy: { id: "asc" },
    take: RELEASE_BATCH_SIZE,
  });

  for (const booking of toRelease) {
    try {
      await axios.post(
        hotelUrl("/api/v1/rooms/release"),
        { bookingId: booking.id },
        { headers: internalHeaders(), timeout: RELEASE_TIMEOUT_MS },
      );
      const { count } = await prisma.booking.updateMany({
        where: { id: booking.id, status: "EXPIRED", releaseAt: null },
        data: { releaseAt: new Date() },
      });
      logger.info(`Booking ${booking.id} rooms released.`);
      // Only the run that recorded the release mails the guest, so they get one mail
      if (count === 1) {
        await sendBookingEmail("expired", booking);
      }
    } catch (error) {
      // releaseAt stays null, so the next run tries this booking again
      logger.error(`Error releasing booking ${booking.id}, will retry`, errorField(error));
    }
  }

  // 3. Free the rooms of cancelled bookings whose release failed when the guest
  //    cancelled. No mail: the guest already saw the cancellation.
  const cancelled = await prisma.booking.findMany({
    where: { status: "CANCELLED", releaseAt: null },
    select: { id: true },
    orderBy: { id: "asc" },
    take: RELEASE_BATCH_SIZE,
  });
  for (const booking of cancelled) {
    await releaseCancelledRooms(booking.id);
  }

  // 4. Cancel or refund the payments of bookings that aren't going ahead, where
  //    that failed at the time (Stripe unreachable, a payment still processing)
  const unsettled = await prisma.payment.findMany({
    where: {
      status: { in: [...OPEN_PAYMENTS, "REFUND_PENDING"] },
      booking: { status: { in: ["CANCELLED", "EXPIRED"] } },
    },
    select: { bookingId: true },
    orderBy: { id: "asc" },
    take: RELEASE_BATCH_SIZE,
  });
  if (unsettled.length > 0 && !paymentsEnabled()) {
    logger.error(`${unsettled.length} payment(s) to settle, but Stripe is not configured`);
    return;
  }
  for (const { bookingId } of unsettled) {
    await settlePaymentForClosedBooking(bookingId);
  }
}

// Payments that may still take, or have taken, the guest's money
const OPEN_PAYMENTS: ("PENDING" | "SUCCEEDED")[] = ["PENDING", "SUCCEEDED"];

/**
 * A hold with a card payment is expired only once its payment can never
 * charge: the PaymentIntent is cancelled first. If Stripe says it already
 * succeeded, the booking is confirmed instead (its rooms were never released).
 * A payment still processing is looked at again on the next run.
 */
async function settleLapsedPaidHolds(now: Date) {
  const lapsed = await prisma.booking.findMany({
    where: {
      status: "PENDING",
      expiredAt: { lt: new Date(now.getTime() - PAYMENT_GRACE_MS) },
      payment: { status: { in: OPEN_PAYMENTS } },
    },
    select: { id: true, payment: { select: { id: true, intentId: true, status: true } } },
    orderBy: { id: "asc" },
    take: RELEASE_BATCH_SIZE,
  });
  if (lapsed.length > 0 && !paymentsEnabled()) {
    logger.error(`${lapsed.length} paid hold(s) lapsed, but Stripe is not configured`);
    return;
  }
  for (const booking of lapsed) {
    const payment = booking.payment!;
    try {
      if (payment.status === "SUCCEEDED") {
        // Paid, but the confirmation didn't finish: finish it
        await applySucceededIntent(await stripe().paymentIntents.retrieve(payment.intentId));
      } else if (await cancelOpenPayment(payment)) {
        await prisma.booking.updateMany({
          where: { id: booking.id, status: "PENDING" },
          data: { status: "EXPIRED" },
        });
      }
    } catch (error) {
      logger.error("Settling a lapsed paid hold failed, will retry", {
        bookingId: booking.id,
        ...errorField(error),
      });
    }
  }
}

// Every instance schedules the job; this lock lets one of them run each tick.
// A run is safe to overlap (each step is a conditional update), so the lock
// saves duplicate work rather than guarding correctness: if a run outlives
// the TTL, another instance may start the next one.
export const CLEANUP_LOCK = "locks:booking-cleanup";
const CLEANUP_LOCK_TTL_MS = 55_000;

/** Runs fn if no other instance holds the cleanup lock; skips the tick otherwise. */
export async function withCleanupLock(fn: () => Promise<void>): Promise<boolean> {
  let lock;
  try {
    // No retries: another instance already has this tick
    lock = await redlock.acquire([CLEANUP_LOCK], CLEANUP_LOCK_TTL_MS, { retryCount: 0 });
  } catch (error) {
    if (error instanceof ExecutionError) {
      return false;
    }
    throw error;
  }
  try {
    await fn();
  } finally {
    await lock.release().catch(() => undefined); // it expires on its own anyway
  }
  return true;
}

const runs = trackRuns(async () => {
  try {
    await withCleanupLock(async () => {
      await releaseExpiredBookings();
      await sendReviewReminders();
    });
  } catch (error) {
    // e.g. the database or Redis is unreachable; the next run starts over
    logger.error("Release expired bookings run failed", errorField(error));
  }
});

let roomCleanupCron: ScheduledTask | null = null;

export function startBookingCleanupCronJob() {
  if (roomCleanupCron) {
    return;
  }
  // runs every minute
  roomCleanupCron = cron.schedule("* * * * *", () => runs.run());
  logger.info("Booking cleanup cron job started.");
}

/**
 * Stops scheduling runs and waits for a run already in progress, so a booking
 * is not left EXPIRED with its rooms half released. The shared database client
 * is closed by the server's shutdown afterwards.
 */
export async function stopBookingCleanupCronJob() {
  if (roomCleanupCron) {
    await roomCleanupCron.stop();
    roomCleanupCron = null;
  }
  await runs.drain();
}
