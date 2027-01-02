import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { Luggage } from "lucide-react";
import { Pagination } from "@/components/pagination";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { TripCard } from "@/components/trips/trip-card";
import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { SectionError } from "@/components/hotels/states";
import { listTrips } from "@/lib/api/bookings";
import { getHotel } from "@/lib/api/hotels";
import type { Trip } from "@/lib/api/schemas";
import { orSignIn, requireToken } from "@/lib/session";
import { readPage, tripGroup, utcToday, type TripGroup } from "@/lib/trips";

export const metadata: Metadata = { title: "Trips", robots: { index: false } };

export default function TripsPage({ searchParams }: PageProps<"/trips">) {
  return (
    <>
      <SiteHeader />
      <main
        id="main"
        className="mx-auto grid w-full max-w-page flex-1 content-start gap-8 px-5 py-8 md:px-10"
      >
        <h1 className="t-h1">Trips</h1>
        <Suspense fallback={<TripsSkeleton />}>
          <TripLists searchParams={searchParams} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

const SECTIONS: { group: TripGroup; title: string }[] = [
  { group: "upcoming", title: "Upcoming" },
  { group: "past", title: "Past" },
  { group: "closed", title: "Cancelled and expired" },
];

const TRIPS_PER_PAGE = 20;

const hrefForPage = (page: number) => (page > 1 ? `/trips?page=${page}` : "/trips");

async function TripLists({ searchParams }: { searchParams: PageProps<"/trips">["searchParams"] }) {
  const page = readPage((await searchParams).page);
  const here = hrefForPage(page);
  const token = await requireToken(here);
  let trips: Trip[];
  let totalPages: number;
  try {
    ({
      trips,
      meta: { totalPages },
    } = await orSignIn(here, () => listTrips(token, page, TRIPS_PER_PAGE)));
  } catch (error) {
    // orSignIn redirects by throwing: let that through to Next.js
    unstable_rethrow(error);
    return <SectionError error={error} what="your trips" />;
  }
  if (trips.length === 0 && page > 1) {
    // Past the last page (a stale link, or trips since cancelled away)
    return (
      <div className="grid justify-items-center gap-3 rounded-lg bg-subtle px-6 py-16 text-center">
        <h2 className="t-h3">No trips on this page</h2>
        <ButtonLink href="/trips">Back to your trips</ButtonLink>
      </div>
    );
  }
  if (trips.length === 0) {
    return (
      <div className="grid justify-items-center gap-3 rounded-lg bg-subtle px-6 py-16 text-center">
        <Luggage aria-hidden className="size-8 text-fg-secondary" />
        <h2 className="t-h3">No trips yet</h2>
        <p className="text-fg-secondary">When you book a stay, it appears here.</p>
        <ButtonLink href="/search">Find a stay</ButtonLink>
      </div>
    );
  }

  // One lookup per hotel, shared by its trips (getHotel is cached per request)
  const hotels = new Map(
    await Promise.all(
      [...new Set(trips.map((t) => t.hotelId))].map(
        async (id) => [id, await getHotel(id).catch(() => null)] as const,
      ),
    ),
  );
  const today = utcToday();
  const byGroup = (group: TripGroup) => trips.filter((t) => tripGroup(t, today) === group);
  // The API lists the latest check-in first; upcoming reads best soonest first
  const ordered = (group: TripGroup, list: Trip[]) =>
    group === "upcoming" ? [...list].reverse() : list;

  return (
    <div className="grid gap-10">
      {SECTIONS.map(({ group, title }) => {
        const list = byGroup(group);
        if (list.length === 0) return null;
        return (
          <section key={group} aria-labelledby={`trips-${group}`} className="grid gap-4">
            <h2 id={`trips-${group}`} className="t-h3">
              {title} <span className="text-fg-secondary">· {list.length}</span>
            </h2>
            <ul className="grid gap-4">
              {ordered(group, list).map((trip) => (
                <TripCard key={trip.id} trip={trip} hotel={hotels.get(trip.hotelId) ?? null} />
              ))}
            </ul>
          </section>
        );
      })}
      <Pagination page={page} totalPages={totalPages} hrefFor={hrefForPage} />
    </div>
  );
}

function TripsSkeleton() {
  return (
    <div className="grid gap-4" aria-busy="true" aria-label="Loading your trips">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-32 rounded-lg" />
      ))}
    </div>
  );
}
