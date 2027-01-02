import express from "express";
import { validateRequestBody } from "../../validators";
import { bookingSchema } from "../../validators/booking.validator";
import {
  cancelTripHandler,
  confirmBookingHandler,
  createBookingHandler,
  getTripHandler,
  listTripsHandler,
  startPaymentHandler,
  syncPaymentHandler,
} from "../../controller/booking.controller";
import { requireGatewayUser } from "../../middlewares/gatewayUser.middleware";

const bookingRouter = express.Router();

// Every booking action is done as the caller the gateway authenticated.
bookingRouter.use(requireGatewayUser);

bookingRouter.post("/", validateRequestBody(bookingSchema), createBookingHandler);
bookingRouter.post("/confirm/:idempotencyKey", confirmBookingHandler);
// The caller's own bookings (trips)
bookingRouter.get("/", listTripsHandler);
bookingRouter.get("/:id", getTripHandler);
bookingRouter.post("/:id/cancel", cancelTripHandler);
// Card payment for a hold: start (or resume) it, and check it after paying
bookingRouter.post("/:id/payment", startPaymentHandler);
bookingRouter.post("/:id/payment/sync", syncPaymentHandler);

export default bookingRouter;
