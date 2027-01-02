"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { loadStripe, type Appearance, type Stripe } from "@stripe/stripe-js";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Skeleton } from "@/components/ui/misc";
import { isApiError } from "@/lib/api/errors";
import type { PaymentStart, Trip } from "@/lib/api/schemas";
import { postJson } from "@/lib/client-api";
import { formatMoney } from "@/lib/format";

// Pay for the hold by card with Stripe's Payment Element. The card details go
// from the browser straight to Stripe in its iframe; this app never sees them.
// The booking is confirmed by BookingService once Stripe reports the payment
// succeeded, so paying twice, or closing the tab mid-payment, is safe.

// One Stripe.js per key for the whole app, loaded on first use
const stripes = new Map<string, Promise<Stripe | null>>();
function stripeFor(key: string) {
  let stripe = stripes.get(key);
  if (!stripe) {
    stripe = loadStripe(key);
    stripes.set(key, stripe);
  }
  return stripe;
}

// The Payment Element in the design tokens' colours and shapes. Stripe draws it
// in an iframe, so CSS variables don't reach it: these are the tokens' values.
const appearance: Appearance = {
  theme: "stripe",
  variables: {
    colorPrimary: "#156a64", // --brand-600
    colorText: "#1c1c19", // --text-primary
    colorTextSecondary: "#5c5c56", // --text-secondary
    colorDanger: "#b42318", // --danger-600
    colorBackground: "#ffffff", // --bg-surface
    borderRadius: "10px", // --radius-md
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  rules: { ".Input": { borderColor: "#cbcbc5" } }, // --border-default
};

type Props = { bookingId: number; publishableKey: string };

export function PayWithCard({ bookingId, publishableKey }: Props) {
  const router = useRouter();
  const [payment, setPayment] = useState<Extract<PaymentStart, { status: "open" }> | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Start, or resume, this hold's one payment
  useEffect(() => {
    const controller = new AbortController();
    postJson<PaymentStart>(`/api/bookings/${bookingId}/payment`, {}, controller.signal)
      .then((started) => {
        if (started.status === "paid") {
          router.replace(`/trips/${bookingId}?confirmed=1`);
          return;
        }
        setPayment(started);
      })
      .catch((error: unknown) => {
        if ((error as Error)?.name === "AbortError") return;
        if (isApiError(error) && error.code === "UNAUTHORIZED") {
          router.push(`/signin?next=${encodeURIComponent(`/book/${bookingId}`)}`);
        } else if (isApiError(error) && error.code === "CONFLICT") {
          router.refresh(); // the hold ended or changed: the page shows what happened
        } else {
          setFailed(true);
        }
      });
    return () => controller.abort();
  }, [bookingId, router, attempt]);

  if (failed) {
    return (
      <Alert tone="danger" role="alert" title="We couldn't start the payment">
        <p>You haven&apos;t been charged.</p>
        <Button
          variant="secondary"
          size="sm"
          className="mt-2"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </Alert>
    );
  }
  if (!payment) {
    return (
      <div className="grid gap-3" aria-busy="true" aria-label="Loading the payment form">
        <Skeleton className="h-12 rounded-md" />
        <Skeleton className="h-12 rounded-md" />
        <Skeleton className="h-12 w-64 rounded-md" />
      </div>
    );
  }
  return (
    <Elements
      stripe={stripeFor(publishableKey)}
      options={{ clientSecret: payment.clientSecret, appearance }}
    >
      <CardForm
        bookingId={bookingId}
        amount={formatMoney(payment.amount, { currency: payment.currency.toUpperCase() })}
      />
    </Elements>
  );
}

function CardForm({ bookingId, amount }: { bookingId: number; amount: string }) {
  const router = useRouter();
  const stripe = useStripe();
  const elements = useElements();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay(event: FormEvent) {
    event.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    const { error: failure, paymentIntent } = await stripe.confirmPayment({
      elements,
      // Only for methods that leave the page (some banks' checks): they come back here
      confirmParams: { return_url: `${window.location.origin}/trips/${bookingId}?payment=return` },
      redirect: "if_required",
    });
    if (failure) {
      setBusy(false);
      // Card and form errors are written for the guest; anything else isn't
      setError(
        failure.type === "card_error" || failure.type === "validation_error"
          ? (failure.message ?? "Your card was declined.")
          : "The payment didn't go through. You haven't been charged; try again.",
      );
      return;
    }
    if (paymentIntent?.status === "succeeded" || paymentIntent?.status === "processing") {
      // Confirm now rather than wait for Stripe's webhook; it's safe if both do
      const trip = await postJson<Trip>(`/api/bookings/${bookingId}/payment/sync`, {}).catch(
        () => null,
      );
      router.replace(
        trip?.status === "CONFIRMED"
          ? `/trips/${bookingId}?confirmed=1`
          : `/trips/${bookingId}?payment=return`,
      );
      return;
    }
    setBusy(false);
    setError("The payment didn't go through. You haven't been charged; try again.");
  }

  return (
    <form onSubmit={pay} className="grid gap-4">
      <PaymentElement
        onReady={() => setReady(true)}
        options={{ layout: "tabs", wallets: { applePay: "never", googlePay: "never" } }}
      />
      {error ? (
        <Alert tone="danger" role="alert" title="Payment not taken">
          {error}
        </Alert>
      ) : null}
      <div className="grid gap-2 sm:justify-items-start">
        <Button
          type="submit"
          size="lg"
          loading={busy}
          disabled={!stripe || !ready}
          className="w-full sm:w-auto sm:min-w-[16rem]"
        >
          {busy ? "Paying…" : `Pay ${amount} and book`}
        </Button>
        <p className="flex items-center gap-1.5 text-xs text-fg-secondary">
          <Lock aria-hidden className="size-3.5" />
          Card details go straight to Stripe. This is test mode: use card 4242 4242 4242 4242.
        </p>
      </div>
    </form>
  );
}
