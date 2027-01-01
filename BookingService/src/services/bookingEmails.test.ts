import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../producer/email.producer", () => ({ addEmailToQueue: vi.fn(async () => {}) }));

import { addEmailToQueue } from "../producer/email.producer";
import { EMAIL_ENQUEUE_TIMEOUT_MS, sendBookingEmail } from "./bookingEmails";

const booking = {
  id: 11,
  hotelId: 4,
  checkInDate: new Date("2027-01-10T00:00:00Z"),
  checkOutDate: new Date("2027-01-12T00:00:00Z"),
  bookingAmount: 550050,
  expiredAt: new Date("2027-01-01T10:10:00Z"),
  contactEmail: "guest@example.com",
};

beforeEach(() => {
  vi.mocked(addEmailToQueue).mockReset();
});

describe("sendBookingEmail", () => {
  it("queues the template for the status with the booking's details", async () => {
    await sendBookingEmail("confirmed", booking);

    expect(addEmailToQueue).toHaveBeenCalledWith({
      to: "guest@example.com",
      subject: "Booking #11 confirmed",
      templateId: "booking-confirmed",
      params: {
        bookingId: 11,
        hotelId: 4,
        checkIn: "2027-01-10",
        checkOut: "2027-01-12",
        amount: "5500.50",
        expiresAt: "2027-01-01T10:10:00.000Z",
      },
    });
  });

  it("uses the review-reminder template for the review reminder", async () => {
    await sendBookingEmail("review-reminder", booking);
    expect(addEmailToQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        templateId: "review-reminder",
        subject: "How was your stay? Review booking #11",
      }),
      "review-reminder-11", // one job per booking, so a retried enqueue is not sent twice
    );
  });

  it("reports whether the mail was queued", async () => {
    await expect(sendBookingEmail("confirmed", booking)).resolves.toBe(true);
    await expect(sendBookingEmail("confirmed", { ...booking, contactEmail: null })).resolves.toBe(
      false,
    );
  });

  it("sends nothing for a booking without a contact email", async () => {
    await sendBookingEmail("pending", { ...booking, contactEmail: null });
    expect(addEmailToQueue).not.toHaveBeenCalled();
  });

  it("never fails the booking when the queue is down", async () => {
    vi.mocked(addEmailToQueue).mockRejectedValue(new Error("redis down"));
    await expect(sendBookingEmail("expired", booking)).resolves.toBe(false);
  });

  it("gives up on a queue that never answers", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(addEmailToQueue).mockReturnValue(new Promise(() => {}));
      const sent = sendBookingEmail("confirmed", booking);
      await vi.advanceTimersByTimeAsync(EMAIL_ENQUEUE_TIMEOUT_MS);
      await expect(sent).resolves.toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
