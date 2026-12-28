import { describe, expect, it } from "vitest";
import { computeBookingAmount, PricedRoom } from "./bookingAmount";

const rooms: PricedRoom[] = [
  { dateOfAvailability: "2027-01-10", price: "2500.00" },
  { dateOfAvailability: "2027-01-11", price: 3000 },
  // Check-out day: returned by HotelService's inclusive range, but not a night of the stay
  { dateOfAvailability: "2027-01-12", price: 9999 },
];

describe("computeBookingAmount", () => {
  it("adds one room price per night, excluding the check-out day", () => {
    expect(computeBookingAmount(rooms, "2027-01-10", "2027-01-12")).toBe(5500);
  });

  it("accepts ISO timestamps and Date objects", () => {
    const isoRooms = [
      { dateOfAvailability: "2027-01-10T00:00:00.000Z", price: 100 },
      { dateOfAvailability: new Date("2027-01-11T00:00:00.000Z"), price: 200 },
    ];
    expect(computeBookingAmount(isoRooms, new Date("2027-01-10"), "2027-01-12T00:00:00Z")).toBe(
      300,
    );
  });

  it("counts a night once when several rooms share a date", () => {
    const shared = [
      { dateOfAvailability: "2027-01-10", price: 100 },
      { dateOfAvailability: "2027-01-10", price: 100 },
    ];
    expect(computeBookingAmount(shared, "2027-01-10", "2027-01-11")).toBe(100);
  });

  it("rounds to the integer amount column", () => {
    const decimals = [{ dateOfAvailability: "2027-01-10", price: "99.60" }];
    expect(computeBookingAmount(decimals, "2027-01-10", "2027-01-11")).toBe(100);
  });

  it("fails with 404 when a night has no room", () => {
    const gap = [rooms[0], rooms[2]];
    expect(() => computeBookingAmount(gap, "2027-01-10", "2027-01-12")).toThrow(
      expect.objectContaining({ statusCode: 404 }),
    );
  });

  it.each([
    ["2027-01-12", "2027-01-10"],
    ["2027-01-10", "2027-01-10"],
    ["not-a-date", "2027-01-12"],
  ])("fails with 400 for check-in %s and check-out %s", (checkIn, checkOut) => {
    expect(() => computeBookingAmount(rooms, checkIn, checkOut)).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it("ignores rooms without a usable price", () => {
    const bad = [{ dateOfAvailability: "2027-01-10", price: "abc" }];
    expect(() => computeBookingAmount(bad, "2027-01-10", "2027-01-11")).toThrow(
      expect.objectContaining({ statusCode: 404 }),
    );
  });
});
