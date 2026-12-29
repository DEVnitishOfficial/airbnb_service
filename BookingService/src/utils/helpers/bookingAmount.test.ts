import { describe, expect, it } from "vitest";
import {
  computeBookingAmount,
  MAX_BOOKING_AMOUNT,
  MAX_STAY_NIGHTS,
  normalizeStayDates,
  PricedRoom,
  selectStayRooms,
} from "./bookingAmount";

const rooms: PricedRoom[] = [
  { id: 1, dateOfAvailability: "2027-01-10", price: "2500.00" },
  { id: 2, dateOfAvailability: "2027-01-11", price: 3000 },
  // Check-out day: returned by HotelService's inclusive range, but not a night of the stay
  { id: 3, dateOfAvailability: "2027-01-12", price: 9999 },
];

describe("normalizeStayDates", () => {
  it("accepts a stay of exactly the maximum length", () => {
    expect(normalizeStayDates("2027-01-01", "2027-01-31").nights).toHaveLength(MAX_STAY_NIGHTS);
  });

  it("rejects one night over the maximum, and a far check-out, with 400", () => {
    for (const checkOut of ["2027-02-01", "9999-12-31"]) {
      expect(() => normalizeStayDates("2027-01-01", checkOut)).toThrow(
        expect.objectContaining({ statusCode: 400 }),
      );
    }
  });

  it("reduces the stay to whole UTC days, [checkIn, checkOut)", () => {
    const stay = normalizeStayDates("2027-01-10T12:00:00Z", "2027-01-12T12:00:00Z");
    expect(stay.checkIn.toISOString()).toBe("2027-01-10T00:00:00.000Z");
    expect(stay.checkOut.toISOString()).toBe("2027-01-12T00:00:00.000Z");
    expect(stay.nights).toEqual(["2027-01-10", "2027-01-11"]);
  });

  it.each([
    ["2027-01-12", "2027-01-10"],
    ["2027-01-10", "2027-01-10"],
    ["2027-01-10T08:00:00Z", "2027-01-10T20:00:00Z"],
    ["not-a-date", "2027-01-12"],
  ])("fails with 400 for check-in %s and check-out %s", (checkIn, checkOut) => {
    expect(() => normalizeStayDates(checkIn, checkOut)).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});

describe("selectStayRooms", () => {
  const stay = normalizeStayDates("2027-01-10", "2027-01-12");

  it("picks one room per night and leaves out the check-out day", () => {
    expect(selectStayRooms(rooms, stay).map((r) => r.id)).toEqual([1, 2]);
  });

  it("picks one room when several share a night", () => {
    const shared = [...rooms, { id: 4, dateOfAvailability: "2027-01-10", price: 100 }];
    expect(selectStayRooms(shared, stay).map((r) => r.id)).toEqual([1, 2]);
  });

  it("accepts ISO timestamps and Date objects from HotelService", () => {
    const iso = [
      { id: 5, dateOfAvailability: "2027-01-10T00:00:00.000Z", price: 100 },
      { id: 6, dateOfAvailability: new Date("2027-01-11T00:00:00.000Z"), price: 200 },
    ];
    expect(selectStayRooms(iso, stay).map((r) => r.id)).toEqual([5, 6]);
  });

  it("fails with 404 when a night has no room", () => {
    expect(() => selectStayRooms([rooms[0], rooms[2]], stay)).toThrow(
      expect.objectContaining({ statusCode: 404 }),
    );
  });

  it("skips rooms without a usable price", () => {
    const bad = [{ id: 7, dateOfAvailability: "2027-01-10", price: "abc" }, rooms[1]];
    expect(() => selectStayRooms(bad, stay)).toThrow(expect.objectContaining({ statusCode: 404 }));
  });
});

describe("computeBookingAmount", () => {
  it("sums the stay's room prices in minor units", () => {
    expect(computeBookingAmount([rooms[0], rooms[1]])).toBe(550000);
  });

  it("keeps fractional prices exact", () => {
    const fractional = [
      { id: 1, dateOfAvailability: "2027-01-10", price: "99.40" },
      { id: 2, dateOfAvailability: "2027-01-11", price: "0.40" },
      { id: 3, dateOfAvailability: "2027-01-12", price: 0.1 },
      { id: 4, dateOfAvailability: "2027-01-13", price: 0.2 },
    ];
    expect(computeBookingAmount(fractional)).toBe(10010);
  });

  it("accepts a total at the column's limit", () => {
    const atLimit = [{ id: 1, dateOfAvailability: "2027-01-10", price: MAX_BOOKING_AMOUNT / 100 }];
    expect(computeBookingAmount(atLimit)).toBe(MAX_BOOKING_AMOUNT);
  });

  it("rejects a total over the column's limit, even when each night fits", () => {
    const nights = [
      { id: 1, dateOfAvailability: "2027-01-10", price: "11000000.00" },
      { id: 2, dateOfAvailability: "2027-01-11", price: "11000000.00" },
    ];
    expect(() => computeBookingAmount(nights)).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it("fails with 404 for a room without a valid price", () => {
    expect(() =>
      computeBookingAmount([{ id: 9, dateOfAvailability: "2027-01-10", price: "0" }]),
    ).toThrow(expect.objectContaining({ statusCode: 404 }));
  });
});
