import "server-only";

import { z } from "zod";
import { gateway, type PageMeta } from "./gateway";
import { isApiError } from "./errors";
import {
  heldBookingSchema,
  paymentStartSchema,
  tripSchema,
  type PaymentStart,
  type Trip,
} from "./schemas";

// The signed-in guest's bookings. Every call carries their session token;
// BookingService scopes each one to that user.

export type NewBooking = {
  hotelId: number;
  roomCategoryId: number;
  checkInDate: string;
  checkOutDate: string;
  totalGuests: number;
};

/** Holds the rooms for a stay; the hold must be confirmed before it expires. */
export async function createBooking(token: string, input: NewBooking) {
  const { data } = await gateway("/bookingService/api/v1/booking", {
    method: "POST",
    body: input,
    token,
    schema: heldBookingSchema,
  });
  return data;
}

export async function listTrips(
  token: string,
  page = 1,
  limit = 50,
): Promise<{ trips: Trip[]; meta: PageMeta }> {
  const { data, meta } = await gateway(
    `/bookingService/api/v1/booking?page=${page}&limit=${limit}`,
    { token, schema: z.array(tripSchema) },
  );
  return {
    trips: data,
    meta: meta ?? { page, limit, total: data.length, totalPages: 1 },
  };
}

/** The guest's booking, or null when there is none with that id that is theirs. */
export async function getTrip(token: string, id: number): Promise<Trip | null> {
  try {
    const { data } = await gateway(`/bookingService/api/v1/booking/${id}`, {
      token,
      schema: tripSchema,
    });
    return data;
  } catch (error) {
    if (isApiError(error) && error.code === "NOT_FOUND") return null;
    throw error;
  }
}

/** Confirms a hold. Safe to repeat: a second call answers with the same booking. */
export async function confirmBooking(token: string, idempotencyKey: string) {
  await gateway(`/bookingService/api/v1/booking/confirm/${encodeURIComponent(idempotencyKey)}`, {
    method: "POST",
    token,
    schema: z.unknown(),
  });
}

export async function cancelTrip(token: string, id: number): Promise<Trip> {
  const { data } = await gateway(`/bookingService/api/v1/booking/${id}/cancel`, {
    method: "POST",
    token,
    schema: tripSchema,
  });
  return data;
}

/** Starts (or resumes) the card payment for a hold: one per booking, so a retry never charges twice. */
export async function startPayment(token: string, id: number): Promise<PaymentStart> {
  const { data } = await gateway(`/bookingService/api/v1/booking/${id}/payment`, {
    method: "POST",
    token,
    schema: paymentStartSchema,
  });
  return data;
}

/** Brings the booking up to date with Stripe (after paying) and answers with it. */
export async function syncPayment(token: string, id: number): Promise<Trip> {
  const { data } = await gateway(`/bookingService/api/v1/booking/${id}/payment/sync`, {
    method: "POST",
    token,
    schema: tripSchema,
  });
  return data;
}

/** What the browser may see of a trip: everything but the confirm key. */
export function publicTrip(trip: Trip): Omit<Trip, "idempotencyKey"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped on purpose
  const { idempotencyKey, ...rest } = trip;
  return rest;
}
