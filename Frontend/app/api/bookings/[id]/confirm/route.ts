import { NextResponse } from "next/server";
import { confirmBooking, getTrip, publicTrip } from "@/lib/api/bookings";
import { ApiError } from "@/lib/api/errors";
import { errorResponse, forbiddenOrigin, isSameOrigin } from "@/lib/route";
import { getToken } from "@/lib/session";

// Confirms the guest's hold. The confirm key is read on the server, so the
// browser only ever names the booking. Safe to repeat: a booking that is
// already confirmed answers as a success.
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/bookings/[id]/confirm">,
) {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  try {
    const token = await getToken();
    if (!token) throw new ApiError(401, "UNAUTHORIZED", "Sign in to finish booking.");
    const id = Number((await params).id);
    const trip = Number.isSafeInteger(id) && id > 0 ? await getTrip(token, id) : null;
    if (!trip) throw new ApiError(404, "NOT_FOUND", "We couldn't find that booking.");

    if (trip.status === "PENDING" && trip.idempotencyKey) {
      await confirmBooking(token, trip.idempotencyKey);
    } else if (trip.status !== "CONFIRMED") {
      throw new ApiError(
        409,
        "CONFLICT",
        trip.status === "EXPIRED"
          ? "Your hold has ended, so the rooms went back on sale."
          : "This booking can no longer be confirmed.",
      );
    }
    const confirmed = await getTrip(token, id);
    return NextResponse.json({
      success: true,
      message: "Booking confirmed",
      data: confirmed ? publicTrip(confirmed) : null,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
