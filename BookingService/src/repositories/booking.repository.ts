import { Prisma, IdempotencyKey } from "@prisma/client";
import { validate as isValidUUID } from "uuid";
import PrismaClient from "../prisma/client";
import { BadRequestError, NotFoundError } from "../utils/errors/app.error";

export async function createBooking(bookingInput: Prisma.BookingCreateInput) {
  const booking = await PrismaClient.booking.create({
    data: bookingInput,
  });
  return booking;
}

export async function createIdempotencyKey(key: string, bookingId: number) {
  const idempotencyKey = await PrismaClient.idempotencyKey.create({
    // here create method create a idempotency key and connect to the existing booking
    data: {
      idemKey: key, // this is uuid
      booking: {
        connect: {
          // here connect method is used to connect the booking with the idempotency key
          id: bookingId,
        },
      },
    },
  });
  return idempotencyKey;
}

/**
 * Loads the idempotency key and locks its row until the transaction ends, or
 * returns null when there is no such key.
 */
export async function getIdemPotencyKeyWithLock(
  tx: Prisma.TransactionClient,
  key: string,
): Promise<IdempotencyKey | null> {
  assertValidKey(key);

  // FOR UPDATE has no Prisma query-builder equivalent, so this stays raw SQL. The
  // tagged template sends `key` to MySQL as a bound parameter, separate from the
  // SQL text, so it is only ever compared as a value and never run as SQL.
  const rows = await tx.$queryRaw<IdempotencyKey[]>`
    SELECT * FROM IdempotencyKey WHERE idemKey = ${key} FOR UPDATE`;

  // idemKey is unique, so there is at most one row
  return rows[0] ?? null;
}

export async function getBookingById(bookingId: number) {
  const booking = await PrismaClient.booking.findUnique({
    where: {
      id: bookingId,
    },
  });
  return booking;
}

export async function confirmBooking(tx: Prisma.TransactionClient, bookingId: number) {
  const booking = await tx.booking.update({
    where: {
      id: bookingId,
    },
    data: {
      status: "CONFIRMED",
    },
  });
  return booking;
}

export async function cancelBooking(bookingId: number) {
  const booking = await PrismaClient.booking.update({
    where: {
      id: bookingId,
    },
    data: {
      status: "CANCELLED",
    },
  });
  return booking;
}

export async function finalizeIdempotencyKey(tx: Prisma.TransactionClient, key: string) {
  const idempotencyKey = await tx.idempotencyKey.update({
    where: {
      idemKey: key,
    },
    data: {
      finalized: true,
    },
  });
  return idempotencyKey;
}

/**
 * Whether the booking behind this idempotency key belongs to the current user.
 * A plain Prisma query: no raw SQL, so nothing from the request reaches the SQL text.
 */
export async function checkBookingCreatorAndCurrentUserIsSame(
  tx: Prisma.TransactionClient,
  key: string,
  currentUserId: string,
) {
  assertValidKey(key);

  const record = await tx.idempotencyKey.findUnique({
    where: { idemKey: key },
    select: { booking: { select: { userId: true } } },
  });

  if (!record?.booking) {
    throw new NotFoundError("Idempotency key not found");
  }

  return String(record.booking.userId) === String(currentUserId);
}

// Keys are UUIDs we generate. Anything else is rejected before any query runs.
function assertValidKey(key: string) {
  if (!isValidUUID(key)) {
    throw new BadRequestError("Invalid idempotency key format");
  }
}

export async function updateExpiryTimeOfCreatedBooking(bookingId: number, expiryTime: Date) {
  const booking = await PrismaClient.booking.update({
    where: {
      id: bookingId,
    },
    data: {
      expiredAt: expiryTime,
    },
  });
  return booking;
}
