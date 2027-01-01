import { Request, Response } from "express";
import { addEmailToQueue } from "../producers/email.producer";
import { NotificationDTO } from "../dto/notification.dto";

/**
 * Queues an email for the worker and answers 202: it is sent, with retries,
 * after the response. For services that cannot add BullMQ jobs themselves,
 * such as the Go gateway.
 */
export async function queueEmailHandler(req: Request, res: Response) {
  await addEmailToQueue(req.body as NotificationDTO);
  res.status(202).json({ success: true, message: "Email queued", data: null });
}
