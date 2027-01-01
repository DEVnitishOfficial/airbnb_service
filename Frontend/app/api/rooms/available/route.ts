import { NextResponse } from "next/server";
import { z } from "zod";
import { getAvailableNights } from "@/lib/api/hotels";
import { parseStay } from "@/lib/dates";
import { ApiError } from "@/lib/api/errors";
import { errorResponse, readBody } from "@/lib/route";
import { forwardedFor } from "@/lib/session";

const inputSchema = z.object({
  roomCategoryId: z.number().int().positive(),
  checkInDate: z.string(),
  checkOutDate: z.string(),
});

// Free nights of one room type for a stay, for the hotel page's date picker.
// A read, so no origin check; the stay is validated before the gateway call.
export async function POST(request: Request) {
  try {
    const input = await readBody(request, inputSchema);
    if (!parseStay(input.checkInDate, input.checkOutDate)) {
      throw new ApiError(400, "VALIDATION_FAILED", "Choose a stay of 1 to 30 nights from today.");
    }
    const nights = await getAvailableNights(input, await forwardedFor());
    return NextResponse.json({ success: true, message: "Available nights", data: nights });
  } catch (error) {
    return errorResponse(error);
  }
}
