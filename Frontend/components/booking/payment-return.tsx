"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/misc";
import type { Trip } from "@/lib/api/schemas";
import { postJson } from "@/lib/client-api";

// After paying, while the booking still shows as a hold: checks the payment
// with Stripe (through BookingService) a few times, since the bank or the
// webhook can take a moment, then shows the confirmed booking.

export const PAYMENT_CHECKS = 6;
export const PAYMENT_CHECK_MS = 2000;

export function PaymentReturn({ bookingId }: { bookingId: number }) {
  const router = useRouter();
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function check(attempt: number) {
      const trip = await postJson<Trip>(`/api/bookings/${bookingId}/payment/sync`, {}).catch(
        () => null,
      );
      if (cancelled) return;
      if (trip?.status === "CONFIRMED") {
        router.replace(`/trips/${bookingId}?confirmed=1`);
        return;
      }
      if (trip && trip.status !== "PENDING") {
        router.replace(`/trips/${bookingId}`); // expired or cancelled: the page says so
        return;
      }
      if (attempt + 1 >= PAYMENT_CHECKS) {
        setGaveUp(true);
        return;
      }
      timer = setTimeout(() => check(attempt + 1), PAYMENT_CHECK_MS);
    }
    check(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bookingId, router]);

  return gaveUp ? (
    <Alert tone="info" role="status" title="Your payment is still being confirmed">
      Your bank hasn&apos;t answered yet. We&apos;ll confirm the booking as soon as it does, and
      email you. If the payment doesn&apos;t go through, you won&apos;t be charged.
    </Alert>
  ) : (
    <Alert tone="info" role="status" title="Confirming your payment…">
      This takes a few seconds.
    </Alert>
  );
}
