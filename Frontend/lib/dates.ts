// Stay dates are calendar days ("YYYY-MM-DD"), the format the API takes. They
// are handled as UTC days so a visitor's time zone can't shift them by one.

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The longest stay the booking API accepts */
export const MAX_NIGHTS = 30;

export function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round(
    (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / DAY_MS,
  );
}

/** Today as a calendar day in the visitor's time zone. */
export function today(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Each night of a stay: check-in up to, not including, check-out. */
export function stayNights(checkIn: string, checkOut: string): string[] {
  const nights: string[] = [];
  for (let day = checkIn; day < checkOut; day = addDays(day, 1)) nights.push(day);
  return nights;
}

export type Stay = { checkIn: string; checkOut: string };

/**
 * The earliest check-in the server accepts: yesterday in UTC. The server can't
 * know the visitor's time zone, and no zone's today is more than a day behind
 * UTC's, so a visitor in Los Angeles can still book their own today after 00:00
 * UTC. The browser checks against the visitor's own today.
 */
export function earliestCheckIn(now = new Date()): string {
  return addDays(now.toISOString().slice(0, 10), -1);
}

/**
 * A valid stay from untrusted input (the URL), or null. Check-in is on or
 * after `earliest`, and the stay is 1 to MAX_NIGHTS nights.
 */
export function parseStay(
  checkIn: unknown,
  checkOut: unknown,
  earliest = earliestCheckIn(),
): Stay | null {
  if (!isIsoDay(checkIn) || !isIsoDay(checkOut)) return null;
  if (checkIn < earliest) return null;
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1 || nights > MAX_NIGHTS) return null;
  return { checkIn, checkOut };
}
