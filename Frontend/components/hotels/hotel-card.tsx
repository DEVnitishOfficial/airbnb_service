import Image from "next/image";
import Link from "next/link";
import { MapPin } from "lucide-react";
import { Rating, placeholderFor } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import type { HotelSummary } from "@/lib/api/schemas";

/**
 * A photo over the hotel's placeholder: the placeholder shows when there is
 * no photo, and stays visible if the photo's host fails to serve it.
 */
export function HotelPhoto({
  id,
  name,
  src,
  className,
  priority = false,
  sizes = "(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw",
}: {
  id: number;
  name: string;
  src?: string | null;
  className?: string;
  priority?: boolean;
  sizes?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden rounded-lg", placeholderFor(id), className)}>
      {src ? (
        // Hotel photos come from any https host an admin entered, so they are
        // not routed through the image optimizer (it would fetch any URL).
        <Image
          src={src}
          alt={`${name}, photo`}
          fill
          unoptimized
          priority={priority}
          sizes={sizes}
          // A broken image would show its alt text over the placeholder; screen
          // readers still get the alt
          className="object-cover text-transparent"
        />
      ) : null}
    </div>
  );
}

/** Carries the guest's dates and party size through to the hotel page. */
export function hotelHref(
  id: number,
  stay?: { checkIn?: string; checkOut?: string; guests?: number },
) {
  const params = new URLSearchParams();
  if (stay?.checkIn && stay.checkOut) {
    params.set("checkIn", stay.checkIn);
    params.set("checkOut", stay.checkOut);
  }
  if (stay?.guests) params.set("guests", String(stay.guests));
  const query = params.toString();
  return query ? `/hotels/${id}?${query}` : `/hotels/${id}`;
}

export function HotelCard({
  hotel,
  href,
  priority,
}: {
  hotel: HotelSummary;
  href: string;
  priority?: boolean;
}) {
  return (
    <article className="group relative grid content-start gap-3">
      <HotelPhoto id={hotel.id} name={hotel.name} className="aspect-[4/3]" priority={priority} />
      <div className="grid gap-1">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold text-fg">
            {/* The whole card is the link; the heading names it */}
            <Link
              href={href}
              className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none group-focus-within:underline"
            >
              {hotel.name}
            </Link>
          </h3>
          <Rating value={hotel.rating} className="shrink-0" />
        </div>
        <p className="flex items-center gap-1 text-sm text-fg-secondary">
          <MapPin aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{hotel.location}</span>
        </p>
      </div>
    </article>
  );
}
