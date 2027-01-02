import { NextResponse } from "next/server";
import { publicTrip, syncPayment } from "@/lib/api/bookings";
import { ApiError } from "@/lib/api/errors";
import { errorResponse, forbiddenOrigin, isSameOrigin } from "@/lib/route";
import { getToken } from "@/lib/session";

// After paying: asks BookingService to check the payment with Stripe (the
// webhook may not have arrived yet) and answers with the booking.
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/bookings/[id]/payment/sync">,
) {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  try {
    const token = await getToken();
    if (!token) throw new ApiError(401, "UNAUTHORIZED", "Sign in to see your booking.");
    const id = Number((await params).id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new ApiError(404, "NOT_FOUND", "We couldn't find that booking.");
    }
    const trip = await syncPayment(token, id);
    return NextResponse.json({ success: true, message: "Booking", data: publicTrip(trip) });
  } catch (error) {
    return errorResponse(error);
  }
}
