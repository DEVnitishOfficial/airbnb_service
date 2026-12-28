import { BadRequestError, NotFoundError } from "../errors/app.error";

// One room-night as HotelService returns it. MySQL DECIMAL prices arrive as strings.
export type PricedRoom = {
  dateOfAvailability: string | Date;
  price: number | string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

const dayKey = (d: string | Date): string =>
  typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);

/**
 * The booking total, computed from HotelService's room prices: one room's price
 * for each night from check-in up to (not including) check-out. A client-sent
 * amount is never used, so nobody can book a stay for less than it costs.
 */
export function computeBookingAmount(
  rooms: PricedRoom[],
  checkIn: string | Date,
  checkOut: string | Date,
): number {
  const inDate = new Date(checkIn);
  const outDate = new Date(checkOut);
  if (Number.isNaN(inDate.getTime()) || Number.isNaN(outDate.getTime())) {
    throw new BadRequestError("checkInDate and checkOutDate must be valid dates");
  }
  // Whole UTC days, so a time of day in the input cannot change the night count
  const start = new Date(dayKey(inDate));
  const end = new Date(dayKey(outDate));
  const nights = Math.round((end.getTime() - start.getTime()) / DAY_MS);
  if (nights < 1) {
    throw new BadRequestError("checkOutDate must be after checkInDate");
  }

  const priceByDay = new Map<string, number>();
  for (const room of rooms) {
    const key = dayKey(room.dateOfAvailability);
    const price = Number(room.price);
    if (Number.isFinite(price) && price > 0 && !priceByDay.has(key)) {
      priceByDay.set(key, price);
    }
  }

  let total = 0;
  for (let i = 0; i < nights; i++) {
    const night = new Date(start.getTime() + i * DAY_MS).toISOString().slice(0, 10);
    const price = priceByDay.get(night);
    if (price === undefined) {
      throw new NotFoundError(`No room available for the night of ${night}`);
    }
    total += price;
  }
  // Booking.bookingAmount is an integer column
  return Math.round(total);
}
