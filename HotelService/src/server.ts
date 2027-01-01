import express from "express";
import type { Server } from "http";
import type { Worker } from "bullmq";
import { serverConfig } from "./config";
import v1Router from "./routers/v1/index.router";
import v2Router from "./routers/v2/index.router";
import { genericErrorHandler, notFoundHandler } from "./middlewares/error.middleware";
import logger from "./config/logger.config";
import { attachCorrelationIdMiddleware } from "./middlewares/correlation.middleware";
import { assertInternalToken, requireInternalToken } from "./middlewares/internalToken.middleware";
import sequelize from "./db/models/sequelize";
import { setupRoomGenerationWorker } from "./processors/roomGeneration.processors";
import { startRoomSchedulerCronJob, stopRoomSchedulerCronJob } from "./scheduler/roomScheduler";
import { setupHotelIndexingWorker } from "./processors/hotelIndex.processor";
import { roomGenerationQueue } from "./queues/roomGeneration.queue";
import { HotelIndexQueue } from "./queues/hotelIndex.queue";
import { getRedisConnObject } from "./config/redis.config";
import { esClient } from "./lib/elasticsearch.client";
import { describeError, onStopSignal, shutdown } from "./utils/shutdown";
import { healthRouter } from "./utils/health";
import { rebuildHotelIndexFromMySQL } from "./search/rebuildFromMySQL";

// Refuse to start without the internal token rather than run unprotected
const internalToken = assertInternalToken(serverConfig.INTERNAL_SERVICE_TOKEN);

const useElasticsearch = serverConfig.SEARCH_ENGINE === "elasticsearch";

const app = express();

// Liveness and readiness probes for Docker and load balancers; they carry no token
app.use(
  healthRouter([
    { name: "database", run: () => sequelize.authenticate() },
    { name: "redis", run: () => getRedisConnObject().ping() },
    // Elasticsearch only matters when it serves search
    ...(useElasticsearch ? [{ name: "elasticsearch", run: () => esClient.ping() }] : []),
  ]),
);

// Before anything else: a request that did not come through the gateway (or
// from another service) is rejected without being parsed or routed.
app.use(requireInternalToken(internalToken));
app.use(express.json());

app.use(attachCorrelationIdMiddleware);

app.use("/api/v1", v1Router);
app.use("/api/v2", v2Router);

app.use(notFoundHandler);
app.use(genericErrorHandler);

async function main() {
  // Set when a stop signal arrives. Startup checks it after each wait, so a stop
  // during startup does not open the server or start workers.
  let stopping = false;
  // What startup has created so far; the stop closes only these
  const started: { server?: Server; roomGenerationWorker?: Worker; hotelIndexingWorker?: Worker } =
    {};

  // Registered before the first await: Node ignores SIGTERM without a handler,
  // and a stop during startup must still close what startup opened.
  // Order: stop taking work, finish the work in progress, then close what it uses.
  // Each step closes only what startup has created so far.
  onStopSignal(
    () => {
      stopping = true;
      return shutdown(started.server, [
        { name: "room scheduler", run: stopRoomSchedulerCronJob },
        // close() waits for the job each worker is running
        { name: "room generation worker", run: () => started.roomGenerationWorker?.close() },
        { name: "hotel indexing worker", run: () => started.hotelIndexingWorker?.close() },
        { name: "room generation queue", run: () => roomGenerationQueue.close() },
        { name: "hotel indexing queue", run: () => HotelIndexQueue.close() },
        { name: "redis", run: () => getRedisConnObject().quit() },
        { name: "elasticsearch", run: () => esClient.close() },
        { name: "database", run: () => sequelize.close() },
      ]);
    },
    { log: { info: (m) => logger.info(m), error: (m) => logger.error(m) } },
  );

  try {
    await sequelize.authenticate(); // fails fast if the database is unreachable
  } catch (error) {
    if (stopping) {
      return; // the stop closed the database; the stop handler exits
    }
    throw error;
  }
  if (stopping) {
    return;
  }
  logger.info("Database connected successfully");

  started.server = app.listen(serverConfig.PORT, () => {
    console.log(`server is listening at  http://localhost:${serverConfig.PORT}`);
    logger.info("press Ctrl + C to stop the server", { name: "dev-server" });
  });
  started.roomGenerationWorker = setupRoomGenerationWorker();
  if (useElasticsearch) {
    // Rebuild the index from MySQL before applying queued changes. Nothing was
    // indexed while SEARCH_ENGINE=mysql, and a mapping change needs a new index,
    // so the index is never trusted across a restart. Searches keep using the
    // old index until the alias swaps. Queued jobs re-read MySQL, so replaying
    // them afterwards is safe.
    const { index, indexed } = await rebuildHotelIndexFromMySQL();
    logger.info(`Search index rebuilt: ${indexed} hotels in ${index}`);
    if (stopping) {
      return;
    }
    started.hotelIndexingWorker = setupHotelIndexingWorker();
  }
  await startRoomSchedulerCronJob();
  logger.info("Room availability extension scheduler initialized");
}

main().catch((error: unknown) => {
  logger.error(`Failed to start: ${describeError(error)}`);
  process.exit(1);
});
