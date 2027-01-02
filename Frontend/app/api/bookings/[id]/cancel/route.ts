import { NextResponse } from "next/server";
import { cancelTrip, publicTrip } from "@/lib/api/bookings";
import { ApiError } from "@/lib/api/errors";
import { errorResponse, forbiddenOrigin, isSameOrigin } from "@/lib/route";
import { getToken } from "@/lib/session";

// Cancels the guest's booking (a hold or a confirmed stay before check-in).
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/bookings/[id]/cancel">,
) {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  try {
    const token = await getToken();
    if (!token) throw new ApiError(401, "UNAUTHORIZED", "Sign in to manage your trips.");
    const id = Number((await params).id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new ApiError(404, "NOT_FOUND", "We couldn't find that booking.");
    }
    const trip = await cancelTrip(token, id);
    return NextResponse.json({
      success: true,
      message: "Booking cancelled",
      data: publicTrip(trip),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
