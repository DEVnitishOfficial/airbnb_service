import { Compass } from "lucide-react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main
        id="main"
        className="mx-auto grid max-w-[36rem] flex-1 place-items-center px-5 py-24 text-center"
      >
        <div className="grid justify-items-center gap-4">
          <span className="grid size-14 place-items-center rounded-full bg-brand-50 text-brand-700">
            <Compass aria-hidden className="size-7" />
          </span>
          <p className="t-overline text-fg-muted">Error 404</p>
          <h1 className="t-h2">We can&apos;t find that page</h1>
          <p className="text-fg-secondary">
            The link may be old, or the stay may no longer be listed.
          </p>
          <div className="mt-2 flex gap-3">
            <ButtonLink href="/">Go home</ButtonLink>
            <ButtonLink href="/search" variant="secondary">
              Browse stays
            </ButtonLink>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
