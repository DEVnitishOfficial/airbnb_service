import { Queue } from "bullmq";
import { getRedisConnObject } from "../config/redis.config";
import { retryingJobOptions } from "./jobOptions";

export const ROOM_GENERATION_QUEUE = "room-generation-queue";

export const roomGenerationQueue = new Queue(ROOM_GENERATION_QUEUE, {
  connection: getRedisConnObject(),
  // 10s, 20s between tries; invalid jobs fail at once (see the worker)
  defaultJobOptions: retryingJobOptions(3, 10_000),
});
