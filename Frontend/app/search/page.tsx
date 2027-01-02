import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SearchBar } from "@/components/search-bar";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Pagination } from "@/components/pagination";
import { HotelCard, hotelHref } from "@/components/hotels/hotel-card";
import { HotelGridSkeleton, NoResults, SectionError } from "@/components/hotels/states";
import { Skeleton } from "@/components/ui/misc";
import { searchHotels } from "@/lib/api/hotels";
import { cn } from "@/lib/cn";
import { parseStay } from "@/lib/dates";
import { formatCount, formatStayDate, plural } from "@/lib/format";

export const metadata: Metadata = { title: "Search stays" };

// Search results (screens-discover.html #2). Every filter lives in the URL.

type Query = Record<string, string | string[] | undefined>;

const RATING_FILTERS = [
  { label: "Any rating", value: undefined },
  { label: "4+ stars", value: 4 },
  { label: "4.5+ stars", value: 4.5 },
] as const;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** The search from the URL, with anything invalid dropped rather than trusted. */
function readQuery(query: Query) {
  const q = first(query.q)?.trim().slice(0, 100) || undefined;
  const rating = Number(first(query.minRating));
  const minRating = RATING_FILTERS.some((f) => f.value === rating) ? rating : undefined;
  const page = Math.max(1, Math.min(1000, Math.trunc(Number(first(query.page))) || 1));
  const stay = parseStay(first(query.checkIn), first(query.checkOut));
  const guestsN = Math.trunc(Number(first(query.guests)));
  const guests = guestsN >= 1 && guestsN <= 8 ? guestsN : undefined;
  return { q, minRating, page, stay, guests };
}

function hrefWith(
  query: ReturnType<typeof readQuery>,
  patch: Partial<ReturnType<typeof readQuery>>,
) {
  const next = { ...query, ...patch };
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.stay) {
    params.set("checkIn", next.stay.checkIn);
    params.set("checkOut", next.stay.checkOut);
  }
  if (next.guests) params.set("guests", String(next.guests));
  if (next.minRating) params.set("minRating", String(next.minRating));
  if (next.page > 1) params.set("page", String(next.page));
  const s = params.toString();
  return s ? `/search?${s}` : "/search";
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        <div className="border-b border-line-subtle bg-surface">
          <div className="mx-auto max-w-page px-5 py-4 md:px-10">
            <Suspense fallback={<Skeleton className="h-16 rounded-full" />}>
              <SearchBarFromUrl searchParams={searchParams} />
            </Suspense>
          </div>
        </div>
        <div className="mx-auto grid max-w-page gap-8 px-5 py-8 md:px-10">
          <Suspense
            fallback={
              <>
                <Skeleton className="h-8 w-64" />
                <HotelGridSkeleton />
              </>
            }
          >
            <Results searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

async function SearchBarFromUrl({ searchParams }: { searchParams: Promise<Query> }) {
  const query = readQuery(await searchParams);
  return (
    <SearchBar
      compact
      initial={{
        where: query.q ?? "",
        checkIn: query.stay?.checkIn,
        checkOut: query.stay?.checkOut,
        guests: query.guests,
      }}
    />
  );
}

async function Results({ searchParams }: { searchParams: Promise<Query> }) {
  const query = readQuery(await searchParams);
  let result;
  try {
    result = await searchHotels({ q: query.q, minRating: query.minRating, page: query.page });
  } catch (error) {
    return <SectionError error={error} what="search results" />;
  }
  const { hotels, meta } = result;

  return (
    <>
      <div className="grid gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="t-h3">
            {formatCount(meta.total)} {plural(meta.total, "stay", "stays")}
            {query.q ? <> for “{query.q}”</> : null}
          </h1>
          {query.stay ? (
            <p className="text-sm text-fg-secondary">
              {formatStayDate(query.stay.checkIn)} – {formatStayDate(query.stay.checkOut)}
              {query.guests
                ? ` · ${query.guests} ${plural(query.guests, "guest", "guests")}`
                : null}
            </p>
          ) : null}
        </div>
        <nav aria-label="Filter by rating" className="flex flex-wrap gap-2">
          {RATING_FILTERS.map((filter) => {
            const selected = query.minRating === filter.value;
            return (
              <Link
                key={filter.label}
                href={hrefWith(query, { minRating: filter.value, page: 1 })}
                aria-current={selected ? "true" : undefined}
                className={cn(
                  "rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
                  selected
                    ? "border-inverse bg-inverse text-fg-inverse"
                    : "border-line bg-surface hover:border-line-strong",
                )}
              >
                {filter.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {hotels.length === 0 ? (
        <NoResults query={query.q} />
      ) : (
        <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {hotels.map((hotel, i) => (
            <HotelCard
              key={hotel.id}
              hotel={hotel}
              priority={i < 4}
              href={hotelHref(hotel.id, { ...query.stay, guests: query.guests })}
            />
          ))}
        </div>
      )}

      <Pagination
        page={meta.page}
        totalPages={meta.totalPages}
        hrefFor={(page) => hrefWith(query, { page })}
      />
    </>
  );
}
