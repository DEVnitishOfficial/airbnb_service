import Link from "next/link";
import { LogoMark } from "@/components/ui/misc";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-line-subtle bg-surface">
      <div className="mx-auto grid max-w-page gap-8 px-5 py-12 md:grid-cols-[2fr_1fr_1fr] md:px-10">
        <div className="grid content-start gap-3">
          <span className="flex items-center gap-2 font-display text-xl font-semibold text-brand-800">
            <LogoMark className="size-7" /> Staywise
          </span>
          <p className="max-w-[24rem] text-sm text-fg-secondary">
            Hand-picked hotels with real availability and the full price up front.
          </p>
        </div>
        <nav aria-label="Explore" className="grid content-start gap-2 text-sm">
          <strong className="font-semibold">Explore</strong>
          <Link href="/search" className="text-fg-secondary hover:text-fg">
            All stays
          </Link>
          <Link href="/search?minRating=4.5" className="text-fg-secondary hover:text-fg">
            Guest favourites
          </Link>
        </nav>
        <nav aria-label="Your account" className="grid content-start gap-2 text-sm">
          <strong className="font-semibold">Account</strong>
          <Link href="/signin" className="text-fg-secondary hover:text-fg">
            Sign in
          </Link>
          <Link href="/signup" className="text-fg-secondary hover:text-fg">
            Create account
          </Link>
        </nav>
      </div>
      <div className="border-t border-line-subtle">
        <p className="mx-auto max-w-page px-5 py-5 text-xs text-fg-muted md:px-10">
          © Staywise. A portfolio project: bookings are not real.
        </p>
      </div>
    </footer>
  );
}
