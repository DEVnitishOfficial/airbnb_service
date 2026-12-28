import { BadRequestError, NotFoundError } from "../errors/app.error";

// One room-night as HotelService returns it. MySQL DECIMAL prices arrive as strings.
export type PricedRoom = {
  id: number;
  dateOfAvailability: string | Date;
  price: number | string;
};

export type StayDates = {
  checkIn: Date; // UTC midnight of the check-in day
  checkOut: Date; // UTC midnight of the check-out day
  nights: string[]; // YYYY-MM-DD for each night, check-in up to (not including) check-out
};

const DAY_MS = 24 * 60 * 60 * 1000;

const dayKey = (d: string | Date): string =>
  typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);

/**
 * Validates the requested dates and reduces them to whole UTC days, once, so the
 * availability query, the room selection, the price and the stored booking all use
 * the same stay. The stay is the half-open range [checkIn, checkOut).
 */
export function normalizeStayDates(checkIn: string | Date, checkOut: string | Date): StayDates {
  const inDate = new Date(checkIn);
  const outDate = new Date(checkOut);
  if (Number.isNaN(inDate.getTime()) || Number.isNaN(outDate.getTime())) {
    throw new BadRequestError("checkInDate and checkOutDate must be valid dates");
  }
  const start = new Date(dayKey(inDate));
  const end = new Date(dayKey(outDate));
  const count = Math.round((end.getTime() - start.getTime()) / DAY_MS);
  if (count < 1) {
    throw new BadRequestError("checkOutDate must be after checkInDate");
  }

  const nights: string[] = [];
  for (let i = 0; i < count; i++) {
    nights.push(new Date(start.getTime() + i * DAY_MS).toISOString().slice(0, 10));
  }
  return { checkIn: start, checkOut: end, nights };
}

/**
 * Picks exactly one available room for each night of the stay. Rooms outside the
 * stay, such as the check-out day that an inclusive date query also returns, are
 * left out, so they are neither priced nor reserved.
 */
export function selectStayRooms<T extends PricedRoom>(rooms: T[], stay: StayDates): T[] {
  const byNight = new Map<string, T>();
  for (const room of rooms) {
    const key = dayKey(room.dateOfAvailability);
    if (!byNight.has(key) && toMinorUnits(room.price) !== null) {
      byNight.set(key, room);
    }
  }
  return stay.nights.map((night) => {
    const room = byNight.get(night);
    if (!room) {
      throw new NotFoundError(`No room available for the night of ${night}`);
    }
    return room;
  });
}

// "2500.40" -> 250040. Prices have at most two decimals (DECIMAL(10, 2)).
function toMinorUnits(price: number | string): number | null {
  const value = Number(price);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value * 100);
}

/**
 * The booking total in minor units (paise or cents), the unit Booking.bookingAmount
 * is stored in. Summing whole minor units keeps fractional prices exact. A
 * client-sent amount is never used.
 */
export function computeBookingAmount(stayRooms: PricedRoom[]): number {
  return stayRooms.reduce((total, room) => {
    const minor = toMinorUnits(room.price);
    if (minor === null) {
      throw new NotFoundError(`Room ${room.id} has no valid price`);
    }
    return total + minor;
  }, 0);
}
