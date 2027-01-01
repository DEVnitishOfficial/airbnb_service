// src/queues/hotelIndex.queue.ts
import { Queue } from "bullmq";
import { getRedisConnObject } from "../config/redis.config";
import { retryingJobOptions } from "./jobOptions";

export const HOTEL_INDEXING_QUEUE = "hotel-indexing-queue";

export const HotelIndexQueue = new Queue(HOTEL_INDEXING_QUEUE, {
  connection: getRedisConnObject(),
  // 5s to 40s between tries, enough to ride out an Elasticsearch restart
  defaultJobOptions: retryingJobOptions(5, 5_000),
});
