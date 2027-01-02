import { describe, expect, it } from "vitest";
import { paymentStartSchema, tripSchema } from "./schemas";

const trip = {
  id: 11,
  hotelId: 4,
  roomCategoryId: 3,
  checkInDate: "2027-05-10",
  checkOutDate: "2027-05-12",
  totalGuests: 2,
  bookingAmount: 50000,
  status: "CONFIRMED",
  expiresAt: null,
  createdAt: "2027-01-01T10:00:00Z",
};

describe("tripSchema payment", () => {
  it("reads a card payment", () => {
    const payment = { status: "REFUNDED", amount: 50000, currency: "gbp" };
    expect(tripSchema.parse({ ...trip, payment }).payment).toEqual(payment);
  });

  it("reads a booking paid at the property, or from an older API, as no payment", () => {
    expect(tripSchema.parse({ ...trip, payment: null }).payment).toBeNull();
    expect(tripSchema.parse(trip).payment).toBeNull();
  });
});

describe("paymentStartSchema", () => {
  it("needs a client secret to pay an open payment", () => {
    expect(
      paymentStartSchema.safeParse({ status: "open", amount: 1, currency: "gbp" }).success,
    ).toBe(false);
    expect(paymentStartSchema.parse({ status: "paid" })).toEqual({ status: "paid" });
  });
});
