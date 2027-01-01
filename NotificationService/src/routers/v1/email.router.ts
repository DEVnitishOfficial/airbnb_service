import express from "express";
import { queueEmailHandler } from "../../controller/email.controller";
import { emailJobSchema } from "../../dto/notification.dto";
import { validateRequestBody } from "../../validators";

const emailRouter = express.Router();

emailRouter.post("/", validateRequestBody(emailJobSchema), queueEmailHandler);

export default emailRouter;
