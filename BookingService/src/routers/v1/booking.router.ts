import express from "express";
import { validateRequestBody } from "../../validators";
import { bookingSchema } from "../../validators/booking.validator";
import { confirmBookingHandler, createBookingHandler } from "../../controller/booking.controller";
import { requireGatewayUser } from "../../middlewares/gatewayUser.middleware";

const bookingRouter = express.Router();

// Every booking action is done as the caller the gateway authenticated.
bookingRouter.use(requireGatewayUser);

bookingRouter.post("/", validateRequestBody(bookingSchema), createBookingHandler);
bookingRouter.post("/confirm/:idempotencyKey", confirmBookingHandler);

export default bookingRouter;
