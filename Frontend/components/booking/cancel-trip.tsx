"use client";

import { usePathname, useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { isApiError } from "@/lib/api/errors";
import { postJson } from "@/lib/client-api";

// Cancel a booking, asking once before it happens.
export function CancelTrip({
  bookingId,
  pending,
  refund = null,
}: {
  bookingId: number;
  pending: boolean;
  /** The amount paid by card, refunded on cancelling */
  refund?: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const questionId = useId();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const action = pending ? "Release rooms" : "Cancel booking";

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await postJson(`/api/bookings/${bookingId}/cancel`, {});
      setAsking(false);
      router.refresh();
    } catch (err) {
      if (isApiError(err) && err.code === "UNAUTHORIZED") {
        // The session ended while the page was open: a retry can't succeed
        router.push(`/signin?next=${encodeURIComponent(pathname)}`);
        return;
      }
      setError(
        isApiError(err) && (err.code === "CONFLICT" || err.code === "NOT_FOUND")
          ? err.message
          : "We couldn't cancel it right now. Try again in a moment.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (!asking) {
    return (
      <Button variant="secondary" onClick={() => setAsking(true)}>
        {action}
      </Button>
    );
  }
  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className="grid gap-3 rounded-lg border border-line p-4"
    >
      <p id={questionId} className="font-semibold">
        {pending
          ? "Release these rooms? You can reserve again if they're still free."
          : refund
            ? `Cancel this booking? It's free: ${refund} goes back to your card.`
            : "Cancel this booking? It's free, and the rooms go back on sale."}
      </p>
      {error ? (
        <Alert tone="danger" role="alert" title="Not cancelled">
          {error}
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" onClick={cancel} loading={busy}>
          {action}
        </Button>
        <Button variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
