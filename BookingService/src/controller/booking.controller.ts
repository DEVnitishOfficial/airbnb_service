import { Request, Response, NextFunction } from "express";
import { StatusCodes } from "http-status-codes";
import { z } from "zod";
import { confirmBookingService, createBookingService } from "../services/booking.service";
import {
  cancelTripService,
  getTripService,
  listTripsService,
  MAX_TRIPS_PAGE_SIZE,
} from "../services/trips.service";
import { NotFoundError } from "../utils/errors/app.error";
import { startPaymentService, syncPaymentService } from "../services/payment.service";

export async function createBookingHandler(req: Request, res: Response, next: NextFunction) {
  // Copy only the expected fields. The owner is the authenticated caller and the
  // amount is computed from room prices, so a userId or bookingAmount in the body
  // is ignored rather than trusted.
  const { hotelId, totalGuests, checkInDate, checkOutDate, roomCategoryId } = req.body;
  const createBookingResponse = await createBookingService({
    userId: res.locals.userId,
    contactEmail: res.locals.userEmail ?? null,
    hotelId,
    totalGuests,
    checkInDate,
    checkOutDate,
    roomCategoryId,
  });
  // Send a success response with the created booking data
  res.status(StatusCodes.CREATED).json({
    success: true,
    message: "Booking created successfully",
    data: createBookingResponse,
  });
}

export async function confirmBookingHandler(req: Request, res: Response, next: NextFunction) {
  // Call the service layer to confirm a booking

  const idempotencyKey = req.params.idempotencyKey;
  const currentUserId = String(res.locals.userId);

  const booking = await confirmBookingService(idempotencyKey, currentUserId);
  // Send a success response with the confirmed booking data
  res.status(StatusCodes.OK).json({
    success: true,
    message: "Booking confirmed successfully",
    data: booking,
  });
}

const bookingIdSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  limit: z.coerce.number().int().min(1).max(MAX_TRIPS_PAGE_SIZE).catch(10),
});

function bookingIdFrom(req: Request): number {
  const parsed = bookingIdSchema.safeParse(req.params.id);
  if (!parsed.success) {
    // Not an id any booking could have: the same answer as someone else's booking
    throw new NotFoundError("Booking not found");
  }
  return parsed.data;
}

export async function listTripsHandler(req: Request, res: Response) {
  const { page, limit } = pageSchema.parse(req.query);
  const { trips, meta } = await listTripsService(res.locals.userId, page, limit);
  res.status(StatusCodes.OK).json({ success: true, message: "Your bookings", data: trips, meta });
}

export async function getTripHandler(req: Request, res: Response) {
  const trip = await getTripService(res.locals.userId, bookingIdFrom(req));
  res.status(StatusCodes.OK).json({ success: true, message: "Booking", data: trip });
}

export async function cancelTripHandler(req: Request, res: Response) {
  const trip = await cancelTripService(res.locals.userId, bookingIdFrom(req));
  res.status(StatusCodes.OK).json({ success: true, message: "Booking cancelled", data: trip });
}

export async function startPaymentHandler(req: Request, res: Response) {
  const payment = await startPaymentService(res.locals.userId, bookingIdFrom(req));
  res.status(StatusCodes.OK).json({ success: true, message: "Payment", data: payment });
}

export async function syncPaymentHandler(req: Request, res: Response) {
  const id = bookingIdFrom(req);
  await syncPaymentService(res.locals.userId, id);
  const trip = await getTripService(res.locals.userId, id);
  res.status(StatusCodes.OK).json({ success: true, message: "Booking", data: trip });
}
