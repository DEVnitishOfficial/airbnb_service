import { serverConfig } from "../config";
import { HotelIndexQueue } from "../queues/hotelIndex.queue";
import logger from "../config/logger.config";

// With SEARCH_ENGINE=mysql there is no index to keep up to date: no job is queued
const indexing = () => serverConfig.SEARCH_ENGINE === "elasticsearch";

logger.debug("Hotel Index Queue initialized");

export const HOTEL_INDEXING_PAYLOAD = "payload:hotel-indexing";
export const HOTEL_UPDATE_PAYLOAD = "payload:hotel-update";
export const HOTEL_DELETION_PAYLOAD = "payload:hotel-deletion";

export async function addHotelIndexInESJobToQueue(hotelId: number) {
  if (!indexing()) return;
  logger.debug(`Adding hotel indexing job to queue for hotel ID: ${hotelId}`);
  await HotelIndexQueue.add(HOTEL_INDEXING_PAYLOAD, hotelId);
}

export async function updateHotelIndexInESJobToQueue(hotelId: number) {
  if (!indexing()) return;
  logger.debug(`Adding hotel update job to queue for hotel ID: ${hotelId}`);
  await HotelIndexQueue.add(HOTEL_UPDATE_PAYLOAD, hotelId);
}

export async function deleteHotelIndexInESJobToQueue(hotelId: number) {
  if (!indexing()) return;
  logger.debug(`Adding hotel deletion job to queue for hotel ID: ${hotelId}`);
  await HotelIndexQueue.add(HOTEL_DELETION_PAYLOAD, hotelId);
}
