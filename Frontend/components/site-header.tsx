import Link from "next/link";
import { Suspense } from "react";
import { Globe } from "lucide-react";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { LogoMark, Skeleton } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import type { User } from "@/lib/api/schemas";
import { getViewer } from "@/lib/session";

// The site header. On a photo (the home hero) it is transparent with white
// text; elsewhere it sits on the surface with a hairline.

export function SiteHeader({ overPhoto = false }: { overPhoto?: boolean }) {
  return (
    <header
      className={cn(
        "z-30 w-full",
        overPhoto
          ? "absolute inset-x-0 top-0 text-fg-inverse"
          : "sticky top-0 border-b border-line-subtle bg-surface/95 backdrop-blur-[8px]",
      )}
    >
      <div className="mx-auto flex h-18 max-w-page items-center justify-between gap-6 px-5 md:px-10">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md font-display text-[22px] font-semibold tracking-[-0.01em]"
        >
          <LogoMark />
          <span className={overPhoto ? "text-fg-inverse" : "text-brand-800"}>Staywise</span>
        </Link>
        <nav aria-label="Account" className="flex items-center gap-1 sm:gap-2">
          <span
            className={cn(
              buttonClasses({ variant: overPhoto ? "ghost-inverse" : "ghost", size: "sm" }),
              "pointer-events-none hidden sm:inline-flex",
            )}
            title="Language and currency (more coming)"
          >
            <Globe aria-hidden className="size-4" />
            EN · £
          </span>
          <Suspense fallback={<Skeleton className="h-9 w-40 rounded-md opacity-40" />}>
            <AccountActions overPhoto={overPhoto} />
          </Suspense>
        </nav>
      </div>
    </header>
  );
}

async function AccountActions({ overPhoto }: { overPhoto: boolean }) {
  let viewer: User | null;
  try {
    viewer = await getViewer();
  } catch {
    // The account lookup failed (rate limit, gateway down), but the page's own
    // content may be fine: say so here, and keep a way to sign out
    return (
      <div className="flex items-center gap-2">
        <span
          className={cn("text-sm", overPhoto ? "text-fg-inverse" : "text-fg-secondary")}
          role="status"
        >
          Account unavailable
        </span>
        <SignOutButton overPhoto={overPhoto} />
      </div>
    );
  }
  if (!viewer) {
    return (
      <>
        <ButtonLink href="/signin" variant={overPhoto ? "ghost-inverse" : "ghost"} size="sm">
          Sign in
        </ButtonLink>
        <ButtonLink
          href="/signup"
          size="sm"
          variant={overPhoto ? "secondary" : "primary"}
          className={overPhoto ? "border-transparent" : undefined}
        >
          Create account
        </ButtonLink>
      </>
    );
  }
  const initials = viewer.username.slice(0, 2).toUpperCase();
  return (
    <div className="flex items-center gap-2">
      <ButtonLink href="/trips" variant={overPhoto ? "ghost-inverse" : "ghost"} size="sm">
        Trips
      </ButtonLink>
      <span
        className={cn(
          "flex items-center gap-2 rounded-full py-1 ps-1 pe-3 text-sm font-semibold",
          overPhoto ? "bg-white/15" : "border border-line",
        )}
      >
        <span
          aria-hidden
          className="grid size-7 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-800"
        >
          {initials}
        </span>
        {viewer.username}
      </span>
      <SignOutButton overPhoto={overPhoto} />
    </div>
  );
}

function SignOutButton({ overPhoto }: { overPhoto: boolean }) {
  return (
    <form action="/api/auth/signout" method="post">
      <button
        type="submit"
        className={buttonClasses({ variant: overPhoto ? "ghost-inverse" : "ghost", size: "sm" })}
      >
        Sign out
      </button>
    </form>
  );
}
