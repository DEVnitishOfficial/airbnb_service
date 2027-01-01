import { Request, Response, NextFunction } from "express";
import { StatusCodes } from "http-status-codes";
import { confirmBookingService, createBookingService } from "../services/booking.service";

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
