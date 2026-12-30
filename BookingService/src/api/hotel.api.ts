import axios from "axios";
import { internalServerError, NotFoundError } from "../utils/errors/app.error";
import { hotelUrl } from "./hotelUrl";
import { internalHeaders } from "./internalHeaders";

export const getAvailableRooms = async (
  roomCategoryId: number,
  checkInDate: Date,
  checkOutDate: Date,
) => {
  const response = await axios.post(
    hotelUrl("/api/v1/rooms/available"),
    { roomCategoryId, checkInDate, checkOutDate },
    { headers: internalHeaders() },
  );

  if (!response.data) {
    throw new internalServerError("Failed to fetch available rooms");
  }
  return response.data;
};

export const updateBookingIdToRoom = async (bookingId: number, roomIds: number[]) => {
  const response = await axios.put(
    hotelUrl("/api/v1/rooms/update-booking-ids"),
    { roomIds, bookingId },
    { headers: internalHeaders() },
  );

  if (!response.data) {
    throw new internalServerError("Failed to update booking IDs");
  }
  return response.data;
};

// export const getAvailableRooms = async (hotelId: number, roomCategoryId: number, checkInDate: string, checkOutDate: string) => {
//     const response = await fetch(`http://localhost:8001/api/v1/rooms/available`, {
//         method: 'POST',
//         headers: {
//             'Content-Type': 'application/json'
//         },
//         body: JSON.stringify({
//             hotelId,
//             roomCategoryId,
//             checkInDate,
//             checkOutDate
//         })
//     });

//     if (!response.ok) {
//         throw new Error('Failed to fetch available rooms');
//     }

//     return response.json();
// };
