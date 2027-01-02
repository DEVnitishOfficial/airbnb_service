import { NextResponse } from "next/server";
import { z } from "zod";
import { createBooking } from "@/lib/api/bookings";
import { ApiError } from "@/lib/api/errors";
import { parseStay } from "@/lib/dates";
import { errorResponse, forbiddenOrigin, isSameOrigin, readBody } from "@/lib/route";
import { getToken } from "@/lib/session";

const inputSchema = z.object({
  hotelId: z.number().int().positive(),
  roomCategoryId: z.number().int().positive(),
  checkIn: z.string(),
  checkOut: z.string(),
  guests: z.number().int().min(1).max(8),
});

// Reserve: holds the rooms for the signed-in guest, who then confirms at
// checkout. Answers only the booking id; the confirm key stays on the server.
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  try {
    const token = await getToken();
    if (!token) throw new ApiError(401, "UNAUTHORIZED", "Sign in to reserve.");
    const input = await readBody(request, inputSchema);
    const stay = parseStay(input.checkIn, input.checkOut);
    if (!stay) {
      throw new ApiError(400, "VALIDATION_FAILED", "Choose a stay of 1 to 30 nights from today.");
    }
    const held = await createBooking(token, {
      hotelId: input.hotelId,
      roomCategoryId: input.roomCategoryId,
      checkInDate: stay.checkIn,
      checkOutDate: stay.checkOut,
      totalGuests: input.guests,
    });
    return NextResponse.json(
      { success: true, message: "Rooms held", data: { bookingId: held.bookingId } },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
