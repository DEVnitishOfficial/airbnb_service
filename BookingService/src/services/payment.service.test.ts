import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

// Stripe and MySQL are replaced, so these tests check the payment decisions:
// when a booking is confirmed, and when money goes back.
const tx = vi.hoisted(() => ({
  payment: { updateMany: vi.fn() },
  booking: { updateMany: vi.fn(), findUnique: vi.fn() },
  idempotencyKey: { updateMany: vi.fn() },
}));
const prisma = vi.hoisted(() => ({
  $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  booking: { findFirst: vi.fn(), findUnique: vi.fn(), count: vi.fn() },
  payment: {
    create: vi.fn(),
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  },
}));
const stripeApi = vi.hoisted(() => ({
  paymentIntents: { create: vi.fn(), retrieve: vi.fn(), cancel: vi.fn() },
  refunds: { create: vi.fn() },
}));
const stripeClient = vi.hoisted(() => ({
  paymentsEnabled: vi.fn(() => true),
  stripe: () => stripeApi,
}));
vi.mock("../prisma/client", () => ({ default: prisma }));
vi.mock("../payments/stripe.client", () => stripeClient);
vi.mock("./bookingEmails", () => ({ sendBookingEmail: vi.fn(async () => true) }));
vi.mock("../config", () => ({ serverConfig: { PAYMENT_CURRENCY: "gbp" } }));
vi.mock("../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));

import { sendBookingEmail } from "./bookingEmails";
import {
  applySucceededIntent,
  refundPayment,
  settlePaymentForClosedBooking,
  startPaymentService,
  syncPaymentService,
} from "./payment.service";

const now = new Date("2027-01-10T10:00:00Z");

function hold(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    userId: 7,
    status: "PENDING",
    bookingAmount: 550050,
    expiredAt: new Date("2027-01-10T10:08:00Z"),
    idempotencyKey: { id: 3 },
    payment: null,
    ...overrides,
  };
}
const payment = { id: 5, bookingId: 11, intentId: "pi_11", amount: 550050, currency: "gbp" };
const intent = (status: string, overrides: Record<string, unknown> = {}) => ({
  id: "pi_11",
  status,
  amount: 550050,
  amount_received: status === "succeeded" ? 550050 : 0,
  currency: "gbp",
  client_secret: "pi_11_secret_abc",
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  stripeClient.paymentsEnabled.mockReturnValue(true);
  prisma.booking.findFirst.mockResolvedValue(hold());
  prisma.payment.create.mockResolvedValue({ ...payment, status: "PENDING" });
  prisma.payment.findUnique.mockResolvedValue({ ...payment, status: "PENDING" });
  prisma.payment.findUniqueOrThrow.mockResolvedValue({ ...payment, status: "SUCCEEDED" });
  prisma.payment.updateMany.mockResolvedValue({ count: 1 });
  stripeApi.paymentIntents.create.mockResolvedValue(intent("requires_payment_method"));
  stripeApi.refunds.create.mockResolvedValue({ id: "re_1" });
  tx.payment.updateMany.mockResolvedValue({ count: 1 });
  tx.booking.updateMany.mockResolvedValue({ count: 1 });
  tx.booking.findUnique.mockResolvedValue({ id: 11, status: "CONFIRMED" });
});

describe("startPaymentService", () => {
  it("answers 404 when card payment isn't set up", async () => {
    stripeClient.paymentsEnabled.mockReturnValue(false);
    await expect(startPaymentService(7, 11, now)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("answers 404 for another guest's booking", async () => {
    prisma.booking.findFirst.mockResolvedValue(null);
    await expect(startPaymentService(8, 11, now)).rejects.toMatchObject({ statusCode: 404 });
    expect(prisma.booking.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 11, userId: 8 } }),
    );
  });

  it("starts one PaymentIntent per booking, for the booking's own amount", async () => {
    const started = await startPaymentService(7, 11, now);

    expect(stripeApi.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 550050,
        currency: "gbp",
        metadata: { bookingId: "11", userId: "7" },
      }),
      { idempotencyKey: "booking-11-payment" },
    );
    expect(prisma.payment.create).toHaveBeenCalledWith({
      data: { bookingId: 11, intentId: "pi_11", amount: 550050, currency: "gbp" },
    });
    expect(started).toEqual({
      status: "open",
      clientSecret: "pi_11_secret_abc",
      amount: 550050,
      currency: "gbp",
    });
  });

  it("resumes the payment already started, so a retry never charges twice", async () => {
    prisma.booking.findFirst.mockResolvedValue(
      hold({ payment: { ...payment, status: "PENDING" } }),
    );
    stripeApi.paymentIntents.retrieve.mockResolvedValue(intent("requires_payment_method"));

    await expect(startPaymentService(7, 11, now)).resolves.toMatchObject({ status: "open" });
    expect(stripeApi.paymentIntents.create).not.toHaveBeenCalled();
  });

  it("confirms instead when the started payment already succeeded", async () => {
    prisma.booking.findFirst.mockResolvedValue(
      hold({ payment: { ...payment, status: "PENDING" } }),
    );
    stripeApi.paymentIntents.retrieve.mockResolvedValue(intent("succeeded"));

    await expect(startPaymentService(7, 11, now)).resolves.toEqual({ status: "paid" });
    expect(tx.booking.updateMany).toHaveBeenCalled();
  });

  it("answers with the other tab's payment when both start at once", async () => {
    prisma.payment.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "6" }),
    );
    prisma.payment.findUniqueOrThrow.mockResolvedValue({ ...payment, status: "PENDING" });

    await expect(startPaymentService(7, 11, now)).resolves.toMatchObject({
      status: "open",
      clientSecret: "pi_11_secret_abc",
    });
  });

  it.each([
    ["a lapsed hold", hold({ expiredAt: now }), /ended/],
    ["a hold whose rooms were never held", hold({ idempotencyKey: null }), /didn't go through/],
    ["a cancelled booking", hold({ status: "CANCELLED" }), /cancelled/],
  ])("refuses %s, and starts nothing", async (_, booking, message) => {
    prisma.booking.findFirst.mockResolvedValue(booking);

    await expect(startPaymentService(7, 11, now)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringMatching(message),
    });
    expect(stripeApi.paymentIntents.create).not.toHaveBeenCalled();
  });
});

describe("applySucceededIntent", () => {
  it("confirms the pending booking, marks its key used, and mails the guest once", async () => {
    await applySucceededIntent(intent("succeeded") as never);

    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 5, status: "PENDING" },
      data: { status: "SUCCEEDED" },
    });
    // PENDING even past its expiry: the job doesn't release a hold whose payment is open
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 11, status: "PENDING" },
      data: { status: "CONFIRMED" },
    });
    expect(tx.idempotencyKey.updateMany).toHaveBeenCalledWith({
      where: { bookingId: 11 },
      data: { finalized: true },
    });
    expect(sendBookingEmail).toHaveBeenCalledTimes(1);
    expect(stripeApi.refunds.create).not.toHaveBeenCalled();
  });

  it("does nothing more for a repeat (the webhook and the return page both report it)", async () => {
    tx.booking.updateMany.mockResolvedValue({ count: 0 });
    prisma.booking.findUnique.mockResolvedValue({ id: 11, status: "CONFIRMED" });

    await applySucceededIntent(intent("succeeded") as never);

    expect(sendBookingEmail).not.toHaveBeenCalled();
    expect(stripeApi.refunds.create).not.toHaveBeenCalled();
  });

  it("refunds a payment for a booking cancelled or expired meanwhile", async () => {
    tx.booking.updateMany.mockResolvedValue({ count: 0 });
    prisma.booking.findUnique.mockResolvedValue({ id: 11, status: "EXPIRED" });

    await applySucceededIntent(intent("succeeded") as never);

    expect(stripeApi.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_11" },
      { idempotencyKey: "payment-5-refund" },
    );
    expect(sendBookingEmail).not.toHaveBeenCalled();
  });

  it("never confirms for a sum other than the booking's", async () => {
    await applySucceededIntent(intent("succeeded", { amount_received: 100 }) as never);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("ignores an intent it has no record of", async () => {
    prisma.payment.findUnique.mockResolvedValue(null);
    await applySucceededIntent(intent("succeeded") as never);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("refundPayment", () => {
  it("records the refund once Stripe accepts it", async () => {
    await expect(refundPayment(5)).resolves.toBe(true);
    expect(prisma.payment.updateMany).toHaveBeenLastCalledWith({
      where: { id: 5, status: "REFUND_PENDING" },
      data: { status: "REFUNDED", refundId: "re_1" },
    });
  });

  it("leaves it owed (REFUND_PENDING) when Stripe fails, for the cleanup job", async () => {
    stripeApi.refunds.create.mockRejectedValue(new Error("stripe down"));

    await expect(refundPayment(5)).resolves.toBe(false);
    expect(prisma.payment.updateMany).toHaveBeenCalledTimes(1); // only the REFUND_PENDING mark
  });

  it("refunds nothing that wasn't taken", async () => {
    prisma.payment.updateMany.mockResolvedValue({ count: 0 });
    await expect(refundPayment(5)).resolves.toBe(false);
    expect(stripeApi.refunds.create).not.toHaveBeenCalled();
  });
});

describe("settlePaymentForClosedBooking", () => {
  it("cancels an open payment so it can never charge", async () => {
    stripeApi.paymentIntents.cancel.mockResolvedValue(intent("canceled"));

    await settlePaymentForClosedBooking(11);

    expect(stripeApi.paymentIntents.cancel).toHaveBeenCalledWith("pi_11");
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 5, status: "PENDING" },
      data: { status: "CANCELED" },
    });
  });

  it("refunds a payment that succeeded just before the cancel", async () => {
    stripeApi.paymentIntents.cancel.mockRejectedValue(new Error("payment_intent_unexpected_state"));
    stripeApi.paymentIntents.retrieve.mockResolvedValue(intent("succeeded"));
    tx.booking.updateMany.mockResolvedValue({ count: 0 });
    prisma.booking.findUnique.mockResolvedValue({ id: 11, status: "CANCELLED" });

    await settlePaymentForClosedBooking(11);

    expect(stripeApi.refunds.create).toHaveBeenCalled();
  });

  it("refunds a confirmed stay's payment when it is cancelled", async () => {
    prisma.payment.findUnique.mockResolvedValue({ ...payment, status: "SUCCEEDED" });

    await settlePaymentForClosedBooking(11);

    expect(stripeApi.paymentIntents.cancel).not.toHaveBeenCalled();
    expect(stripeApi.refunds.create).toHaveBeenCalled();
  });

  it("does nothing for a booking not paid by card", async () => {
    prisma.payment.findUnique.mockResolvedValue(null);
    await settlePaymentForClosedBooking(11);
    expect(stripeApi.paymentIntents.cancel).not.toHaveBeenCalled();
    expect(stripeApi.refunds.create).not.toHaveBeenCalled();
  });
});

describe("syncPaymentService", () => {
  it("confirms the booking when Stripe says the payment succeeded", async () => {
    prisma.payment.findFirst.mockResolvedValue({ ...payment, status: "PENDING" });
    stripeApi.paymentIntents.retrieve.mockResolvedValue(intent("succeeded"));

    await syncPaymentService(7, 11);

    expect(prisma.payment.findFirst).toHaveBeenCalledWith({
      where: { bookingId: 11, booking: { userId: 7 } },
    });
    expect(tx.booking.updateMany).toHaveBeenCalled();
  });

  it("answers 404 for another guest's booking", async () => {
    prisma.payment.findFirst.mockResolvedValue(null);
    prisma.booking.count.mockResolvedValue(0);
    await expect(syncPaymentService(8, 11)).rejects.toMatchObject({ statusCode: 404 });
  });
});
