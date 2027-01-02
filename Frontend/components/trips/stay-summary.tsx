import type { Hotel, Payment, RoomCategory, Trip } from "@/lib/api/schemas";
import { nightsBetween } from "@/lib/dates";
import { formatMoney, formatStayDate, plural } from "@/lib/format";
import { ROOM_LABELS } from "@/lib/rooms";
import { bookingReference } from "@/lib/trips";
import { HotelPhoto } from "@/components/hotels/hotel-card";

const LONG_DATE: Intl.DateTimeFormatOptions = {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
};

/** "Fri 12 Sept 2027 – Mon 15 Sept 2027 · 3 nights" */
export function stayDates(trip: Pick<Trip, "checkInDate" | "checkOutDate">): string {
  const nights = nightsBetween(trip.checkInDate, trip.checkOutDate);
  return `${formatStayDate(trip.checkInDate, undefined, LONG_DATE)} – ${formatStayDate(
    trip.checkOutDate,
    undefined,
    LONG_DATE,
  )} · ${nights} ${plural(nights, "night", "nights")}`;
}

/** The dates, guests and room of a booking, as rows. */
export function TripDetails({ trip, room }: { trip: Trip; room?: RoomCategory }) {
  const rows: [string, string][] = [
    ["Dates", stayDates(trip)],
    ["Guests", `${trip.totalGuests} ${plural(trip.totalGuests, "guest", "guests")}`],
  ];
  if (room) {
    const label = ROOM_LABELS[room.roomType];
    rows.push(["Room", `${label.name} · ${label.detail}`]);
  }
  return (
    <dl className="grid gap-3">
      {rows.map(([term, value]) => (
        <div key={term} className="grid gap-0.5">
          <dt className="text-sm font-semibold">{term}</dt>
          <dd className="text-fg-secondary">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The side card: the hotel, the price breakdown and the total. */
export function PriceSummary({ trip, hotel }: { trip: Trip; hotel: Hotel | null }) {
  const nights = nightsBetween(trip.checkInDate, trip.checkOutDate);
  const photo = hotel?.imageUrls?.find((url) => url.startsWith("https://"));
  return (
    <aside className="grid content-start gap-5 rounded-lg bg-surface p-6 shadow-md">
      <div className="flex items-center gap-3">
        <HotelPhoto
          id={trip.hotelId}
          name={hotel?.name ?? "Your stay"}
          src={photo}
          sizes="64px"
          className="size-16 shrink-0 rounded-md"
        />
        <div className="grid gap-0.5">
          {hotel?.location ? (
            <span className="text-sm text-fg-secondary">{hotel.location}</span>
          ) : null}
          <b className="font-semibold">{hotel?.name ?? `Hotel ${trip.hotelId}`}</b>
        </div>
      </div>
      <hr className="border-line-subtle" />
      <div className="grid gap-2">
        <h2 className="t-title">Price details</h2>
        <p className="flex justify-between gap-4 text-sm">
          <span>
            {nights} {plural(nights, "night", "nights")}
          </span>
          <span>{formatMoney(trip.bookingAmount)}</span>
        </p>
        <p className="flex justify-between gap-4 text-sm">
          <span>Taxes and fees</span>
          <span className="text-fg-secondary">included</span>
        </p>
      </div>
      <hr className="border-line-subtle" />
      <p className="flex justify-between gap-4 font-bold">
        <span>Total (GBP)</span>
        <span>{formatMoney(trip.bookingAmount)}</span>
      </p>
      {trip.payment ? <PaymentLine payment={trip.payment} /> : null}
      <p className="text-xs text-fg-secondary">Booking reference {bookingReference(trip.id)}</p>
    </aside>
  );
}

const PAYMENT_LINES: Record<Payment["status"], string | null> = {
  PENDING: null, // not paid yet: nothing to say
  SUCCEEDED: "Paid by card",
  CANCELED: null,
  REFUND_PENDING: "Refund on its way to your card",
  REFUNDED: "Refunded to your card",
};

function PaymentLine({ payment }: { payment: Payment }) {
  const line = PAYMENT_LINES[payment.status];
  if (!line) return null;
  return (
    <p className="flex justify-between gap-4 text-sm">
      <span>{line}</span>
      <span>{formatMoney(payment.amount, { currency: payment.currency.toUpperCase() })}</span>
    </p>
  );
}
