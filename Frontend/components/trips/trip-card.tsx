import Link from "next/link";
import type { Hotel, Trip } from "@/lib/api/schemas";
import { formatMoney } from "@/lib/format";
import { bookingReference, STATUS_LABELS } from "@/lib/trips";
import { Badge } from "@/components/ui/misc";
import { HotelPhoto } from "@/components/hotels/hotel-card";
import { stayDates } from "./stay-summary";

// One trip in the list: the hotel, the dates and where to go next.
export function TripCard({ trip, hotel }: { trip: Trip; hotel: Hotel | null }) {
  const status = STATUS_LABELS[trip.status];
  const photo = hotel?.imageUrls?.find((url) => url.startsWith("https://"));
  const href = trip.status === "PENDING" ? `/book/${trip.id}` : `/trips/${trip.id}`;
  return (
    <li className="grid gap-4 rounded-lg border border-line bg-surface p-4 sm:grid-cols-[8rem_1fr_auto] sm:items-center">
      <HotelPhoto
        id={trip.hotelId}
        name={hotel?.name ?? "Your stay"}
        src={photo}
        sizes="128px"
        className="aspect-[4/3] w-full rounded-md sm:w-32"
      />
      <div className="grid gap-1">
        <Badge tone={status.tone} className="w-fit">
          {status.label}
        </Badge>
        <h3 className="t-title">
          <Link href={href} className="hover:underline">
            {hotel?.name ?? `Hotel ${trip.hotelId}`}
            {hotel?.location ? `, ${hotel.location}` : ""}
          </Link>
        </h3>
        <p className="text-sm text-fg-secondary">
          {stayDates(trip)} · {trip.totalGuests} {trip.totalGuests === 1 ? "guest" : "guests"}
        </p>
        <p className="font-mono text-xs text-fg-secondary">{bookingReference(trip.id)}</p>
      </div>
      <p className="font-semibold sm:text-end">{formatMoney(trip.bookingAmount)}</p>
    </li>
  );
}
