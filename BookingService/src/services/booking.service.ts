import { CreateBookingDTO } from "../dto/booking.dto";
import {
  cancelBooking,
  checkBookingCreatorAndCurrentUserIsSame,
  confirmPendingBooking,
  createBooking,
  createIdempotencyKey,
  finalizeIdempotencyKey,
  getIdemPotencyKeyWithLock,
} from "../repositories/booking.repository";
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  internalServerError,
  NotFoundError,
} from "../utils/errors/app.error";
import { generateIdempotencyKey } from "../utils/helpers/generateIdempotencyKey";
import {
  computeBookingAmount,
  normalizeStayDates,
  selectStayRooms,
} from "../utils/helpers/bookingAmount";
import PrismaClient from "../prisma/client";
import { BookingStatus, Prisma } from "@prisma/client";
import { serverConfig } from "../config";
import { redlock } from "../config/redis.config";
import { getAvailableRooms, updateBookingIdToRoom } from "../api/hotel.api";
import axios from "axios";
import { sendBookingEmail } from "./bookingEmails";
import { ExecutionError } from "redlock";
import logger, { errorField } from "../config/logger.config";
import { paymentsEnabled } from "../payments/stripe.client";

// Bookings that still hold, or may hold, their rooms
const ACTIVE_BOOKING_STATUSES: BookingStatus[] = ["PENDING", "CONFIRMED", "CHECKED_IN"];

// How long an unconfirmed booking holds its rooms before the cleanup cron frees them
const PENDING_BOOKING_TTL_MS = 10 * 60 * 1000;

type AvailableRoom = {
  id: number;
  roomCategoryId: number;
  dateOfAvailability: string | Date;
  price: number | string;
};

export async function createBookingService(createBookingDTO: CreateBookingDTO) {
  const ttl = serverConfig.LOCK_TTL;

  // One normalized stay, [checkIn, checkOut) in whole UTC days, used for the
  // availability query, the rooms, the price and the stored booking alike.
  const stay = normalizeStayDates(createBookingDTO.checkInDate, createBookingDTO.checkOutDate);
  const { checkIn: checkInDate, checkOut: checkOutDate } = stay;

  const availableRooms = await getAvailableRooms(
    createBookingDTO.roomCategoryId,
    checkInDate,
    checkOutDate,
  );

  if (!availableRooms || !Array.isArray(availableRooms.data) || availableRooms.data.length === 0) {
    throw new NotFoundError("No rooms available for the selected category and date range");
  }

  // Exactly one room per night of the stay: these are locked, priced and reserved.
  const stayRooms = selectStayRooms<AvailableRoom>(availableRooms.data, stay);
  const stayRoomIds = stayRooms.map((room) => room.id);
  // One lock per room-night, taken together: any two stays that share a room
  // contend for that room's lock, whatever else each of them selected.
  const roomLocks = stayRoomIds.map((id) => `room:${id}`);

  // Priced on the server from HotelService's room prices, never from the request
  const bookingAmount = computeBookingAmount(stayRooms);

  // Only a live booking blocks a new one. A cancelled, expired or failed attempt
  // holds no rooms, so the user must be able to try again for the same dates.
  const booking = await PrismaClient.booking.findFirst({
    where: {
      status: { in: ACTIVE_BOOKING_STATUSES },
      userId: createBookingDTO.userId,
      hotelId: createBookingDTO.hotelId,
      checkInDate: {
        gte: checkInDate,
        lte: checkOutDate,
      },
      checkOutDate: {
        gte: checkInDate,
        lte: checkOutDate,
      },
    },
  });

  if (booking) {
    throw new ConflictError(
      "You already have a booking at this hotel for these dates. Find it in your trips.",
    );
  } else {
    let lock;
    try {
      lock = await redlock.acquire(roomLocks, ttl);
    } catch (error) {
      if (error instanceof ExecutionError) {
        throw new ConflictError("These rooms are being booked right now, please try again");
      }
      throw error;
    }

    try {
      // The expiry is written with the booking itself: from its first moment the
      // booking is PENDING with an expiry, so if any later step fails, the cleanup
      // cron still expires it and releases whatever rooms it may hold.
      const booking = await createBooking({
        userId: createBookingDTO.userId,
        hotelId: createBookingDTO.hotelId,
        bookingAmount,
        totalGuests: createBookingDTO.totalGuests,
        checkInDate,
        checkOutDate,
        roomCategoryId: createBookingDTO.roomCategoryId,
        expiredAt: new Date(Date.now() + PENDING_BOOKING_TTL_MS),
        contactEmail: createBookingDTO.contactEmail,
      });

      // Mark the rooms as booked. HotelService assigns them only if every one is
      // still free, so a room another booking already holds is never taken over.
      try {
        await updateBookingIdToRoom(booking.id, stayRoomIds);
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 409) {
          // A 409 means HotelService rolled back: the booking holds no rooms, so
          // it is safe to cancel now. Keep the conflict even if the cancel fails.
          await cancelBooking(booking.id).catch((cancelError: unknown) => {
            logger.error(
              "failed to cancel booking after a rejected reservation",
              errorField(cancelError),
            );
          });
          throw new ConflictError("These rooms were just booked by someone else");
        }
        // Any other failure (timeout, reset connection, 5xx) leaves the outcome
        // unknown: HotelService may have assigned the rooms. The booking stays
        // PENDING, so the cleanup cron expires it and releases its rooms.
        throw error;
      }

      // The key is the capability to confirm, so it exists only once the rooms
      // are held: a booking whose reservation failed, or is still in flight,
      // can't be confirmed or cancelled by the guest, and the cleanup cron
      // expires it and releases whatever HotelService may have assigned.
      const idempotencyKey = generateIdempotencyKey();
      await createIdempotencyKey(idempotencyKey, booking.id);

      await sendBookingEmail("pending", booking);
      return {
        bookingId: booking.id,
        idempotencyKey: idempotencyKey,
        // What the guest needs to show the hold: its price and when it ends
        bookingAmount: booking.bookingAmount,
        expiresAt: booking.expiredAt ? booking.expiredAt.toISOString() : null,
      };
    } catch (error) {
      if (isAppError(error)) {
        throw error;
      }
      logger.error("error in creating booking", errorField(error));
      throw new internalServerError("Failed to create the booking");
    } finally {
      // Free the rooms for the next request now rather than at the TTL
      await lock.release().catch((releaseError: unknown) => {
        logger.error("failed to release booking lock", errorField(releaseError));
      });
    }
  }
}

function isAppError(error: unknown): error is AppError {
  // Same test the error middleware uses: our own errors carry a numeric statusCode
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as AppError).statusCode === "number"
  );
}

export async function confirmBookingService(idempotencyKey: string, currentUserId: string) {
  if (!idempotencyKey || !currentUserId) {
    throw new BadRequestError("Idempotency key or UserId not provided");
  }

  const { booking: confirmed, repeated } = await PrismaClient.$transaction(async (tx) => {
    // These checks run before anything else, and their errors reach the caller.
    // A request that fails them must not touch the booking or its rooms.
    const idempotencyKeyData = await getIdemPotencyKeyWithLock(tx, idempotencyKey);
    if (!idempotencyKeyData) {
      throw new NotFoundError("Idempotency key not found");
    }
    const isOwner = await checkBookingCreatorAndCurrentUserIsSame(
      tx,
      idempotencyKey,
      currentUserId,
    );
    if (!isOwner) {
      throw new ForbiddenError("You are not authorized to confirm this booking");
    }
    if (idempotencyKeyData.finalized) {
      // A repeat of a confirmation that already succeeded (a double click, or a
      // retry after a timeout): answer with the booking, as the first call did.
      // A booking cancelled since then is reported as such.
      const booking = await tx.booking.findUnique({ where: { id: idempotencyKeyData.bookingId } });
      if (booking?.status === "CONFIRMED") {
        return { booking, repeated: true };
      }
      throw await whyNotConfirmable(tx, idempotencyKeyData.bookingId);
    }

    // With card payments on, a booking is confirmed by paying for it (see
    // payment.service), never by its key alone
    if (paymentsEnabled()) {
      throw new ConflictError("Pay for this booking by card to confirm it");
    }

    // If either write throws, the transaction rolls back and the booking stays
    // PENDING with its rooms still held, so the owner can retry before it expires.
    // The rooms are deliberately not released here: that call can't be rolled
    // back, and a retry would then confirm a booking with no rooms. If the owner
    // never retries, the expiry cron frees them.
    const booking = await confirmPendingBooking(tx, idempotencyKeyData.bookingId, new Date());
    if (booking) {
      await finalizeIdempotencyKey(tx, idempotencyKey);
    }

    if (!booking) {
      // Not a failure to recover from: the booking was not PENDING or had
      // expired. Its rooms are not ours to release (the cron frees an expired
      // booking's rooms), so only the reason goes back to the caller.
      throw await whyNotConfirmable(tx, idempotencyKeyData.bookingId);
    }
    return { booking, repeated: false };
  });
  // After the commit: a mail is never sent for a confirmation that rolled back,
  // and only the first confirmation sends one
  if (!repeated) {
    await sendBookingEmail("confirmed", confirmed);
  }
  return confirmed;
}

async function whyNotConfirmable(tx: Prisma.TransactionClient, bookingId: number) {
  const booking = await tx.booking.findUnique({ where: { id: bookingId } });
  if (!booking) {
    return new NotFoundError("Booking not found");
  }
  if (booking.status !== "PENDING") {
    return new ConflictError(
      `This booking is ${booking.status.toLowerCase()} and can no longer be confirmed`,
    );
  }
  return new ConflictError("This booking has expired, please book again");
}
