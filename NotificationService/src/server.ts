import express from "express";
import { serverConfig } from "./config";
import v1Router from "./routers/v1/index.router";
import v2Router from "./routers/v2/index.router";
import { genericErrorHandler } from "./middlewares/error.middleware";
import logger from "./config/logger.config";
import { attachCorrelationIdMiddleware } from "./middlewares/correlation.middleware";
import { setupEmailWorker } from "./processors/email.processor";
import { addEmailToQueue } from "./producers/email.producer";
import { mailerQueue } from "./queues/mailer.queue";
import { getRedisConnObject } from "./config/redis.config";
import { onStopSignal, shutdown } from "./utils/shutdown";

const app = express();
app.use(express.json());

app.use(attachCorrelationIdMiddleware);

app.use("/api/v1", v1Router);
app.use("/api/v2", v2Router);

app.use(genericErrorHandler);

const server = app.listen(serverConfig.PORT, async () => {
  console.log(`server is listening at  http://localhost:${serverConfig.PORT}`);
  logger.info("press Ctrl + C to stop the server", { name: "dev-server" });

  addEmailToQueue({
    to: "", // nitish.naroun123@gmail.com
    subject: "Email testing from NotificationService",
    templateId: "welcome",
    params: {
      name: "Nitish official",
      appName: "cultfit-app",
      supportEmail: "support.cult-fit@gmail.com",
    },
  });
  logger.info("Sample email added to queue");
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
