import Redis from "ioredis";
import { serverConfig } from ".";
import logger, { errorField } from "./logger.config";

/**
 * How long to wait before reconnection attempt n: 200ms, 400ms, 800ms...,
 * at most 10s. A fast fixed rhythm while Redis is down would run a DNS lookup
 * every moment, and those share Node's small thread pool with every other
 * lookup (the database, Elasticsearch), making healthy checks time out.
 */
export function redisRetryDelay(attempt: number): number {
  return Math.min(100 * 2 ** attempt, 10_000);
}

export function connectToRedis() {
  try {
    let connection: Redis;
    const redisConfig = {
      host: serverConfig.REDIS_HOST,
      port: serverConfig.REDIS_PORT,
      maxRetriesPerRequest: null, // BullMQ requires it: commands wait for the connection instead of failing
      retryStrategy: redisRetryDelay,
    };

    return () => {
      if (!connection) {
        connection = new Redis(redisConfig);
        return connection;
      }
      return connection;
    };
  } catch (error) {
    logger.error("Error connecting to Redis", errorField(error));
    throw error;
  }
}

export const getRedisConnObject = connectToRedis();
