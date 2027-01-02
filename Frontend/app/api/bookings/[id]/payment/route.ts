import { NextResponse } from "next/server";
import { startPayment } from "@/lib/api/bookings";
import { ApiError } from "@/lib/api/errors";
import { errorResponse, forbiddenOrigin, isSameOrigin } from "@/lib/route";
import { getToken } from "@/lib/session";

// Starts (or resumes) the card payment for the guest's hold. The answer holds
// the PaymentIntent's client secret, which Stripe.js needs in the browser to
// pay it; it can only pay this one intent, never read or refund anything.
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/bookings/[id]/payment">,
) {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  try {
    const token = await getToken();
    if (!token) throw new ApiError(401, "UNAUTHORIZED", "Sign in to finish booking.");
    const id = Number((await params).id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new ApiError(404, "NOT_FOUND", "We couldn't find that booking.");
    }
    const payment = await startPayment(token, id);
    return NextResponse.json(
      { success: true, message: "Payment", data: payment },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
