import { stayNights } from "./dates";
import { toMinor } from "./format";
import type { RoomNight } from "./api/schemas";

export type Availability =
  | { available: true; roomsLeft: number; totalMinor: number; nights: number }
  | { available: false; missingNights: string[]; nights: number };

/**
 * Whether a room type can be booked for every night of a stay, from the free
 * nights the API returned. The API's range includes the check-out day, which
 * is not a night of the stay, so it is ignored here.
 */
export function summariseAvailability(
  nights: RoomNight[],
  checkIn: string,
  checkOut: string,
): Availability {
  const wanted = stayNights(checkIn, checkOut);
  const byDay = new Map<string, RoomNight>();
  for (const night of nights) {
    if (night.availableCount > 0) byDay.set(night.dateOfAvailability.slice(0, 10), night);
  }
  const missingNights = wanted.filter((day) => !byDay.has(day));
  if (missingNights.length > 0) return { available: false, missingNights, nights: wanted.length };

  const stay = wanted.map((day) => byDay.get(day)!);
  return {
    available: true,
    nights: wanted.length,
    roomsLeft: Math.min(...stay.map((n) => n.availableCount)),
    // Summed in minor units, so 310.50 × 3 is exactly 93150
    totalMinor: stay.reduce((sum, n) => sum + toMinor(n.price), 0),
  };
}
