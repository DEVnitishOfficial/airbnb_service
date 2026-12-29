import cron from "node-cron";
import { PrismaClient } from "@prisma/client";
import axios from "axios";
import { internalHeaders } from "../api/internalHeaders";

const prisma = new PrismaClient();
const RELEASE_UNCONFIMED_BOOKINGS_URL =
  process.env.RELEASE_UNCONFIMED_BOOKINGS_URL || "http://localhost:3001/api/v1/rooms/release";

/**
 * Expires PENDING bookings whose time ran out and frees their rooms. Each booking
 * is expired with a conditional update: if the guest confirmed it after the list
 * was read, the update matches no row and its rooms are left alone.
 */
export async function releaseExpiredBookings(now: Date = new Date()) {
  const expiredBookings = await prisma.booking.findMany({
    where: {
      status: "PENDING",
      expiredAt: {
        lt: now,
      },
    },
  });

  for (const booking of expiredBookings) {
    try {
      // 1. Mark it EXPIRED, but only if it is still PENDING and past its expiry
      const { count } = await prisma.booking.updateMany({
        where: { id: booking.id, status: "PENDING", expiredAt: { lt: now } },
        data: {
          status: "EXPIRED",
          releaseAt: new Date(),
        },
      });
      if (count === 0) {
        console.log(`Booking ${booking.id} changed meanwhile (confirmed?); rooms kept.`);
        continue;
      }

      // 2. calling HotelService to free the rooms associated with this booking
      await axios.post(
        RELEASE_UNCONFIMED_BOOKINGS_URL,
        { bookingId: booking.id },
        { headers: internalHeaders() },
      );

      console.log(`Booking ${booking.id} expired & rooms released.`);
    } catch (error) {
      console.error(`Error releasing booking ${booking.id}:`, error);
    }
  }
}

const roomCleanupCron = cron.schedule("* * * * *", async () => {
  // runs every minute
  console.log("Running cron job : Release expired bookings...");
  await releaseExpiredBookings();
});

export function startBookingCleanupCronJob() {
  roomCleanupCron.start();
  console.log("Booking cleanup cron job started.");
}
