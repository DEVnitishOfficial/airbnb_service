import Link from "next/link";
import { Lock } from "lucide-react";
import { LogoMark } from "@/components/ui/misc";

// Checkout drops the site navigation, so nothing pulls the guest away mid-booking.
export function CheckoutHeader() {
  return (
    <header className="border-b border-line-subtle bg-surface">
      <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-6 px-5 md:px-10">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md font-display text-[20px] font-semibold text-brand-800"
        >
          <LogoMark />
          Staywise
        </Link>
        <span className="inline-flex items-center gap-1.5 text-sm text-fg-secondary">
          <Lock aria-hidden className="size-4" /> Secure checkout
        </span>
      </div>
    </header>
  );
}
