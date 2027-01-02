import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import http from "http";
import type { AddressInfo } from "net";
import Stripe from "stripe";

const stripeClient = vi.hoisted(() => ({ paymentsEnabled: vi.fn(() => true), stripe: vi.fn() }));
const payments = vi.hoisted(() => ({ applySucceededIntent: vi.fn() }));
vi.mock("../payments/stripe.client", () => stripeClient);
vi.mock("../services/payment.service", () => payments);
vi.mock("../config", () => ({ serverConfig: { STRIPE_WEBHOOK_SECRET: "whsec_test_secret" } }));
vi.mock("../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { stripeWebhookHandler } from "./stripeWebhook.controller";

// A real Stripe client for its signature helpers; it makes no network calls here
const realStripe = new Stripe("sk_test_for_signatures");
const secret = "whsec_test_secret";

async function post(body: string, headers: Record<string, string>) {
  const app = express();
  app.post("/hook", express.raw({ type: "application/json" }), stripeWebhookHandler);
  const server = http.createServer(app).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/hook`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    });
    return res.status;
  } finally {
    server.close();
  }
}

const event = (type: string) =>
  JSON.stringify({ id: "evt_1", object: "event", type, data: { object: { id: "pi_11" } } });
const sign = (payload: string) => realStripe.webhooks.generateTestHeaderString({ payload, secret });

beforeEach(() => {
  vi.clearAllMocks();
  stripeClient.paymentsEnabled.mockReturnValue(true);
  stripeClient.stripe.mockReturnValue(realStripe);
});

describe("stripeWebhookHandler", () => {
  it("applies a signed payment_intent.succeeded event", async () => {
    const payload = event("payment_intent.succeeded");
    expect(await post(payload, { "stripe-signature": sign(payload) })).toBe(200);
    expect(payments.applySucceededIntent).toHaveBeenCalledWith({ id: "pi_11" });
  });

  it("refuses an event without a valid signature (the route is public)", async () => {
    const payload = event("payment_intent.succeeded");
    expect(await post(payload, {})).toBe(400);
    expect(await post(payload, { "stripe-signature": sign(event("charge.refunded")) })).toBe(400);
    expect(payments.applySucceededIntent).not.toHaveBeenCalled();
  });

  it("acknowledges other events without acting on them", async () => {
    const payload = event("charge.refunded");
    expect(await post(payload, { "stripe-signature": sign(payload) })).toBe(200);
    expect(payments.applySucceededIntent).not.toHaveBeenCalled();
  });

  it("answers 500 when applying fails, so Stripe sends it again", async () => {
    payments.applySucceededIntent.mockRejectedValue(new Error("db down"));
    const payload = event("payment_intent.succeeded");
    expect(await post(payload, { "stripe-signature": sign(payload) })).toBe(500);
  });

  it("answers 404 when card payment isn't set up", async () => {
    stripeClient.paymentsEnabled.mockReturnValue(false);
    expect(await post(event("payment_intent.succeeded"), {})).toBe(404);
  });
});
