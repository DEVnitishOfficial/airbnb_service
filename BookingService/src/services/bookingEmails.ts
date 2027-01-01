import { addEmailToQueue } from "../producer/email.producer";
import logger, { errorField } from "../config/logger.config";

// What the mails need from a booking
export type BookingForEmail = {
  id: number;
  hotelId: number;
  checkInDate: Date;
  checkOutDate: Date;
  bookingAmount: number; // minor units
  expiredAt: Date | null;
  contactEmail: string | null;
};

export type BookingEmailKind = "pending" | "confirmed" | "expired" | "review-reminder";

const SUBJECTS: Record<BookingEmailKind, (id: number) => string> = {
  pending: (id) => `Booking #${id} received: confirm it to keep your rooms`,
  confirmed: (id) => `Booking #${id} confirmed`,
  expired: (id) => `Booking #${id} expired`,
  "review-reminder": (id) => `How was your stay? Review booking #${id}`,
};

// NotificationService's template for each mail
const TEMPLATES: Record<BookingEmailKind, string> = {
  pending: "booking-pending",
  confirmed: "booking-confirmed",
  expired: "booking-expired",
  "review-reminder": "review-reminder",
};

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * How long a status mail may hold up the caller. A Redis that keeps the
 * connection open but stops replying would otherwise stall a committed
 * confirmation until the gateway times out, and stall the expiry loop.
 */
export const EMAIL_ENQUEUE_TIMEOUT_MS = 2000;

/** Resolves with the promise, or rejects once ms pass, whichever comes first. */
function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

/**
 * Queues the booking's status mail for NotificationService. Best effort: the
 * booking has already changed, so a queue failure is logged, never thrown,
 * and a queue that stops answering is given up on after
 * EMAIL_ENQUEUE_TIMEOUT_MS.
 * A booking without a contact email gets no mail.
 */
export async function sendBookingEmail(kind: BookingEmailKind, booking: BookingForEmail) {
  if (!booking.contactEmail) {
    return;
  }
  try {
    const enqueue = addEmailToQueue({
      to: booking.contactEmail,
      subject: SUBJECTS[kind](booking.id),
      templateId: TEMPLATES[kind],
      params: {
        bookingId: booking.id,
        hotelId: booking.hotelId,
        checkIn: day(booking.checkInDate),
        checkOut: day(booking.checkOutDate),
        amount: (booking.bookingAmount / 100).toFixed(2),
        expiresAt: booking.expiredAt ? booking.expiredAt.toISOString() : null,
      },
    });
    await withDeadline(enqueue, EMAIL_ENQUEUE_TIMEOUT_MS);
  } catch (error) {
    logger.error(`Could not queue the ${kind} email for booking ${booking.id}`, errorField(error));
  }
}
