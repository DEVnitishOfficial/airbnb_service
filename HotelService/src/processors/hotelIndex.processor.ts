import { Job, Worker } from "bullmq";
import { HOTEL_INDEXING_QUEUE } from "../queues/hotelIndex.queue";
import { getRedisConnObject } from "../config/redis.config";
import {
  HOTEL_DELETION_PAYLOAD,
  HOTEL_INDEXING_PAYLOAD,
  HOTEL_UPDATE_PAYLOAD,
} from "../producers/hotelIndex.producer";
import { hotelIndexingHandlers } from "../utils/helpers/hotelIndexingHandlers";
import { logFailedJob } from "../queues/jobOptions";
import logger from "../config/logger.config";

const JOB_HANDLERS: Record<string, (data: any) => Promise<void>> = {
  // matching job names to their respective handler functions like
  // [JOB_NAME]           :           handlerFunction
  [HOTEL_INDEXING_PAYLOAD]: hotelIndexingHandlers.HOTEL_INDEXING_PAYLOAD,
  [HOTEL_UPDATE_PAYLOAD]: hotelIndexingHandlers.HOTEL_UPDATE_PAYLOAD,
  [HOTEL_DELETION_PAYLOAD]: hotelIndexingHandlers.HOTEL_DELETION_PAYLOAD,
};

/** Starts the worker that keeps the Elasticsearch index in step with MySQL. */
export function setupHotelIndexingWorker(): Worker {
  const hotelIndexingProcessor = new Worker(
    HOTEL_INDEXING_QUEUE,
    async (job: Job) => {
      logger.debug(`Hotel indexing job received: ${job.name}`, { data: job.data });

      const jobHandlerFn = JOB_HANDLERS[job.name];
      if (!jobHandlerFn) {
        logger.warn(`No handler found for job: ${job.name}`);
        return;
      }

      await jobHandlerFn(job.data);
    },
    {
      connection: getRedisConnObject(),
    },
  );

  hotelIndexingProcessor.on("completed", (job) => {
    logger.debug(`Job completed successfully: ${job.name}`);
  });

  hotelIndexingProcessor.on("failed", logFailedJob("hotel indexing"));

  return hotelIndexingProcessor;
}
