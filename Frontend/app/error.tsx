"use client";

import { RefreshCw, ServerCrash } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";

// A failure while rendering a page. In production Next.js hides the error's
// message; the digest is the reference support can find in the server logs.
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main
      id="main"
      className="mx-auto grid max-w-[36rem] flex-1 place-items-center px-5 py-24 text-center"
    >
      <div className="grid justify-items-center gap-4">
        <span className="grid size-14 place-items-center rounded-full bg-danger-50 text-danger-600">
          <ServerCrash aria-hidden className="size-7" />
        </span>
        <h1 className="t-h2">Something went wrong on our side</h1>
        <p className="text-fg-secondary">
          It&apos;s not you. Try again in a moment; if it keeps happening, quote the reference
          below.
        </p>
        {error.digest ? (
          <p className="text-sm text-fg-secondary">
            Reference{" "}
            <span className="rounded-sm bg-muted px-2 py-0.5 font-mono">{error.digest}</span>
          </p>
        ) : null}
        <div className="mt-2 flex gap-3">
          <Button onClick={reset} icon={<RefreshCw aria-hidden className="size-4" />}>
            Try again
          </Button>
          <ButtonLink href="/" variant="secondary">
            Go home
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}
