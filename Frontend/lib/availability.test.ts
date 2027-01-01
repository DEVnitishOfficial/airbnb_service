import { describe, expect, it } from "vitest";
import { summariseAvailability } from "./availability";
import type { RoomNight } from "./api/schemas";

const night = (day: string, price: number, availableCount = 3, id = 1): RoomNight => ({
  id,
  dateOfAvailability: day,
  price,
  availableCount,
});

describe("summariseAvailability", () => {
  it("totals every night in minor units and reports the fewest rooms left", () => {
    const result = summariseAvailability(
      [
        night("2027-09-12", 310.5, 4),
        night("2027-09-13", 310.5, 2),
        night("2027-09-14", 330, 5),
        night("2027-09-15", 999, 9), // the check-out day: not a night of the stay
      ],
      "2027-09-12",
      "2027-09-15",
    );
    expect(result).toEqual({ available: true, nights: 3, roomsLeft: 2, totalMinor: 95100 });
  });

  it("is unavailable when any night is missing or sold out", () => {
    const result = summariseAvailability(
      [night("2027-09-12", 300), night("2027-09-13", 300, 0)],
      "2027-09-12",
      "2027-09-15",
    );
    expect(result).toEqual({
      available: false,
      nights: 3,
      missingNights: ["2027-09-13", "2027-09-14"],
    });
  });

  it("reads timestamps as their calendar day", () => {
    const result = summariseAvailability(
      [night("2027-09-12T00:00:00.000Z", 100)],
      "2027-09-12",
      "2027-09-13",
    );
    expect(result.available).toBe(true);
  });
});
