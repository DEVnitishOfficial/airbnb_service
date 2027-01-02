import type { BookingStatus, Trip } from "@/lib/api/schemas";

// How trips are shown: their reference, which list they belong in, and what
// each status is called.

/** "SW-00042": the booking reference a guest can quote */
export function bookingReference(id: number): string {
  return `SW-${String(id).padStart(5, "0")}`;
}

export type TripGroup = "upcoming" | "past" | "closed";

const CLOSED: BookingStatus[] = ["CANCELLED", "EXPIRED", "FAILED", "REFUNDED"];

/** Upcoming until check-out day; cancelled, expired and failed ones apart. */
export function tripGroup(trip: Pick<Trip, "status" | "checkOutDate">, today: string): TripGroup {
  if (CLOSED.includes(trip.status)) return "closed";
  return trip.checkOutDate.slice(0, 10) > today ? "upcoming" : "past";
}

export const STATUS_LABELS: Record<BookingStatus, { label: string; tone: StatusTone }> = {
  PENDING: { label: "Pending · finish booking", tone: "warning" },
  CONFIRMED: { label: "Confirmed", tone: "success" },
  CHECKED_IN: { label: "Checked in", tone: "success" },
  CHECKED_OUT: { label: "Completed", tone: "neutral" },
  COMPLETED: { label: "Completed", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  EXPIRED: { label: "Hold expired", tone: "neutral" },
  FAILED: { label: "Not completed", tone: "danger" },
  REFUNDED: { label: "Refunded", tone: "neutral" },
};
type StatusTone = "success" | "warning" | "danger" | "neutral";

/** A guest can cancel a hold or a confirmed stay until its check-in day starts (UTC). */
export function canCancel(trip: Pick<Trip, "status" | "checkInDate">, today: string): boolean {
  return (
    (trip.status === "PENDING" || trip.status === "CONFIRMED") &&
    trip.checkInDate.slice(0, 10) > today
  );
}

/** Today as a UTC calendar day: the day boundary BookingService uses for cancelling. */
export function utcToday(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** The trips list's ?page=N, as a whole page number from 1 */
export function readPage(value: string | string[] | undefined): number {
  const n = Math.trunc(Number(Array.isArray(value) ? value[0] : value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 10_000) : 1;
}
