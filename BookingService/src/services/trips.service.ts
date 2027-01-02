import axios from "axios";
import { Booking, BookingStatus, PaymentStatus } from "@prisma/client";
import PrismaClient from "../prisma/client";
import { hotelUrl } from "../api/hotelUrl";
import { internalHeaders } from "../api/internalHeaders";
import { ConflictError, NotFoundError } from "../utils/errors/app.error";
import logger, { errorField } from "../config/logger.config";
import { settlePaymentForClosedBooking } from "./payment.service";

// A guest's own bookings: their trips. Every query is scoped to the caller, and
// another guest's booking answers 404, so ids reveal nothing.

export const MAX_TRIPS_PAGE_SIZE = 50;

// How long a room release may take before it is left to the cleanup job
export const RELEASE_TIMEOUT_MS = 5000;

// What a guest sees of a booking. The idempotency key is the capability to
// confirm a hold, so it is included only for the owner's PENDING booking.
// The key is created only once HotelService holds the rooms, so a PENDING
// booking without one never got its rooms (or it is unknown whether it did):
// it shows as FAILED, and the cleanup job expires it and frees what it holds.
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
  /** The card payment, when the booking is paid by card */
  payment: { status: PaymentStatus; amount: number; currency: string } | null;
  idempotencyKey?: string;
};

const day = (d: Date) => d.toISOString().slice(0, 10);

type KeyedBooking = Booking & {
  idempotencyKey: { idemKey: string } | null;
  payment?: { status: PaymentStatus; amount: number; currency: string } | null;
};

const withKey = {
  idempotencyKey: { select: { idemKey: true } },
  payment: { select: { status: true, amount: true, currency: true } },
} as const;

function viewStatus(booking: KeyedBooking, now: Date): BookingStatus {
  if (booking.status !== "PENDING") return booking.status;
  // A hold past its expiry is expired, even before the cleanup job records it
  if (booking.expiredAt !== null && booking.expiredAt <= now) return "EXPIRED";
  return booking.idempotencyKey ? "PENDING" : "FAILED";
}

/** The guest's view of a booking; `revealKey` adds the key to a live hold. */
export function toTripView(booking: KeyedBooking, now: Date, revealKey = false): TripView {
  const status = viewStatus(booking, now);
  const idempotencyKey = revealKey ? booking.idempotencyKey?.idemKey : undefined;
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
    payment: booking.payment ?? null,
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
      include: withKey,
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
    include: withKey,
  });
  if (!booking) {
    throw new NotFoundError("Booking not found");
  }
  return toTripView(booking, now, true);
}

// Bookings a guest may cancel: a hold, or a confirmed stay that hasn't started
const CANCELLABLE: BookingStatus[] = ["PENDING", "CONFIRMED"];

/**
 * Cancels the caller's booking, free of charge, until its check-in day starts
 * (00:00 UTC). The status change is one conditional update, so it can't race
 * a confirmation or the expiry job. The rooms are then released; if that call
 * fails, `releaseAt` stays null and the cleanup job releases them later.
 * A hold is cancellable only once it has its key, which is created after
 * HotelService holds the rooms: a cancel can't overtake a room assignment
 * still in flight and record a release before the rooms are held.
 */
export async function cancelTripService(userId: number, bookingId: number, now: Date = new Date()) {
  const { count } = await PrismaClient.booking.updateMany({
    where: {
      id: bookingId,
      userId,
      status: { in: CANCELLABLE },
      checkInDate: { gt: now },
      // A lapsed hold is expired, not cancellable
      OR: [{ status: "CONFIRMED" }, { expiredAt: { gt: now }, idempotencyKey: { isNot: null } }],
    },
    data: { status: "CANCELLED" },
  });
  if (count === 0) {
    throw await whyNotCancellable(userId, bookingId, now);
  }
  await releaseCancelledRooms(bookingId);
  // An open card payment is cancelled, money already taken is refunded
  await settlePaymentForClosedBooking(bookingId);
  return getTripService(userId, bookingId, now);
}

async function whyNotCancellable(userId: number, bookingId: number, now: Date) {
  const booking = await PrismaClient.booking.findFirst({
    where: { id: bookingId, userId },
    include: withKey,
  });
  if (!booking) {
    return new NotFoundError("Booking not found");
  }
  const status = viewStatus(booking, now);
  if (status === "FAILED") {
    return new ConflictError("This booking didn't go through, so there is nothing to cancel");
  }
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
      // Bounded: a stalled HotelService must not hold up the guest's answer or
      // the cleanup run; on a timeout releaseAt stays null and cleanup retries
      { headers: internalHeaders(), timeout: RELEASE_TIMEOUT_MS },
    );
    await PrismaClient.booking.updateMany({
      where: { id: bookingId, status: "CANCELLED", releaseAt: null },
      data: { releaseAt: new Date() },
    });
    return true;
  } catch (error) {
    logger.error("Error releasing a cancelled booking's rooms, will retry", {
      bookingId,
      ...errorField(error),
    });
    return false;
  }
}
