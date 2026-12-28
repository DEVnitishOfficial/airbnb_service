import { CreateBookingDTO } from "../dto/booking.dto";
import {
  checkBookingCreatorAndCurrentUserIsSame,
  confirmBooking,
  createBooking,
  createIdempotencyKey,
  finalizeIdempotencyKey,
  getIdemPotencyKeyWithLock,
  updateExpiryTimeOfCreatedBooking,
} from "../repositories/booking.repository";
import {
  BadRequestError,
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
import { serverConfig } from "../config";
import { redlock } from "../config/redis.config";
import { getAvailableRooms, updateBookingIdToRoom } from "../api/hotel.api";
import axios from "axios";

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
  const bookingResource = `booking:${stayRoomIds.join(",")}`;

  // Priced on the server from HotelService's room prices, never from the request
  const bookingAmount = computeBookingAmount(stayRooms);

  const booking = await PrismaClient.booking.findFirst({
    where: {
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
    throw new BadRequestError(
      `You have already created booking with the same userId ${createBookingDTO.userId} and hotelId : ${createBookingDTO.hotelId} with checkInDate : ${createBookingDTO.checkInDate} and checkOutDate : ${createBookingDTO.checkOutDate} please confirm the booking.`,
    );
  } else {
    try {
      await redlock.acquire([bookingResource], ttl); // here redlock takes two parameters, the first is an array of resources to lock, and the second is the TTL for the lock in milliseconds.
      const booking = await createBooking({
        userId: createBookingDTO.userId,
        hotelId: createBookingDTO.hotelId,
        bookingAmount,
        totalGuests: createBookingDTO.totalGuests,
        checkInDate,
        checkOutDate,
        roomCategoryId: createBookingDTO.roomCategoryId,
      });

      const idempotencyKey = generateIdempotencyKey();
      await createIdempotencyKey(idempotencyKey, booking.id);

      // set the expiry to the created booking from time of creation plus 10 minutes
      const expiryTime = new Date(Date.now() + 10 * 60 * 1000);

      await updateExpiryTimeOfCreatedBooking(booking.id, expiryTime);

      // call hotel service to mark the rooms as booked by adding bookingId to the rooms table
      await updateBookingIdToRoom(booking.id, stayRoomIds);

      return {
        bookingId: booking.id,
        idempotencyKey: idempotencyKey,
      };
    } catch (error) {
      throw new internalServerError("Failed to acquire lock for booking resource");
    }
  }
}

export async function confirmBookingService(idempotencyKey: string, currentUserId: string) {
  if (!idempotencyKey || !currentUserId) {
    throw new BadRequestError("Idempotency key or UserId not provided");
  }

  return await PrismaClient.$transaction(async (tx) => {
    // These checks run before anything else, and their errors reach the caller.
    // A request that fails them must not touch the booking or its rooms.
    const idempotencyKeyData = await getIdemPotencyKeyWithLock(tx, idempotencyKey);
    if (!idempotencyKeyData) {
      throw new NotFoundError("Idempotency key not found");
    }
    if (idempotencyKeyData.finalized) {
      throw new BadRequestError("Booking already finalized");
    }
    const isOwner = await checkBookingCreatorAndCurrentUserIsSame(
      tx,
      idempotencyKey,
      currentUserId,
    );
    if (!isOwner) {
      throw new ForbiddenError("You are not authorized to confirm this booking");
    }

    try {
      const booking = await confirmBooking(tx, idempotencyKeyData.bookingId);
      await finalizeIdempotencyKey(tx, idempotencyKey);
      return booking;
    } catch (error) {
      // The owner's confirmation failed: free the rooms, then rethrow so the
      // transaction rolls back and the caller sees the failure.
      console.log("error in confirming booking : ", error);
      try {
        await axios.post("http://localhost:3001/api/v1/rooms/release", {
          bookingId: idempotencyKeyData.bookingId,
        });
      } catch (releaseError) {
        console.log("failed to release rooms after a failed confirmation: ", releaseError);
      }
      throw error;
    }
  });
}
