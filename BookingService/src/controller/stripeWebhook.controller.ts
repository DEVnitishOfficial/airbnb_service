import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { serverConfig } from "../config";
import { paymentsEnabled, stripe } from "../payments/stripe.client";
import { applySucceededIntent } from "../services/payment.service";
import logger from "../config/logger.config";

/**
 * Stripe's webhook. The route is public at the gateway, so the event is
 * trusted only once its signature checks out against the raw body. Stripe
 * retries any answer other than 2xx, and handling is idempotent, so an error
 * while applying an event is answered with 500 for Stripe to send it again.
 */
export async function stripeWebhookHandler(req: Request, res: Response) {
  if (!paymentsEnabled()) {
    res.status(StatusCodes.NOT_FOUND).json({ success: false, message: "Not found" });
    return;
  }
  const signature = req.header("stripe-signature");
  let event;
  try {
    if (!signature || !Buffer.isBuffer(req.body)) throw new Error("unsigned");
    event = stripe().webhooks.constructEvent(
      req.body,
      signature,
      serverConfig.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    res.status(StatusCodes.BAD_REQUEST).json({ success: false, message: "Invalid signature" });
    return;
  }

  if (event.type === "payment_intent.succeeded") {
    await applySucceededIntent(event.data.object);
  } else {
    logger.debug("Stripe event ignored", { type: event.type, id: event.id });
  }
  res.status(StatusCodes.OK).json({ received: true });
}
