import Stripe from "stripe";
import { serverConfig } from "../config";

// The Stripe client, made on first use. Card payments are on only when both
// the secret key and the webhook secret are set; otherwise guests pay at the
// property and every payment endpoint answers 404.

/** Throws on a half-done or unsafe Stripe setup, so the service refuses to start. */
export function assertStripeConfig(secretKey: string, webhookSecret: string, currency: string) {
  if (!secretKey && !webhookSecret) return;
  if (!secretKey || !webhookSecret) {
    throw new Error("Set both STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET, or neither");
  }
  // This is a demo: it must never take real money
  if (!/^(sk|rk)_test_/.test(secretKey)) {
    throw new Error("STRIPE_SECRET_KEY must be a test-mode key (sk_test_ or rk_test_)");
  }
  if (!webhookSecret.startsWith("whsec_")) {
    throw new Error("STRIPE_WEBHOOK_SECRET must be a webhook signing secret (whsec_)");
  }
  if (!/^[a-z]{3}$/.test(currency)) {
    throw new Error(`PAYMENT_CURRENCY must be a three-letter currency code: "${currency}"`);
  }
}

export function paymentsEnabled(): boolean {
  return Boolean(serverConfig.STRIPE_SECRET_KEY && serverConfig.STRIPE_WEBHOOK_SECRET);
}

let client: Stripe | null = null;

export function stripe(): Stripe {
  if (!paymentsEnabled()) {
    throw new Error("Stripe is not configured");
  }
  client ??= new Stripe(serverConfig.STRIPE_SECRET_KEY, {
    // Bounded, like every call to another service; the SDK retries safe
    // failures itself, with the idempotency keys we pass
    timeout: 10_000,
    maxNetworkRetries: 2,
    appInfo: { name: "airbnb-booking-service" },
  });
  return client;
}
