import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChevronLeft } from "lucide-react";
import { CancelTrip } from "@/components/booking/cancel-trip";
import { PaymentReturn } from "@/components/booking/payment-return";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { PriceSummary, TripDetails } from "@/components/trips/stay-summary";
import { ButtonLink } from "@/components/ui/button";
import { Alert, Badge, Skeleton } from "@/components/ui/misc";
import { hotelHref } from "@/components/hotels/hotel-card";
import { getTrip } from "@/lib/api/bookings";
import { getHotel, getRoomCategories } from "@/lib/api/hotels";
import { formatMoney, formatStayDate } from "@/lib/format";
import { getViewer, orSignIn, requireToken } from "@/lib/session";
import { bookingReference, canCancel, STATUS_LABELS, utcToday } from "@/lib/trips";

export const metadata: Metadata = { title: "Your trip", robots: { index: false } };

export default function TripPage({ params, searchParams }: PageProps<"/trips/[id]">) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        <Suspense fallback={<TripSkeleton />}>
          <TripDetail params={params} searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function TripDetail({
  params,
  searchParams,
}: {
  params: PageProps<"/trips/[id]">["params"];
  searchParams: PageProps<"/trips/[id]">["searchParams"];
}) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const here = `/trips/${id}`;
  const token = await requireToken(here);
  const trip = await orSignIn(here, () => getTrip(token, id));
  if (!trip) notFound();

  const [hotel, rooms, viewer, query] = await Promise.all([
    getHotel(trip.hotelId).catch(() => null),
    getRoomCategories(trip.hotelId).catch(() => []),
    getViewer().catch(() => null),
    searchParams,
  ]);
  const room = rooms.find((r) => r.id === trip.roomCategoryId);
  const status = STATUS_LABELS[trip.status];
  const today = utcToday();
  const justConfirmed = query.confirmed === "1" && trip.status === "CONFIRMED";
  const paid = trip.payment?.status === "SUCCEEDED" ? trip.payment : null;
  const paidAmount = paid
    ? formatMoney(paid.amount, { currency: paid.currency.toUpperCase() })
    : null;

  return (
    <div className="mx-auto grid max-w-page gap-8 px-5 py-6 md:px-10 md:py-8">
      <Link
        href="/trips"
        className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-fg-secondary hover:text-fg"
      >
        <ChevronLeft aria-hidden className="size-4" /> All trips
      </Link>

      {justConfirmed ? (
        <Alert tone="success" role="status" title="Booking confirmed">
          {viewer ? `We've emailed the details to ${viewer.email}. ` : null}
          {paidAmount ? `You've paid ${paidAmount} by card.` : "You pay the hotel when you arrive."}
        </Alert>
      ) : null}

      <div className="grid gap-10 lg:grid-cols-[1fr_24rem]">
        <div className="grid content-start gap-8">
          <div className="grid gap-2">
            <Badge tone={status.tone} className="w-fit">
              {status.label}
            </Badge>
            <h1 className="t-h2">
              {hotel ? `${hotel.name}` : `Your stay`}
              {hotel?.location ? `, ${hotel.location}` : ""}
            </h1>
            <p className="font-mono text-sm text-fg-secondary">{bookingReference(trip.id)}</p>
          </div>

          <TripDetails trip={trip} room={room} />

          {trip.status === "PENDING" && query.payment === "return" ? (
            <PaymentReturn bookingId={trip.id} />
          ) : trip.status === "PENDING" ? (
            <div className="grid gap-3">
              <p className="text-fg-secondary">
                This booking isn&apos;t finished: confirm it before the hold ends.
              </p>
              <ButtonLink href={`/book/${trip.id}`} className="w-fit">
                Finish booking
              </ButtonLink>
            </div>
          ) : null}

          {canCancel(trip, today) ? (
            <section aria-labelledby="cancel" className="grid gap-3">
              <h2 id="cancel" className="t-h3">
                Cancellation
              </h2>
              <p className="text-fg-secondary">
                Free until{" "}
                {formatStayDate(trip.checkInDate, undefined, { day: "numeric", month: "long" })}{" "}
                (00:00 UTC).
              </p>
              <div>
                <CancelTrip
                  bookingId={trip.id}
                  pending={trip.status === "PENDING"}
                  refund={paidAmount}
                />
              </div>
            </section>
          ) : null}

          {trip.status !== "PENDING" ? (
            <div>
              <ButtonLink href={hotelHref(trip.hotelId)} variant="secondary">
                {trip.checkOutDate.slice(0, 10) <= today ? "Book again" : "View the hotel"}
              </ButtonLink>
            </div>
          ) : null}
        </div>
        <div className="lg:self-start">
          <PriceSummary trip={trip} hotel={hotel} />
        </div>
      </div>
    </div>
  );
}

function TripSkeleton() {
  return (
    <div
      className="mx-auto grid max-w-page gap-6 px-5 py-8 md:px-10"
      aria-busy="true"
      aria-label="Loading your trip"
    >
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-80 rounded-lg" />
    </div>
  );
}
