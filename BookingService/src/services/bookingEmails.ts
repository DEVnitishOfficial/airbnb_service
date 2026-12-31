import { addEmailToQueue } from "../producer/email.producer";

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

export type BookingEmailKind = "pending" | "confirmed" | "expired";

const SUBJECTS: Record<BookingEmailKind, (id: number) => string> = {
  pending: (id) => `Booking #${id} received: confirm it to keep your rooms`,
  confirmed: (id) => `Booking #${id} confirmed`,
  expired: (id) => `Booking #${id} expired`,
};

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Queues the booking's status mail for NotificationService. Best effort: the
 * booking has already changed, so a queue failure is logged, never thrown.
 * A booking without a contact email gets no mail.
 */
export async function sendBookingEmail(kind: BookingEmailKind, booking: BookingForEmail) {
  if (!booking.contactEmail) {
    return;
  }
  try {
    await addEmailToQueue({
      to: booking.contactEmail,
      subject: SUBJECTS[kind](booking.id),
      templateId: `booking-${kind}`,
      params: {
        bookingId: booking.id,
        hotelId: booking.hotelId,
        checkIn: day(booking.checkInDate),
        checkOut: day(booking.checkOutDate),
        amount: (booking.bookingAmount / 100).toFixed(2),
        expiresAt: booking.expiredAt ? booking.expiredAt.toISOString() : null,
      },
    });
  } catch (error) {
    console.error(`Could not queue the ${kind} email for booking ${booking.id}:`, error);
  }
}
