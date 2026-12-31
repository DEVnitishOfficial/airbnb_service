import express from "express";
import { getBookingForServiceHandler } from "../../controller/internalBooking.controller";

// Service-to-service routes. The gateway does not forward /internal, and every
// request already needs the internal token (server.ts), so no end user reaches them.
const internalRouter = express.Router();

internalRouter.get("/bookings/:id", getBookingForServiceHandler);

export default internalRouter;
