// All user-visible numbers, money and dates go through Intl with the visitor's
// locale. Nothing is formatted by hand.

/** en-GB first (see the design system); the next step reads the visitor's choice. */
export const DEFAULT_LOCALE = "en-GB";
/** The API has no currency per hotel yet; prices are shown in GBP. */
export const DEFAULT_CURRENCY = "GBP";

/** Money in minor units (pence, cents) to a display string. */
export function formatMoney(
  minor: number,
  { currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE, fractions = true } = {},
): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: fractions ? undefined : 0,
    maximumFractionDigits: fractions ? undefined : 0,
  }).format(minor / 100);
}

/** Whole currency units (how room prices arrive) to minor units, exactly. */
export function toMinor(whole: number): number {
  return Math.round(whole * 100);
}

/** 4.5 → "4.50"; the design shows ratings to two decimals on cards. */
export function formatRating(rating: number, locale = DEFAULT_LOCALE): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rating);
}

export function formatCount(n: number, locale = DEFAULT_LOCALE): string {
  return new Intl.NumberFormat(locale).format(n);
}

/** "2027-09-12" → "Fri 12 Sept" (en-GB). Stay dates have no time zone, so they are read as UTC. */
export function formatStayDate(
  iso: string,
  locale = DEFAULT_LOCALE,
  options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" },
): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(
    new Date(`${iso.slice(0, 10)}T00:00:00Z`),
  );
}

/** "15:00:00" → "15:00" in en-GB, "3:00 PM" in en-US. */
export function formatTime(hhmm: string, locale = DEFAULT_LOCALE): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2000, 0, 1, h, m)));
}

export function plural(n: number, one: string, many: string, locale = DEFAULT_LOCALE): string {
  return new Intl.PluralRules(locale).select(n) === "one" ? one : many;
}
