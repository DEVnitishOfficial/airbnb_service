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
import { startRoomSchedulerCronJob } from "./scheduler/roomScheduler";
// Side-effect import: loading this module starts the ES indexing worker
import "./processors/hotelIndex.processor";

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

app.listen(serverConfig.PORT, async () => {
  console.log(`server is listening at  http://localhost:${serverConfig.PORT}`);
  logger.info("press Ctrl + C to stop the server", { name: "dev-server" });
  await sequelize.authenticate(); // this will check the connection to the database and if the connection is successful then it will return a promise otherwise it will throw an error.
  logger.info("Database connected successfully");
  setupRoomGenerationWorker();
  startRoomSchedulerCronJob();
  logger.info("Room availability extension scheduler initialized");
});
