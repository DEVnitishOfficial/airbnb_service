import express from "express";
import { serverConfig } from "./config";
import v1Router from "./routers/v1/index.router";
import v2Router from "./routers/v2/index.router";
import { genericErrorHandler } from "./middlewares/error.middleware";
import logger from "./config/logger.config";
import { attachCorrelationIdMiddleware } from "./middlewares/correlation.middleware";
import { assertInternalToken, requireInternalToken } from "./middlewares/internalToken.middleware";
import { addEmailToQueue } from "./producer/email.producer";
import { start } from "repl";
import { startBookingCleanupCronJob } from "./cron/bookingCleanup.cron";
import { assertServiceBaseUrl } from "./api/hotelUrl";

// Refuse to start without the internal token rather than run unprotected
const internalToken = assertInternalToken(serverConfig.INTERNAL_SERVICE_TOKEN);
// ...and with a malformed HotelService address, which would fail every booking
assertServiceBaseUrl("HOTEL_SERVICE_URL", serverConfig.HOTEL_SERVICE_URL);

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

  // for(let i=0; i<10; i++){
  //     const sampleNotification = {
  //         to: `sample${i} from bookingservice`,
  //         subject: `Sample Subject ${i} bookin service`,
  //         templateId: `sample-template ${i} booking service`,
  //         params: {
  //             name: `Nitish official ${i}`,
  //             orderId: `${12345 + i}`,
  //             message: `This is a sample notification message from booking service. ${i}`
  //         }
  //     };
  //     addEmailToQueue(sampleNotification);
  // }

  await startBookingCleanupCronJob();
});
