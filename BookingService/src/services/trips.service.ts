import axios from "axios";
import { Booking, BookingStatus } from "@prisma/client";
import PrismaClient from "../prisma/client";
import { hotelUrl } from "../api/hotelUrl";
import { internalHeaders } from "../api/internalHeaders";
import { ConflictError, NotFoundError } from "../utils/errors/app.error";
import logger, { errorField } from "../config/logger.config";

// A guest's own bookings: their trips. Every query is scoped to the caller, and
// another guest's booking answers 404, so ids reveal nothing.

export const MAX_TRIPS_PAGE_SIZE = 50;

// What a guest sees of a booking. The idempotency key is the capability to
// confirm a hold, so it is included only for the owner's PENDING booking.
export type TripView = {
  id: number;
  hotelId: number;
  roomCategoryId: number;
  checkInDate: string;
  checkOutDate: string;
  totalGuests: number;
  bookingAmount: number; // minor units
  status: BookingStatus;
  expiresAt: string | null;
  createdAt: string;
  idempotencyKey?: string;
};

const day = (d: Date) => d.toISOString().slice(0, 10);

export function toTripView(booking: Booking, now: Date, idempotencyKey?: string): TripView {
  // A hold past its expiry is expired, even before the cleanup job records it
  const lapsed =
    booking.status === "PENDING" && booking.expiredAt !== null && booking.expiredAt <= now;
  const status: BookingStatus = lapsed ? "EXPIRED" : booking.status;
  return {
    id: booking.id,
    hotelId: booking.hotelId,
    roomCategoryId: booking.roomCategoryId,
    checkInDate: day(booking.checkInDate),
    checkOutDate: day(booking.checkOutDate),
    totalGuests: booking.totalGuests,
    bookingAmount: booking.bookingAmount,
    status,
    expiresAt: booking.expiredAt ? booking.expiredAt.toISOString() : null,
    createdAt: booking.createdAt.toISOString(),
    ...(status === "PENDING" && idempotencyKey ? { idempotencyKey } : {}),
  };
}

/** The caller's bookings, newest first. */
export async function listTripsService(
  userId: number,
  page: number,
  limit: number,
  now: Date = new Date(),
) {
  const [bookings, total] = await Promise.all([
    PrismaClient.booking.findMany({
      where: { userId },
      orderBy: [{ checkInDate: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    PrismaClient.booking.count({ where: { userId } }),
  ]);
  return {
    trips: bookings.map((booking) => toTripView(booking, now)),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/** One of the caller's bookings; another guest's answers 404. */
export async function getTripService(userId: number, bookingId: number, now: Date = new Date()) {
  const booking = await PrismaClient.booking.findFirst({
    where: { id: bookingId, userId },
    include: { idempotencyKey: { select: { idemKey: true } } },
  });
  if (!booking) {
    throw new NotFoundError("Booking not found");
  }
  return toTripView(booking, now, booking.idempotencyKey?.idemKey);
}

// Bookings a guest may cancel: a hold, or a confirmed stay that hasn't started
const CANCELLABLE: BookingStatus[] = ["PENDING", "CONFIRMED"];

/**
 * Cancels the caller's booking, free of charge, until its check-in day starts
 * (00:00 UTC). The status change is one conditional update, so it can't race
 * a confirmation or the expiry job. The rooms are then released; if that call
 * fails, `releaseAt` stays null and the cleanup job releases them later.
 */
export async function cancelTripService(userId: number, bookingId: number, now: Date = new Date()) {
  const { count } = await PrismaClient.booking.updateMany({
    where: {
      id: bookingId,
      userId,
      status: { in: CANCELLABLE },
      checkInDate: { gt: now },
      // A lapsed hold is expired, not cancellable
      OR: [{ status: "CONFIRMED" }, { expiredAt: { gt: now } }],
    },
    data: { status: "CANCELLED" },
  });
  if (count === 0) {
    throw await whyNotCancellable(userId, bookingId, now);
  }
  await releaseCancelledRooms(bookingId);
  return getTripService(userId, bookingId, now);
}

async function whyNotCancellable(userId: number, bookingId: number, now: Date) {
  const booking = await PrismaClient.booking.findFirst({ where: { id: bookingId, userId } });
  if (!booking) {
    return new NotFoundError("Booking not found");
  }
  const status = toTripView(booking, now).status;
  if (!CANCELLABLE.includes(status)) {
    return new ConflictError(`This booking is ${status.toLowerCase()} and can't be cancelled`);
  }
  return new ConflictError("This stay has started, so it can no longer be cancelled online");
}

/** Frees a cancelled booking's rooms and records it; a failure is retried by the cleanup job. */
export async function releaseCancelledRooms(bookingId: number): Promise<boolean> {
  try {
    await axios.post(
      hotelUrl("/api/v1/rooms/release"),
      { bookingId },
      { headers: internalHeaders() },
    );
    await PrismaClient.booking.updateMany({
      where: { id: bookingId, status: "CANCELLED", releaseAt: null },
      data: { releaseAt: new Date() },
    });
    return true;
  } catch (error) {
    logger.error(`Error releasing cancelled booking ${bookingId}, will retry`, errorField(error));
    return false;
  }
}
