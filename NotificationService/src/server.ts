import express from "express";
import { serverConfig } from "./config";
import v1Router from "./routers/v1/index.router";
import v2Router from "./routers/v2/index.router";
import { genericErrorHandler, notFoundHandler } from "./middlewares/error.middleware";
import logger from "./config/logger.config";
import { attachCorrelationIdMiddleware } from "./middlewares/correlation.middleware";
import { setupEmailWorker } from "./processors/email.processor";
import { mailerQueue } from "./queues/mailer.queue";
import { getRedisConnObject } from "./config/redis.config";
import { onStopSignal, shutdown } from "./utils/shutdown";
import { healthRouter } from "./utils/health";
import { assertInternalToken, requireInternalToken } from "./middlewares/internalToken.middleware";

// Refuse to start without the internal token rather than take mail from anyone
const internalToken = assertInternalToken(serverConfig.INTERNAL_SERVICE_TOKEN);

const app = express();
// Liveness and readiness probes for Docker and load balancers
app.use(healthRouter([{ name: "redis", run: () => getRedisConnObject().ping() }]));
// Only other services may queue mail: anything without the token is refused unread
app.use(requireInternalToken(internalToken));
app.use(express.json());

app.use(attachCorrelationIdMiddleware);

app.use("/api/v1", v1Router);
app.use("/api/v2", v2Router);

app.use(notFoundHandler);
app.use(genericErrorHandler);

const server = app.listen(serverConfig.PORT, () => {
  logger.info(`server is listening at  http://localhost:${serverConfig.PORT}`);
  logger.info(`press Ctrl + C to stop the server; mail provider: ${serverConfig.MAIL.provider}`, {
    name: "dev-server",
  });
});
const emailWorker = setupEmailWorker();
logger.info("Email worker setup completed");

// Order: stop taking work, finish the email being sent, then close Redis
onStopSignal(
  () =>
    shutdown(server, [
      // close() waits for the job the worker is running
      { name: "email worker", run: () => emailWorker.close() },
      { name: "mailer queue", run: () => mailerQueue.close() },
      { name: "redis", run: () => getRedisConnObject().quit() },
    ]),
  { log: { info: (m) => logger.info(m), error: (m) => logger.error(m) } },
);
