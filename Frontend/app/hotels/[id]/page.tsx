import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChevronLeft, Clock, MapPin, Sparkles } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { HotelPhoto } from "@/components/hotels/hotel-card";
import { RoomPicker } from "@/components/hotels/room-picker";
import { SectionError } from "@/components/hotels/states";
import { Rating, Skeleton, Stars } from "@/components/ui/misc";
import { getHotel, getHotelReviews, getRoomCategories } from "@/lib/api/hotels";
import { parseStay } from "@/lib/dates";
import { formatCount, formatMoney, formatTime, plural, toMinor } from "@/lib/format";
import { getViewer } from "@/lib/session";
import type { Hotel } from "@/lib/api/schemas";

// Hotel detail (screens-discover.html #3): photos, the essentials, rooms with
// live availability for the guest's dates, and reviews from finished stays.

type Params = Promise<{ id: string }>;
type Query = Promise<Record<string, string | string[] | undefined>>;

function hotelId(raw: string): number | null {
  return /^\d{1,10}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const id = hotelId((await params).id);
  // A gateway failure is not a missing stay: keep the default title, and let the
  // page's error boundary explain
  const hotel = id ? await getHotel(id).catch(() => undefined) : null;
  if (hotel === undefined) return {};
  if (!hotel) return { title: "Stay not found" };
  return {
    title: hotel.name,
    description:
      hotel.description?.slice(0, 160) ??
      `${hotel.name} in ${hotel.location}. See rooms and book with the full price up front.`,
  };
}

export default function HotelPage({ params, searchParams }: PageProps<"/hotels/[id]">) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        <Suspense fallback={<HotelSkeleton />}>
          <HotelDetail params={params} searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function HotelDetail({ params, searchParams }: { params: Params; searchParams: Query }) {
  const id = hotelId((await params).id);
  if (!id) notFound();
  const hotel = await getHotel(id);
  if (!hotel) notFound();

  const query = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const stay = parseStay(one(query.checkIn), one(query.checkOut));
  const guestsN = Math.trunc(Number(one(query.guests)));
  const guests = guestsN >= 1 && guestsN <= 8 ? guestsN : undefined;
  const photos = (hotel.imageUrls ?? []).filter((url) => url.startsWith("https://")).slice(0, 5);

  return (
    <article className="mx-auto grid max-w-page gap-8 px-5 py-6 md:px-10 md:py-8">
      <div className="grid gap-3">
        <Link
          href="/search"
          className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-fg-secondary hover:text-fg"
        >
          <ChevronLeft aria-hidden className="size-4" /> All stays
        </Link>
        <h1 className="t-h2">{hotel.name}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <Rating value={hotel.rating} count={hotel.ratingCount} />
          <span className="inline-flex items-center gap-1 text-fg-secondary">
            <MapPin aria-hidden className="size-4" />
            {[hotel.address, hotel.city, hotel.country].filter(Boolean).join(", ")}
          </span>
        </div>
      </div>

      <Gallery hotel={hotel} photos={photos} />

      <div className="grid gap-12 lg:grid-cols-[1fr_22rem]">
        <div className="grid content-start gap-10">
          <section aria-labelledby="about" className="grid gap-4">
            <h2 id="about" className="t-h3">
              About this stay
            </h2>
            {hotel.description ? (
              <p className="max-w-[44rem] whitespace-pre-line text-fg-secondary">
                {hotel.description}
              </p>
            ) : (
              <p className="text-fg-secondary">
                A stay in {hotel.location}. The hotel hasn&apos;t added a description yet.
              </p>
            )}
            {hotel.checkInTime || hotel.checkOutTime ? (
              <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                <Clock aria-hidden className="size-4 text-fg-secondary" />
                {hotel.checkInTime ? (
                  <span>Check-in from {formatTime(hotel.checkInTime)}</span>
                ) : null}
                {hotel.checkOutTime ? (
                  <span>Check-out by {formatTime(hotel.checkOutTime)}</span>
                ) : null}
              </p>
            ) : null}
          </section>

          {hotel.amenities?.length ? (
            <section aria-labelledby="amenities" className="grid gap-4">
              <h2 id="amenities" className="t-h3">
                What this place offers
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {hotel.amenities.map((amenity) => (
                  <li key={amenity} className="flex items-center gap-3">
                    <Sparkles aria-hidden className="size-4 text-brand-700" />
                    {amenity}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="rooms" className="grid gap-4" id="choose-room">
            <h2 id="rooms" className="t-h3">
              Choose your room
            </h2>
            <Suspense fallback={<Skeleton className="h-48 rounded-lg" />}>
              <Rooms hotelId={hotel.id} stay={stay} guests={guests} />
            </Suspense>
          </section>

          <section aria-labelledby="reviews" className="grid gap-6" id="reviews-section">
            <h2 id="reviews" className="t-h3">
              Reviews
            </h2>
            <Suspense fallback={<Skeleton className="h-40 rounded-lg" />}>
              <Reviews hotel={hotel} />
            </Suspense>
          </section>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Suspense fallback={<Skeleton className="h-44 rounded-lg" />}>
            <PriceCard hotelId={hotel.id} />
          </Suspense>
        </aside>
      </div>
    </article>
  );
}

function Gallery({ hotel, photos }: { hotel: Hotel; photos: string[] }) {
  const [main, ...rest] = photos;
  return (
    <div className="grid gap-2 md:grid-cols-4 md:grid-rows-2 md:[height:28rem]">
      <HotelPhoto
        id={hotel.id}
        name={hotel.name}
        src={main}
        priority
        sizes="(min-width: 768px) 50vw, 100vw"
        className="aspect-[16/10] rounded-lg md:col-span-2 md:row-span-2 md:aspect-auto"
      />
      {[0, 1, 2, 3].map((i) => (
        <HotelPhoto
          key={i}
          id={hotel.id + i + 1}
          name={hotel.name}
          src={rest[i]}
          sizes="25vw"
          className="hidden rounded-lg md:block"
        />
      ))}
    </div>
  );
}

async function Rooms({
  hotelId,
  stay,
  guests,
}: {
  hotelId: number;
  stay: ReturnType<typeof parseStay>;
  guests?: number;
}) {
  let rooms;
  try {
    rooms = await getRoomCategories(hotelId);
  } catch (error) {
    return <SectionError error={error} what="rooms" />;
  }
  if (rooms.length === 0) {
    return <p className="text-fg-secondary">This hotel hasn&apos;t listed any rooms yet.</p>;
  }
  const viewer = await getViewer().catch(() => null);
  return <RoomPicker rooms={rooms} initialStay={stay} guests={guests} signedIn={viewer !== null} />;
}

async function PriceCard({ hotelId }: { hotelId: number }) {
  const rooms = await getRoomCategories(hotelId).catch(() => []);
  const from = rooms.length ? Math.min(...rooms.map((r) => r.price)) : null;
  return (
    <div className="grid gap-4 rounded-lg bg-surface p-6 shadow-md">
      {from !== null ? (
        <p>
          <span className="text-sm text-fg-secondary">From </span>
          <span className="text-2xl font-bold">
            {formatMoney(toMinor(from), { fractions: false })}
          </span>
          <span className="text-fg-secondary"> night</span>
        </p>
      ) : (
        <p className="font-semibold">Rooms coming soon</p>
      )}
      <p className="text-sm text-fg-secondary">
        Taxes and fees are included. Choose dates and a room to see the total.
      </p>
      <a
        href="#choose-room"
        className="rounded-md bg-action px-4 py-3 text-center font-semibold text-fg-inverse hover:bg-action-hover"
      >
        Check availability
      </a>
    </div>
  );
}

async function Reviews({ hotel }: { hotel: Hotel }) {
  let reviews;
  try {
    reviews = await getHotelReviews(hotel.id);
  } catch (error) {
    return <SectionError error={error} what="reviews" />;
  }
  if (reviews.length === 0) {
    return <p className="text-fg-secondary">No reviews yet. Guests can review after their stay.</p>;
  }
  return (
    <>
      <p className="flex items-center gap-3">
        <Rating value={hotel.rating} />
        <span className="text-fg-secondary">
          {formatCount(reviews.length)} {plural(reviews.length, "review", "reviews")} from guests
          who stayed
        </span>
      </p>
      <ul className="grid gap-8 md:grid-cols-2">
        {reviews.slice(0, 6).map((review, i) => (
          <li key={`${review.userId}-${i}`} className="grid content-start gap-2">
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="grid size-10 place-items-center rounded-full bg-brand-100 text-sm font-bold text-brand-800"
              >
                {(review.username || "G").slice(0, 2).toUpperCase()}
              </span>
              <b className="font-semibold">{review.username || "Guest"}</b>
            </div>
            <Stars value={Math.round(review.rating)} />
            <p className="text-sm text-fg-secondary">{review.comment}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

function HotelSkeleton() {
  return (
    <div
      className="mx-auto grid max-w-page gap-6 px-5 py-8 md:px-10"
      aria-busy="true"
      aria-label="Loading stay"
    >
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-5 w-1/2" />
      <Skeleton className="h-[28rem] rounded-lg" />
    </div>
  );
}
