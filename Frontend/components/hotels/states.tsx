import { SearchX, WifiOff } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { isApiError } from "@/lib/api/errors";

// Loading, empty and error states for lists of hotels (screens-states.html).

export function HotelGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4"
      aria-busy="true"
      aria-label="Loading stays"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="grid gap-3">
          <Skeleton className="aspect-[4/3] rounded-lg" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function NoResults({ query }: { query?: string }) {
  return (
    <div className="grid justify-items-center gap-3 rounded-lg border border-dashed border-line px-6 py-16 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-muted text-fg-secondary">
        <SearchX aria-hidden className="size-6" />
      </span>
      <h2 className="t-h3">No stays match{query ? ` “${query}”` : ""}</h2>
      <p className="max-w-[28rem] text-fg-secondary">
        Try a city or hotel name, or clear the rating filter.
      </p>
      <ButtonLink href="/search" variant="secondary" className="mt-2">
        Clear filters
      </ButtonLink>
    </div>
  );
}

/** Shown in place of a section when its data could not be loaded. */
export function SectionError({ error, what }: { error: unknown; what: string }) {
  const reference = isApiError(error) ? error.reference : undefined;
  return (
    <div
      role="alert"
      className="grid justify-items-center gap-2 rounded-lg bg-subtle px-6 py-12 text-center"
    >
      <WifiOff aria-hidden className="size-6 text-fg-secondary" />
      <p className="font-semibold">We couldn&apos;t load {what} right now.</p>
      <p className="text-sm text-fg-secondary">
        Refresh the page to try again.
        {reference ? (
          <>
            {" "}
            Reference <span className="font-mono">{reference.slice(0, 13)}</span>
          </>
        ) : null}
      </p>
    </div>
  );
}
