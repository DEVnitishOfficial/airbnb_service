import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { getBookingById } from "../repositories/booking.repository";
import { BadRequestError, NotFoundError } from "../utils/errors/app.error";

/**
 * What another service may know about a booking, e.g. ReviewService checking
 * that a review is for the reviewer's own finished stay. No amount, no keys.
 */
export async function getBookingForServiceHandler(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new BadRequestError("Booking id must be a positive integer");
  }
  const booking = await getBookingById(id);
  if (!booking) {
    throw new NotFoundError(`Booking ${id} not found`);
  }
  res.status(StatusCodes.OK).json({
    success: true,
    message: "Booking fetched successfully",
    data: {
      id: booking.id,
      userId: booking.userId,
      hotelId: booking.hotelId,
      status: booking.status,
      checkInDate: booking.checkInDate,
      checkOutDate: booking.checkOutDate,
    },
  });
}
