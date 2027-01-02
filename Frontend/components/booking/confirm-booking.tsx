"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { isApiError } from "@/lib/api/errors";
import { postJson } from "@/lib/client-api";

// "Confirm booking". Confirming is safe to repeat, so after a timeout or a
// dropped connection the guest can simply press it again.
export function ConfirmBooking({ bookingId }: { bookingId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; body: string } | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await postJson(`/api/bookings/${bookingId}/confirm`, {});
      router.replace(`/trips/${bookingId}?confirmed=1`);
      router.refresh();
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.code === "CONFLICT") {
        // Expired or cancelled meanwhile: the page shows what happened
        router.refresh();
        return;
      }
      if (isApiError(err) && err.code === "UNAUTHORIZED") {
        router.push(`/signin?next=${encodeURIComponent(`/book/${bookingId}`)}`);
        return;
      }
      setError({
        title: "We couldn't confirm your booking",
        body: "Nothing was booked twice. Check your connection and press Confirm again.",
      });
    }
  }

  return (
    <div className="grid gap-3 sm:justify-items-start">
      {error ? (
        <Alert tone="danger" role="alert" title={error.title}>
          {error.body}
        </Alert>
      ) : null}
      <Button
        size="lg"
        onClick={confirm}
        loading={busy}
        className="w-full sm:w-auto sm:min-w-[16rem]"
      >
        {busy ? "Confirming your booking…" : "Confirm booking"}
      </Button>
    </div>
  );
}
