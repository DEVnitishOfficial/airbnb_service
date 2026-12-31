import express from "express";
import { serverConfig } from "./config";
import v1Router from "./routers/v1/index.router";
import v2Router from "./routers/v2/index.router";
import { genericErrorHandler } from "./middlewares/error.middleware";
import logger from "./config/logger.config";
import { attachCorrelationIdMiddleware } from "./middlewares/correlation.middleware";
import { assertInternalToken, requireInternalToken } from "./middlewares/internalToken.middleware";
import sequelize from "./db/models/sequelize";
import { setupRoomGenerationWorker } from "./processors/roomGeneration.processors";
import { startRoomSchedulerCronJob, stopRoomSchedulerCronJob } from "./scheduler/roomScheduler";
// Loading this module starts the ES indexing worker
import hotelIndexingWorker from "./processors/hotelIndex.processor";
import { roomGenerationQueue } from "./queues/roomGeneration.queue";
import { HotelIndexQueue } from "./queues/hotelIndex.queue";
import { getRedisConnObject } from "./config/redis.config";
import { esClient } from "./lib/elasticsearch.client";
import { describeError, onStopSignal, shutdown } from "./utils/shutdown";

// Refuse to start without the internal token rather than run unprotected
const internalToken = assertInternalToken(serverConfig.INTERNAL_SERVICE_TOKEN);

const app = express();

// Before anything else: a request that did not come through the gateway (or
// from another service) is rejected without being parsed or routed.
app.use(requireInternalToken(internalToken));
app.use(express.json());

app.use(attachCorrelationIdMiddleware);

app.use("/api/v1", v1Router);
app.use("/api/v2", v2Router);

app.use(genericErrorHandler);

async function main() {
  await sequelize.authenticate(); // fails fast if the database is unreachable
  logger.info("Database connected successfully");

  const server = app.listen(serverConfig.PORT, () => {
    console.log(`server is listening at  http://localhost:${serverConfig.PORT}`);
    logger.info("press Ctrl + C to stop the server", { name: "dev-server" });
  });
  const roomGenerationWorker = setupRoomGenerationWorker();
  await startRoomSchedulerCronJob();
  logger.info("Room availability extension scheduler initialized");

  // Order: stop taking work, finish the work in progress, then close what it uses
  onStopSignal(
    () =>
      shutdown(server, [
        { name: "room scheduler", run: stopRoomSchedulerCronJob },
        // close() waits for the job each worker is running
        { name: "room generation worker", run: () => roomGenerationWorker.close() },
        { name: "hotel indexing worker", run: () => hotelIndexingWorker.close() },
        { name: "room generation queue", run: () => roomGenerationQueue.close() },
        { name: "hotel indexing queue", run: () => HotelIndexQueue.close() },
        { name: "redis", run: () => getRedisConnObject().quit() },
        { name: "elasticsearch", run: () => esClient.close() },
        { name: "database", run: () => sequelize.close() },
      ]),
    { log: { info: (m) => logger.info(m), error: (m) => logger.error(m) } },
  );
}

main().catch((error: unknown) => {
  logger.error(`Failed to start: ${describeError(error)}`);
  process.exit(1);
});
