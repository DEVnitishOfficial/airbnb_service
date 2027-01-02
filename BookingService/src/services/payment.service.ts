import type Stripe from "stripe";
import { Prisma } from "@prisma/client";
import PrismaClient from "../prisma/client";
import { serverConfig } from "../config";
import { paymentsEnabled, stripe } from "../payments/stripe.client";
import { ConflictError, NotFoundError } from "../utils/errors/app.error";
import { sendBookingEmail } from "./bookingEmails";
import logger, { errorField } from "../config/logger.config";

// Card payments with Stripe. The browser pays a PaymentIntent with Stripe.js;
// the booking is confirmed here, when Stripe reports the intent succeeded
// (its webhook, or a check when the guest comes back from paying). Whatever
// happens to the booking afterwards, money never stays with a booking that
// isn't going ahead: a payment for a cancelled or expired booking is refunded.

// How long a hold with a payment in progress outlives its expiry before the
// cleanup job cancels the payment: time for a 3-D Secure check that started
// just before the timer ran out.
export const PAYMENT_GRACE_MS = 5 * 60 * 1000;

export type PaymentStart =
  { status: "open"; clientSecret: string; amount: number; currency: string } | { status: "paid" };

const notEnabled = () => new NotFoundError("Card payment is not available");

/**
 * Starts the card payment for the caller's live hold, or resumes the one
 * already started: one PaymentIntent per booking, so retrying after a
 * declined card or a closed tab never charges twice.
 */
export async function startPaymentService(
  userId: number,
  bookingId: number,
  now: Date = new Date(),
): Promise<PaymentStart> {
  if (!paymentsEnabled()) throw notEnabled();
  const booking = await PrismaClient.booking.findFirst({
    where: { id: bookingId, userId },
    include: { payment: true, idempotencyKey: { select: { id: true } } },
  });
  if (!booking) throw new NotFoundError("Booking not found");
  if (booking.status === "CONFIRMED" && booking.payment?.status === "SUCCEEDED") {
    return { status: "paid" };
  }
  // Only a hold whose rooms are held (it has its key) and that hasn't lapsed
  if (
    booking.status !== "PENDING" ||
    !booking.idempotencyKey ||
    !booking.expiredAt ||
    booking.expiredAt <= now
  ) {
    throw whyNotPayable(booking.status, booking.expiredAt, now);
  }

  if (booking.payment) {
    const intent = await stripe().paymentIntents.retrieve(booking.payment.intentId);
    if (intent.status === "succeeded") {
      await applySucceededIntent(intent);
      return { status: "paid" };
    }
    if (intent.status === "canceled") {
      throw new ConflictError("This payment was cancelled, please book again");
    }
    return open(intent, booking.payment);
  }

  const amount = booking.bookingAmount;
  const currency = serverConfig.PAYMENT_CURRENCY;
  const intent = await stripe().paymentIntents.create(
    {
      amount,
      currency,
      automatic_payment_methods: { enabled: true },
      description: `Booking SW-${String(booking.id).padStart(5, "0")}`,
      metadata: { bookingId: String(booking.id), userId: String(userId) },
    },
    // Two tabs starting at once get the same intent from Stripe
    { idempotencyKey: `booking-${booking.id}-payment` },
  );
  try {
    const payment = await PrismaClient.payment.create({
      data: { bookingId: booking.id, intentId: intent.id, amount, currency },
    });
    return open(intent, payment);
  } catch (error) {
    // The other tab recorded it first: the same intent, so answer with it
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const payment = await PrismaClient.payment.findUniqueOrThrow({
        where: { bookingId: booking.id },
      });
      return open(intent, payment);
    }
    throw error;
  }
}

function open(intent: Stripe.PaymentIntent, payment: { amount: number; currency: string }) {
  if (!intent.client_secret) {
    throw new Error(`PaymentIntent ${intent.id} has no client secret`);
  }
  return {
    status: "open" as const,
    clientSecret: intent.client_secret,
    amount: payment.amount,
    currency: payment.currency,
  };
}

function whyNotPayable(status: string, expiredAt: Date | null, now: Date) {
  if (status === "PENDING" && expiredAt && expiredAt <= now) {
    return new ConflictError("This hold has ended, please book again");
  }
  if (status === "PENDING") {
    return new ConflictError("This booking didn't go through, please book again");
  }
  return new ConflictError(`This booking is ${status.toLowerCase()} and can't be paid for`);
}

/**
 * Brings the caller's booking up to date with Stripe, for when the guest comes
 * back from paying before the webhook has arrived. Safe to repeat.
 */
export async function syncPaymentService(userId: number, bookingId: number) {
  if (!paymentsEnabled()) throw notEnabled();
  const payment = await PrismaClient.payment.findFirst({
    where: { bookingId, booking: { userId } },
  });
  if (!payment) {
    // Another guest's booking, or one not paid by card: nothing to bring up to date
    const exists = await PrismaClient.booking.count({ where: { id: bookingId, userId } });
    if (!exists) throw new NotFoundError("Booking not found");
    return;
  }
  if (payment.status !== "PENDING") return;
  const intent = await stripe().paymentIntents.retrieve(payment.intentId);
  if (intent.status === "succeeded") {
    await applySucceededIntent(intent);
  }
}

/**
 * Records a succeeded PaymentIntent and confirms its booking. Called for the
 * webhook, the guest's return and the cleanup job, possibly at once: each
 * change is a conditional update, so the booking is confirmed (and mailed)
 * once. A booking that was cancelled or expired meanwhile is refunded instead.
 */
export async function applySucceededIntent(intent: Stripe.PaymentIntent): Promise<void> {
  const payment = await PrismaClient.payment.findUnique({ where: { intentId: intent.id } });
  if (!payment) {
    logger.warn("Succeeded PaymentIntent with no payment record", { intentId: intent.id });
    return;
  }
  if (intent.amount_received !== payment.amount || intent.currency !== payment.currency) {
    // Never confirm a booking for a different sum than it costs
    logger.error("PaymentIntent amount doesn't match its booking", {
      intentId: intent.id,
      bookingId: payment.bookingId,
    });
    return;
  }

  const confirmed = await PrismaClient.$transaction(async (tx) => {
    await tx.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: { status: "SUCCEEDED" },
    });
    // PENDING, even past its expiry: an expired hold keeps its rooms until the
    // cleanup job expires it, and the job doesn't while a payment is open
    const { count } = await tx.booking.updateMany({
      where: { id: payment.bookingId, status: "PENDING" },
      data: { status: "CONFIRMED" },
    });
    if (count === 0) return null;
    // A later confirm with the booking's key answers as a repeat
    await tx.idempotencyKey.updateMany({
      where: { bookingId: payment.bookingId },
      data: { finalized: true },
    });
    return tx.booking.findUnique({ where: { id: payment.bookingId } });
  });

  if (confirmed) {
    await sendBookingEmail("confirmed", confirmed);
    return;
  }
  const booking = await PrismaClient.booking.findUnique({ where: { id: payment.bookingId } });
  if (booking && booking.status !== "CONFIRMED") {
    // Paid for a booking that isn't going ahead (cancelled or expired meanwhile)
    await refundPayment(payment.id);
  }
}

/**
 * Refunds a succeeded payment in full. It is marked REFUND_PENDING first, so
 * a failed call is retried by the cleanup job; Stripe's idempotency key makes
 * a retry return the same refund.
 */
export async function refundPayment(paymentId: number): Promise<boolean> {
  const { count } = await PrismaClient.payment.updateMany({
    where: { id: paymentId, status: { in: ["SUCCEEDED", "REFUND_PENDING"] } },
    data: { status: "REFUND_PENDING" },
  });
  if (count === 0) return false;
  const payment = await PrismaClient.payment.findUniqueOrThrow({ where: { id: paymentId } });
  try {
    const refund = await stripe().refunds.create(
      { payment_intent: payment.intentId },
      { idempotencyKey: `payment-${payment.id}-refund` },
    );
    await PrismaClient.payment.updateMany({
      where: { id: payment.id, status: "REFUND_PENDING" },
      data: { status: "REFUNDED", refundId: refund.id },
    });
    return true;
  } catch (error) {
    logger.error("Refund failed, will retry", { paymentId: payment.id, ...errorField(error) });
    return false;
  }
}

/**
 * Settles the payment of a booking that isn't going ahead (cancelled or
 * expired): an open payment is cancelled so it can never charge, and money
 * already taken is refunded. Anything that fails is left for the cleanup job.
 */
export async function settlePaymentForClosedBooking(bookingId: number): Promise<void> {
  const payment = await PrismaClient.payment.findUnique({ where: { bookingId } });
  if (!payment) return;
  try {
    if (payment.status === "PENDING") {
      await cancelOpenPayment(payment);
    } else if (payment.status === "SUCCEEDED" || payment.status === "REFUND_PENDING") {
      await refundPayment(payment.id);
    }
  } catch (error) {
    logger.error("Settling a closed booking's payment failed, will retry", {
      bookingId,
      ...errorField(error),
    });
  }
}

/**
 * Cancels an open PaymentIntent. Stripe refuses if it already succeeded (the
 * guest paid at the last moment); then the success is recorded, which confirms
 * a still-pending booking or refunds a closed one. Returns true once the
 * intent can never charge.
 */
export async function cancelOpenPayment(payment: {
  id: number;
  intentId: string;
}): Promise<boolean> {
  let intent: Stripe.PaymentIntent;
  try {
    intent = await stripe().paymentIntents.cancel(payment.intentId);
  } catch {
    // Not cancellable: see what state it is in
    intent = await stripe().paymentIntents.retrieve(payment.intentId);
  }
  if (intent.status === "canceled") {
    await PrismaClient.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: { status: "CANCELED" },
    });
    return true;
  }
  if (intent.status === "succeeded") {
    await applySucceededIntent(intent);
  }
  // "processing": the bank hasn't answered yet; the next run looks again
  return false;
}
