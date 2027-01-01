import cron, { ScheduledTask } from "node-cron";
import { PrismaClient } from "@prisma/client";
import axios from "axios";
import { hotelUrl } from "../api/hotelUrl";
import { internalHeaders } from "../api/internalHeaders";
import { trackRuns } from "../utils/shutdown";
import { sendBookingEmail } from "../services/bookingEmails";

const prisma = new PrismaClient();

// How many expired bookings one run tries to free; the rest wait for the next minute
export const RELEASE_BATCH_SIZE = 100;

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
  // 1. Expire, but only bookings that are still PENDING and past their expiry
  const { count: expired } = await prisma.booking.updateMany({
    where: { status: "PENDING", expiredAt: { lt: now } },
    data: { status: "EXPIRED" },
  });
  if (expired > 0) {
    console.log(`Expired ${expired} unconfirmed booking(s).`);
  }

  // 2. Free the rooms of expired bookings not yet released, including ones a
  //    previous run failed to release
  const toRelease = await prisma.booking.findMany({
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

  for (const booking of toRelease) {
    try {
      await axios.post(
        hotelUrl("/api/v1/rooms/release"),
        { bookingId: booking.id },
        { headers: internalHeaders() },
      );
      const { count } = await prisma.booking.updateMany({
        where: { id: booking.id, status: "EXPIRED", releaseAt: null },
        data: { releaseAt: new Date() },
      });
      console.log(`Booking ${booking.id} rooms released.`);
      // Only the run that recorded the release mails the guest, so they get one mail
      if (count === 1) {
        await sendBookingEmail("expired", booking);
      }
    } catch (error) {
      // releaseAt stays null, so the next run tries this booking again
      console.error(`Error releasing booking ${booking.id}, will retry:`, error);
    }
  }
}

const runs = trackRuns(async () => {
  console.log("Running cron job : Release expired bookings...");
  try {
    await releaseExpiredBookings();
  } catch (error) {
    // e.g. the database is unreachable; the next run starts over
    console.error("Release expired bookings run failed:", error);
  }
});

let roomCleanupCron: ScheduledTask | null = null;

export function startBookingCleanupCronJob() {
  if (roomCleanupCron) {
    return;
  }
  // runs every minute
  roomCleanupCron = cron.schedule("* * * * *", () => runs.run());
  console.log("Booking cleanup cron job started.");
}

/**
 * Stops scheduling runs, waits for a run already in progress (so a booking is
 * not left EXPIRED with its rooms half released), then closes this job's own
 * database client.
 */
export async function stopBookingCleanupCronJob() {
  if (roomCleanupCron) {
    await roomCleanupCron.stop();
    roomCleanupCron = null;
  }
  await runs.drain();
  await prisma.$disconnect();
}
