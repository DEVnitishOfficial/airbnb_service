import { Job, UnrecoverableError, Worker } from "bullmq";
import { RoomGenerationJob } from "../dto/roomGeneration.dto";
import { ROOM_GENERATION_QUEUE } from "../queues/roomGeneration.queue";
import { getRedisConnObject } from "../config/redis.config";
import { ROOM_GENERATION_PAYLOAD } from "../producers/roomGeneration.producer";
import { generateRoomsService } from "../services/roomGeneration.service";
import logger from "../config/logger.config";
import { asyncLocalStorage } from "../utils/helpers/request.helpers";
import { logFailedJob } from "../queues/jobOptions";

/** True for errors retrying cannot fix: a missing category, bad dates (4xx). */
function isPermanent(error: unknown): boolean {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" && status >= 400 && status < 500;
}

export const setupRoomGenerationWorker = (): Worker => {
  // The producer queues { payload, correlationId }
  const roomGenerationProcessor = new Worker<{
    payload: RoomGenerationJob;
    correlationId?: string;
  }>(
    ROOM_GENERATION_QUEUE, // Name of the queue
    async (job: Job) => {
      if (job.name !== ROOM_GENERATION_PAYLOAD) {
        throw new Error("Invalid job name");
      }

      const { payload, correlationId } = job.data;
      logger.info(
        `Processing room generation for: ${JSON.stringify(payload)} and correlationId: ${correlationId}`,
      );
      // --- CONTEXT RE-ESTABLISHMENT ---
      // 1. Run the entire job processor logic inside the ALS.run() wrapper
      // This makes the correlationId available to all downstream functions (logger, services, etc.)
      // A job queued outside a request (the scheduler) is traced by its job id
      return asyncLocalStorage.run(
        { correlationId: correlationId ?? `job-${job.id}` },
        async () => {
          logger.info(`Processing room generation for: ${JSON.stringify(payload)}`);

          // Example: logger.info will now automatically include the correlationId
          try {
            await generateRoomsService(payload);
          } catch (error) {
            if (isPermanent(error)) {
              // Retrying cannot fix it: fail the job now instead of three times
              throw new UnrecoverableError((error as Error).message);
            }
            throw error;
          }

          logger.info(`Room generation completed for: ${JSON.stringify(payload)}`);
        },
      );
      // --- END RE-ESTABLISHMENT ---
    },
    {
      connection: getRedisConnObject(),
    },
  );

  roomGenerationProcessor.on("failed", logFailedJob("room generation"));

  roomGenerationProcessor.on("completed", (job) => {
    logger.debug("Room generation processing completed successfully for job", { name: job.name });
  });

  return roomGenerationProcessor;
};
