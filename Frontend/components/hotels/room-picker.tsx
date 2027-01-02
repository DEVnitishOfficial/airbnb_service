"use client";

import { usePathname, useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { useQuery } from "@tanstack/react-query";
import { BedDouble, CalendarDays, DoorOpen } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { inputClasses } from "@/components/ui/field";
import { Alert, Badge, Skeleton } from "@/components/ui/misc";
import { postJson } from "@/lib/client-api";
import { isApiError } from "@/lib/api/errors";
import { summariseAvailability } from "@/lib/availability";
import { cn } from "@/lib/cn";
import { addDays, MAX_NIGHTS, nightsBetween, type Stay } from "@/lib/dates";
import { useToday } from "@/lib/use-today";
import { formatMoney, formatStayDate, plural, toMinor } from "@/lib/format";
import type { RoomCategory, RoomNight } from "@/lib/api/schemas";
import { ROOM_LABELS } from "@/lib/rooms";

// "Choose your room" on the hotel page: pick dates, see which room types are
// free for every night and what the stay costs. Dates live in the URL.

type Props = {
  rooms: RoomCategory[];
  initialStay: Stay | null;
  guests?: number;
  signedIn: boolean;
};

export function RoomPicker({ rooms, initialStay, guests, signedIn }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const ids = { checkIn: useId(), checkOut: useId(), error: useId() };
  const [checkIn, setCheckIn] = useState(initialStay?.checkIn ?? "");
  const [checkOut, setCheckOut] = useState(initialStay?.checkOut ?? "");

  // With Cache Components a visited page can stay mounted (hidden) and come
  // back with new URL dates: adopt them when they change. Not a `key`: this
  // picker's own router.replace would remount it on every date edit.
  const urlStay = initialStay ? `${initialStay.checkIn}/${initialStay.checkOut}` : "";
  const [seenUrlStay, setSeenUrlStay] = useState(urlStay);
  if (urlStay !== seenUrlStay) {
    setSeenUrlStay(urlStay);
    if (initialStay) {
      setCheckIn(initialStay.checkIn);
      setCheckOut(initialStay.checkOut);
    }
  }
  const todayDay = useToday();

  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const dateError =
    checkIn && todayDay && checkIn < todayDay
      ? "Check-in can't be in the past."
      : checkIn && checkOut && nights < 1
        ? "Check-out must be after check-in."
        : nights > MAX_NIGHTS
          ? `Stays can be up to ${MAX_NIGHTS} nights.`
          : null;
  const stay = checkIn && checkOut && !dateError ? { checkIn, checkOut } : null;

  function updateUrl(next: { checkIn: string; checkOut: string }) {
    const params = new URLSearchParams();
    if (next.checkIn && next.checkOut && nightsBetween(next.checkIn, next.checkOut) >= 1) {
      params.set("checkIn", next.checkIn);
      params.set("checkOut", next.checkOut);
    }
    if (guests) params.set("guests", String(guests));
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  const here = stay ? `${pathname}?checkIn=${stay.checkIn}&checkOut=${stay.checkOut}` : pathname;

  return (
    <div className="grid gap-5">
      <fieldset className="grid gap-3 rounded-lg border border-line-subtle bg-subtle p-4 sm:grid-cols-2">
        <legend className="sr-only">Your dates</legend>
        <div className="grid gap-1.5">
          <label htmlFor={ids.checkIn} className="text-sm font-semibold">
            Check in
          </label>
          <input
            id={ids.checkIn}
            type="date"
            className={inputClasses}
            min={todayDay || undefined}
            value={checkIn}
            aria-describedby={dateError ? ids.error : undefined}
            onChange={(e) => {
              const nextIn = e.target.value;
              const nextOut =
                checkOut && nextIn && checkOut > nextIn
                  ? checkOut
                  : nextIn
                    ? addDays(nextIn, 1)
                    : "";
              setCheckIn(nextIn);
              setCheckOut(nextOut);
              updateUrl({ checkIn: nextIn, checkOut: nextOut });
            }}
          />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={ids.checkOut} className="text-sm font-semibold">
            Check out
          </label>
          <input
            id={ids.checkOut}
            type="date"
            className={inputClasses}
            min={checkIn ? addDays(checkIn, 1) : todayDay ? addDays(todayDay, 1) : undefined}
            value={checkOut}
            aria-invalid={dateError ? true : undefined}
            aria-describedby={dateError ? ids.error : undefined}
            onChange={(e) => {
              setCheckOut(e.target.value);
              updateUrl({ checkIn, checkOut: e.target.value });
            }}
          />
        </div>
        {dateError ? (
          <p
            id={ids.error}
            role="alert"
            className="text-sm font-semibold text-danger-600 sm:col-span-2"
          >
            {dateError}
          </p>
        ) : null}
      </fieldset>

      {!stay ? (
        <p className="flex items-center gap-2 text-sm text-fg-secondary">
          <CalendarDays aria-hidden className="size-4" />
          Add your dates to see which rooms are free and the total price.
        </p>
      ) : null}

      <ul className="grid gap-4">
        {rooms.map((room) => (
          <RoomRow
            key={room.id}
            room={room}
            stay={stay}
            guests={guests ?? 2}
            signedIn={signedIn}
            returnTo={here}
          />
        ))}
      </ul>
    </div>
  );
}

function RoomRow({
  room,
  stay,
  guests,
  signedIn,
  returnTo,
}: {
  room: RoomCategory;
  stay: Stay | null;
  guests: number;
  signedIn: boolean;
  returnTo: string;
}) {
  const router = useRouter();
  const [reserving, setReserving] = useState(false);
  // Busy while checkout loads too. It ends with the navigation, so a guest who
  // comes Back (the page is kept, not remounted) finds Reserve usable again.
  const [navigating, startNavigation] = useTransition();
  const [reserveError, setReserveError] = useState<{ title: string; body: string } | null>(null);

  // Holds the rooms, then goes to checkout to confirm
  async function reserve() {
    if (!stay) return;
    setReserving(true);
    setReserveError(null);
    try {
      const { bookingId } = await postJson<{ bookingId: number }>("/api/bookings", {
        hotelId: room.hotelId,
        roomCategoryId: room.id,
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        guests,
      });
      startNavigation(() => router.push(`/book/${bookingId}`));
    } catch (error) {
      if (isApiError(error) && error.code === "UNAUTHORIZED") {
        router.push(`/signin?next=${encodeURIComponent(returnTo)}`);
        return;
      }
      setReserveError(reserveProblem(error));
    } finally {
      setReserving(false);
    }
  }

  const label = ROOM_LABELS[room.roomType];
  const query = useQuery({
    queryKey: ["availability", room.id, stay?.checkIn, stay?.checkOut],
    enabled: stay !== null,
    queryFn: ({ signal }) =>
      postJson<RoomNight[]>(
        "/api/rooms/available",
        { roomCategoryId: room.id, checkInDate: stay!.checkIn, checkOutDate: stay!.checkOut },
        signal,
      ),
  });
  const availability =
    stay && query.data ? summariseAvailability(query.data, stay.checkIn, stay.checkOut) : null;
  const soldOut = availability?.available === false;

  return (
    <li
      className={cn(
        "grid gap-4 rounded-lg border p-4 sm:grid-cols-[1fr_auto] sm:items-center",
        soldOut ? "border-line-subtle bg-subtle" : "border-line bg-surface",
      )}
    >
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={cn("t-title", soldOut && "text-fg-secondary")}>{label.name}</h3>
          {availability?.available ? (
            <Badge tone={availability.roomsLeft <= 2 ? "warning" : "success"}>
              {availability.roomsLeft} left
            </Badge>
          ) : null}
          {soldOut ? <Badge>Sold out for these dates</Badge> : null}
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-secondary">
          <span className="inline-flex items-center gap-1">
            <BedDouble aria-hidden className="size-4" /> {label.detail}
          </span>
          <span className="inline-flex items-center gap-1">
            <DoorOpen aria-hidden className="size-4" /> {room.roomCount}{" "}
            {plural(room.roomCount, "room", "rooms")} of this type
          </span>
        </p>
        {reserveError ? (
          <Alert tone="danger" title={reserveError.title} className="mt-2" role="alert">
            {reserveError.body}
          </Alert>
        ) : null}
        {query.isError ? (
          <Alert tone="danger" title="We couldn't check this room" className="mt-2" role="alert">
            {isApiError(query.error) && query.error.code === "RATE_LIMITED"
              ? "Too many checks at once. Wait a moment and change the dates again."
              : "Try again in a moment."}
          </Alert>
        ) : null}
      </div>

      <div className="grid justify-items-start gap-2 sm:justify-items-end">
        {stay && query.isPending ? (
          <Skeleton className="h-6 w-36" />
        ) : availability?.available ? (
          <p className="text-end">
            <span className="text-lg font-bold">{formatMoney(availability.totalMinor)}</span>
            <span className="block text-sm text-fg-secondary">
              total · {availability.nights} {plural(availability.nights, "night", "nights")},{" "}
              {formatStayDate(stay!.checkIn)} – {formatStayDate(stay!.checkOut)}
            </span>
          </p>
        ) : (
          <p>
            <span className="text-lg font-bold">
              {formatMoney(toMinor(room.price), { fractions: false })}
            </span>
            <span className="text-sm text-fg-secondary"> night</span>
          </p>
        )}
        {availability?.available ? (
          signedIn ? (
            <Button onClick={reserve} loading={reserving || navigating}>
              Reserve
            </Button>
          ) : (
            <ButtonLink href={`/signin?next=${encodeURIComponent(returnTo)}`}>
              Sign in to reserve
            </ButtonLink>
          )
        ) : null}
      </div>
    </li>
  );
}

/** What to tell a guest whose reserve failed, by the API's error code. */
function reserveProblem(error: unknown): { title: string; body: string } {
  if (isApiError(error)) {
    if (error.code === "CONFLICT" && /already have a booking/i.test(error.message)) {
      return {
        title: "You already have these dates here",
        body: "Find the booking in your trips to finish or change it.",
      };
    }
    if (error.code === "CONFLICT" || error.code === "NOT_FOUND") {
      return {
        title: "These rooms were just booked by someone else",
        body: "Nothing was charged. Pick another room type or dates.",
      };
    }
    if (error.code === "RATE_LIMITED") {
      return { title: "Too many attempts", body: "Wait a moment, then press Reserve again." };
    }
  }
  return { title: "We couldn't hold these rooms", body: "Try again in a moment." };
}
