import "server-only";

/**
 * The Stripe publishable key, read at runtime (so one image serves any
 * setup), or null when card payment is off. Only a test-mode key is used:
 * BookingService refuses live keys too, and this is a demo.
 */
export function stripePublishableKey(): string | null {
  const key = process.env.STRIPE_PUBLISHABLE_KEY?.trim();
  return key && key.startsWith("pk_test_") ? key : null;
}
