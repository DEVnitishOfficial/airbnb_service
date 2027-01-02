import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ChevronLeft, Info } from "lucide-react";
import { CheckoutHeader } from "@/components/booking/checkout-header";
import { ConfirmBooking } from "@/components/booking/confirm-booking";
import { CancelTrip } from "@/components/booking/cancel-trip";
import { HoldTimer } from "@/components/booking/hold-timer";
import { PayWithCard } from "@/components/booking/pay-with-card";
import { PriceSummary, TripDetails } from "@/components/trips/stay-summary";
import { ButtonLink } from "@/components/ui/button";
import { Alert, Skeleton } from "@/components/ui/misc";
import { hotelHref } from "@/components/hotels/hotel-card";
import { getTrip } from "@/lib/api/bookings";
import { getHotel, getRoomCategories } from "@/lib/api/hotels";
import { formatStayDate } from "@/lib/format";
import { stripePublishableKey } from "@/lib/payments";
import { getViewer, orSignIn, requireToken } from "@/lib/session";

export const metadata: Metadata = { title: "Review your stay", robots: { index: false } };

// Checkout: the guest reviews the held stay and books it before the hold
// ends: by paying by card when Stripe is set up, otherwise by confirming and
// paying at the property.
export default function BookPage({ params }: PageProps<"/book/[id]">) {
  return (
    <>
      <CheckoutHeader />
      <main id="main" className="flex-1 bg-canvas">
        <Suspense fallback={<CheckoutSkeleton />}>
          <Checkout params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Checkout({ params }: { params: PageProps<"/book/[id]">["params"] }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const here = `/book/${id}`;
  const token = await requireToken(here);

  const trip = await orSignIn(here, () => getTrip(token, id));
  if (!trip) notFound();
  // Confirmed, cancelled or past: the trip page says what happened
  if (trip.status !== "PENDING" && trip.status !== "EXPIRED") redirect(`/trips/${id}`);

  const [hotel, rooms, viewer] = await Promise.all([
    getHotel(trip.hotelId).catch(() => null),
    getRoomCategories(trip.hotelId).catch(() => []),
    getViewer().catch(() => null),
  ]);
  const room = rooms.find((r) => r.id === trip.roomCategoryId);
  const backToHotel = hotelHref(trip.hotelId, {
    checkIn: trip.checkInDate,
    checkOut: trip.checkOutDate,
    guests: trip.totalGuests,
  });

  if (trip.status === "EXPIRED") {
    return (
      <div className="mx-auto grid max-w-[36rem] justify-items-center gap-4 px-5 py-16 text-center">
        <h1 className="t-h2">Your hold has ended</h1>
        <p className="text-fg-secondary">
          The rooms went back on sale after 10 minutes.{" "}
          {trip.payment && trip.payment.status !== "CANCELED" && trip.payment.status !== "PENDING"
            ? "Your payment is refunded to your card."
            : "You haven't been charged."}{" "}
          They may still be free: check again to make a new hold.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <ButtonLink href={backToHotel}>Check availability again</ButtonLink>
          <ButtonLink href="/trips" variant="secondary">
            Your trips
          </ButtonLink>
        </div>
      </div>
    );
  }

  const publishableKey = stripePublishableKey();

  return (
    <div className="mx-auto grid max-w-page gap-6 px-5 py-6 md:px-10 md:py-8">
      {trip.expiresAt ? <HoldTimer expiresAt={trip.expiresAt} /> : null}
      <div className="grid gap-10 lg:grid-cols-[1fr_24rem]">
        <div className="grid content-start gap-8">
          <div className="grid gap-2">
            <Link
              href={backToHotel}
              className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-fg-secondary hover:text-fg"
            >
              <ChevronLeft aria-hidden className="size-4" /> Back to the hotel
            </Link>
            <h1 className="t-h2">Review your stay</h1>
          </div>

          <section aria-labelledby="your-trip" className="grid gap-4">
            <h2 id="your-trip" className="t-h3">
              Your trip
            </h2>
            <TripDetails trip={trip} room={room} />
            <p className="text-sm text-fg-secondary">
              To change dates or guests, release this hold and reserve again.
            </p>
          </section>

          <section aria-labelledby="who" className="grid gap-3">
            <h2 id="who" className="t-h3">
              Who&apos;s staying?
            </h2>
            {viewer ? (
              <div className="flex items-center gap-3 rounded-lg border border-line p-4">
                <span
                  aria-hidden
                  className="grid size-10 place-items-center rounded-full bg-brand-100 text-sm font-bold text-brand-800"
                >
                  {viewer.username.slice(0, 2).toUpperCase()}
                </span>
                <div className="grid">
                  <b className="font-semibold">{viewer.username}</b>
                  <span className="text-sm text-fg-secondary">
                    {viewer.email} · the confirmation is sent here
                  </span>
                </div>
              </div>
            ) : null}
          </section>

          <section aria-labelledby="cancellation" className="grid gap-2">
            <h2 id="cancellation" className="t-h3">
              Cancellation
            </h2>
            <p className="text-fg-secondary">
              <b className="font-semibold text-fg">
                Free cancellation until{" "}
                {formatStayDate(trip.checkInDate, undefined, {
                  day: "numeric",
                  month: "long",
                })}{" "}
                (00:00 UTC).
              </b>{" "}
              After that, contact the hotel.
            </p>
          </section>

          {publishableKey ? (
            <section aria-labelledby="pay" className="grid gap-4 border-t border-line-subtle pt-6">
              <h2 id="pay" className="t-h3">
                Pay
              </h2>
              <PayWithCard bookingId={trip.id} publishableKey={publishableKey} />
            </section>
          ) : (
            <Alert tone="info" title="Pay at the property">
              Confirming books the rooms now. You pay the hotel when you arrive.
            </Alert>
          )}

          <div className="grid gap-4 border-t border-line-subtle pt-6">
            {publishableKey ? null : <ConfirmBooking bookingId={trip.id} />}
            <div className="flex items-start gap-2 text-sm text-fg-secondary">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              Changed your mind? Release the rooms so someone else can book them.
            </div>
            <div>
              <CancelTrip bookingId={trip.id} pending />
            </div>
          </div>
        </div>
        <div className="lg:self-start">
          <PriceSummary trip={trip} hotel={hotel} />
        </div>
      </div>
    </div>
  );
}

function CheckoutSkeleton() {
  return (
    <div
      className="mx-auto grid max-w-page gap-6 px-5 py-8 md:px-10"
      aria-busy="true"
      aria-label="Loading your booking"
    >
      <Skeleton className="h-12 rounded-md" />
      <div className="grid gap-10 lg:grid-cols-[1fr_24rem]">
        <Skeleton className="h-96 rounded-lg" />
        <Skeleton className="h-80 rounded-lg" />
      </div>
    </div>
  );
}
