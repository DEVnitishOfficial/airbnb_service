"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addDays, MAX_NIGHTS, nightsBetween } from "@/lib/dates";
import { useToday } from "@/lib/use-today";
import { cn } from "@/lib/cn";
import { draftFrom, searchHref, useSearchDraft, type SearchDraft } from "@/stores/search-draft";

// The search bar: where, check in, check out, guests. Submitting goes to
// /search with the fields in the URL. Native date inputs give every browser
// an accessible, localised picker.

type Props = { initial?: Partial<SearchDraft>; className?: string; compact?: boolean };

export function SearchBar({ initial, className, compact = false }: Props) {
  const router = useRouter();
  const draft = useSearchDraft();
  const ids = {
    where: useId(),
    checkIn: useId(),
    checkOut: useId(),
    guests: useId(),
    error: useId(),
  };
  const [error, setError] = useState<string | null>(null);

  // Without a submitted search (the home page), pick up the tab's draft. On the
  // results page the URL is the search: every field follows it, also when Back
  // or a filter link changes the URL while this bar stays mounted.
  const urlSearch = initial ? JSON.stringify(draftFrom(initial)) : null;
  useEffect(() => {
    void Promise.resolve(useSearchDraft.persist.rehydrate()).then(() => {
      if (urlSearch) useSearchDraft.getState().set(JSON.parse(urlSearch) as SearchDraft);
    });
  }, [urlSearch]);

  const minCheckIn = useToday() || undefined;
  const minCheckOut = draft.checkIn
    ? addDays(draft.checkIn, 1)
    : minCheckIn
      ? addDays(minCheckIn, 1)
      : undefined;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (draft.checkIn && minCheckIn && draft.checkIn < minCheckIn) {
      return setError("Check-in can't be in the past.");
    }
    if (draft.checkIn && draft.checkOut) {
      const nights = nightsBetween(draft.checkIn, draft.checkOut);
      if (nights < 1) return setError("Check-out must be after check-in.");
      if (nights > MAX_NIGHTS) return setError(`Stays can be up to ${MAX_NIGHTS} nights.`);
    } else if (draft.checkIn || draft.checkOut) {
      return setError("Add both dates, or leave both empty.");
    }
    setError(null);
    router.push(searchHref(draft));
  }

  const cell = "grid min-w-0 gap-0.5 px-5 py-2.5 text-start";
  const label = "text-xs font-semibold text-fg";
  const input =
    "w-full min-w-0 bg-transparent text-sm text-fg placeholder:text-fg-secondary focus-visible:outline-none";

  return (
    <form
      role="search"
      aria-label="Search stays"
      onSubmit={onSubmit}
      noValidate
      className={cn("w-full", className)}
    >
      <div
        className={cn(
          "grid items-stretch rounded-xl bg-surface shadow-lg ring-1 ring-line-subtle",
          "grid-cols-1 divide-y divide-line-subtle md:grid-cols-[1.4fr_1fr_1fr_0.9fr_auto] md:divide-x md:divide-y-0",
          compact ? "md:rounded-full" : "p-2",
        )}
      >
        <div className={cn(cell, "focus-within:rounded-lg focus-within:bg-subtle")}>
          <label htmlFor={ids.where} className={label}>
            Where
          </label>
          <input
            id={ids.where}
            name="where"
            className={input}
            placeholder="Search destinations"
            autoComplete="off"
            value={draft.where}
            onChange={(e) => draft.set({ where: e.target.value })}
          />
        </div>
        <div className={cn(cell, "focus-within:rounded-lg focus-within:bg-subtle")}>
          <label htmlFor={ids.checkIn} className={label}>
            Check in
          </label>
          <input
            id={ids.checkIn}
            type="date"
            name="checkIn"
            className={input}
            min={minCheckIn}
            value={draft.checkIn}
            aria-describedby={error ? ids.error : undefined}
            onChange={(e) => {
              const checkIn = e.target.value;
              const keepOut = draft.checkOut && checkIn && draft.checkOut > checkIn;
              draft.set({
                checkIn,
                checkOut: keepOut ? draft.checkOut : checkIn ? addDays(checkIn, 1) : "",
              });
            }}
          />
        </div>
        <div className={cn(cell, "focus-within:rounded-lg focus-within:bg-subtle")}>
          <label htmlFor={ids.checkOut} className={label}>
            Check out
          </label>
          <input
            id={ids.checkOut}
            type="date"
            name="checkOut"
            className={input}
            min={minCheckOut}
            value={draft.checkOut}
            aria-describedby={error ? ids.error : undefined}
            onChange={(e) => draft.set({ checkOut: e.target.value })}
          />
        </div>
        <div className={cn(cell, "focus-within:rounded-lg focus-within:bg-subtle")}>
          <label htmlFor={ids.guests} className={label}>
            Guests
          </label>
          <select
            id={ids.guests}
            name="guests"
            className={cn(input, "cursor-pointer")}
            value={draft.guests}
            onChange={(e) => draft.set({ guests: Number(e.target.value) })}
          >
            {Array.from({ length: 8 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? "guest" : "guests"}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center p-2 md:p-1.5">
          <Button
            type="submit"
            size="lg"
            className="w-full md:w-auto"
            icon={<Search aria-hidden className="size-5" />}
          >
            Search
          </Button>
        </div>
      </div>
      <p
        id={ids.error}
        role="alert"
        className={cn(
          "mt-2 w-fit rounded-md bg-surface px-3 py-1.5 text-sm font-semibold text-danger-600 shadow-sm",
          !error && "sr-only",
        )}
      >
        {error}
      </p>
    </form>
  );
}
