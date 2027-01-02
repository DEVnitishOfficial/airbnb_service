import express from "express";
import { serverConfig } from "./config";
import v1Router from "./routers/v1/index.router";
import v2Router from "./routers/v2/index.router";
import { genericErrorHandler, notFoundHandler } from "./middlewares/error.middleware";
import logger from "./config/logger.config";
import { attachCorrelationIdMiddleware } from "./middlewares/correlation.middleware";
import { assertInternalToken, requireInternalToken } from "./middlewares/internalToken.middleware";
import { startBookingCleanupCronJob, stopBookingCleanupCronJob } from "./cron/bookingCleanup.cron";
import { assertServiceBaseUrl } from "./api/hotelUrl";
import { mailerQueue } from "./queues/email.queue";
import { getRedisConnObject } from "./config/redis.config";
import prisma from "./prisma/client";
import { onStopSignal, shutdown } from "./utils/shutdown";
import { healthRouter } from "./utils/health";
import { assertStripeConfig } from "./payments/stripe.client";
import { stripeWebhookHandler } from "./controller/stripeWebhook.controller";

// Refuse to start without the internal token rather than run unprotected
const internalToken = assertInternalToken(serverConfig.INTERNAL_SERVICE_TOKEN);
// ...and with a malformed HotelService address, which would fail every booking
assertServiceBaseUrl("HOTEL_SERVICE_URL", serverConfig.HOTEL_SERVICE_URL);
// ...and with half a Stripe setup, or live keys
assertStripeConfig(
  serverConfig.STRIPE_SECRET_KEY,
  serverConfig.STRIPE_WEBHOOK_SECRET,
  serverConfig.PAYMENT_CURRENCY,
);

const app = express();

// Liveness and readiness probes for Docker and load balancers; they carry no token
app.use(
  healthRouter([
    { name: "database", run: () => prisma.$queryRaw`SELECT 1` },
    { name: "redis", run: () => getRedisConnObject().ping() },
  ]),
);

// Before anything else: a request that did not come through the gateway (or
// from another service) is rejected without being parsed or routed.
app.use(requireInternalToken(internalToken));
app.use(attachCorrelationIdMiddleware);

// Stripe signs the exact bytes it sent, so this route reads the raw body and
// is registered before the JSON parser
app.post(
  "/api/v1/payments/stripe/webhook",
  express.raw({ type: "application/json", limit: "256kb" }),
  stripeWebhookHandler,
);

app.use(express.json());

app.use("/api/v1", v1Router);
app.use("/api/v2", v2Router);

app.use(notFoundHandler);
app.use(genericErrorHandler);

const server = app.listen(serverConfig.PORT, () => {
  logger.info(`server is listening at  http://localhost:${serverConfig.PORT}`);
  logger.info("press Ctrl + C to stop the server", { name: "dev-server" });
});
startBookingCleanupCronJob();

// Order: stop taking work, finish the work in progress, then close what it uses
onStopSignal(
  () =>
    shutdown(server, [
      { name: "booking cleanup cron", run: stopBookingCleanupCronJob },
      { name: "mailer queue", run: () => mailerQueue.close() },
      { name: "redis", run: () => getRedisConnObject().quit() },
      { name: "database", run: () => prisma.$disconnect() },
    ]),
  { log: { info: (m) => logger.info(m), error: (m) => logger.error(m) } },
);
