import express from "express";
import { pingHandler } from "../../controller/ping.controller";
import { validateRequestBody } from "../../validators";
import { pingSchema } from "../../validators/ping.validator";

const pingRouter = express.Router();

pingRouter.get("/", validateRequestBody(pingSchema), pingHandler);

pingRouter.get("/health", (req, res) => {
  res.send("Your health is good");
});

export default pingRouter;
