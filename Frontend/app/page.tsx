import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Clock, ReceiptText, Star } from "lucide-react";
import { SearchBar } from "@/components/search-bar";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { HotelCard, hotelHref } from "@/components/hotels/hotel-card";
import { HotelGridSkeleton, SectionError } from "@/components/hotels/states";
import { searchHotels } from "@/lib/api/hotels";

// Home (screens-discover.html #1): the search bar above the fold, then the
// best-rated stays and the three promises the booking flow keeps.

export default function HomePage() {
  return (
    <>
      <SiteHeader overPhoto />
      <main id="main" className="flex-1">
        <section className="relative isolate overflow-hidden ph-sea">
          {/* Darkens the top for the header and the bottom for the headline */}
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(14,32,32,0.55)_0%,rgba(14,32,32,0.15)_35%,rgba(14,32,32,0.45)_100%)]"
          />
          <div className="mx-auto grid max-w-page gap-8 px-5 pb-20 pt-40 md:px-10 md:pb-28 md:pt-52">
            <div className="grid max-w-[44rem] gap-4 text-fg-inverse">
              <p className="t-overline text-accent-300">Hand-picked hotels</p>
              <h1 className="t-h1 md:t-display">Stays worth the journey</h1>
              <p className="text-lg text-white/90">
                Compare rooms, see real availability and book in minutes, with the full price up
                front.
              </p>
            </div>
            <SearchBar className="max-w-[66rem]" />
          </div>
        </section>

        <section
          aria-labelledby="favourites"
          className="mx-auto grid max-w-page gap-8 px-5 py-16 md:px-10 md:py-20"
        >
          <div className="flex items-end justify-between gap-4">
            <div className="grid gap-1">
              <h2 id="favourites" className="t-h2">
                Guest favourites
              </h2>
              <p className="text-fg-secondary">The highest-rated stays, from real reviews</p>
            </div>
            <Link
              href="/search"
              className="inline-flex items-center gap-1 text-sm font-semibold text-link hover:underline"
            >
              Show all <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
          <Suspense fallback={<HotelGridSkeleton count={4} />}>
            <Favourites />
          </Suspense>
        </section>

        <section className="mx-auto max-w-page px-5 pb-20 md:px-10">
          <ul className="grid gap-6 rounded-xl bg-brand-50 p-8 md:grid-cols-3">
            {[
              {
                icon: ReceiptText,
                title: "The price you see is the price you pay",
                body: "Taxes and fees included before you book.",
              },
              {
                icon: Clock,
                title: "Rooms held while you pay",
                body: "Nobody else can take them for 10 minutes.",
              },
              {
                icon: Star,
                title: "Reviews from real stays",
                body: "Only guests who finished a stay can review it.",
              },
            ].map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3">
                <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-brand-700" />
                <div className="grid gap-0.5">
                  <strong className="font-semibold">{title}</strong>
                  <span className="text-sm text-fg-secondary">{body}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

async function Favourites() {
  let hotels;
  try {
    ({ hotels } = await searchHotels({ limit: 4 }));
  } catch (error) {
    return <SectionError error={error} what="stays" />;
  }
  if (hotels.length === 0) {
    return <p className="text-fg-secondary">No stays are listed yet.</p>;
  }
  return (
    <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
      {hotels.map((hotel, i) => (
        <HotelCard key={hotel.id} hotel={hotel} href={hotelHref(hotel.id)} priority={i < 2} />
      ))}
    </div>
  );
}
