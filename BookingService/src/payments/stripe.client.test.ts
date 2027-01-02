import { describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({ serverConfig: {} }));

import { assertStripeConfig } from "./stripe.client";

describe("assertStripeConfig", () => {
  it("accepts no Stripe at all (guests pay at the property)", () => {
    expect(() => assertStripeConfig("", "", "gbp")).not.toThrow();
  });

  it("accepts test-mode keys", () => {
    expect(() => assertStripeConfig("sk_test_123", "whsec_123", "gbp")).not.toThrow();
    expect(() => assertStripeConfig("rk_test_123", "whsec_123", "eur")).not.toThrow();
  });

  it.each([
    ["only the secret key", "sk_test_123", "", "gbp", /both/],
    ["only the webhook secret", "", "whsec_123", "gbp", /both/],
    [
      "a live key: a demo must never take real money",
      "sk_live_123",
      "whsec_123",
      "gbp",
      /test-mode/,
    ],
    ["a publishable key in place of the secret", "pk_test_123", "whsec_123", "gbp", /test-mode/],
    ["a webhook secret of the wrong kind", "sk_test_123", "sk_test_456", "gbp", /whsec_/],
    ["a malformed currency", "sk_test_123", "whsec_123", "pound", /currency/],
  ])("refuses %s", (_, key, secret, currency, message) => {
    expect(() => assertStripeConfig(key, secret, currency)).toThrow(message);
  });
});
