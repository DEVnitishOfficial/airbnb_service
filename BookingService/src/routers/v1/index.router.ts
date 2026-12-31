import express from "express";
import pingRouter from "./ping.router";
import bookingRouter from "./booking.router";
import internalRouter from "./internal.router";

const v1Router = express.Router();

v1Router.use("/ping", pingRouter);
v1Router.use("/booking", bookingRouter);
v1Router.use("/internal", internalRouter);

export default v1Router;
