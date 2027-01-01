import dotenv from "dotenv";
import cron from "node-cron";

type ServerConfig = {
  PORT: number;
  REDIS_HOST: string;
  REDIS_PORT: number;
  ROOM_CRON: string;
  INTERNAL_SERVICE_TOKEN: string;
  SEARCH_ENGINE: SearchEngine;
};

export type SearchEngine = "elasticsearch" | "mysql";

/** Reads SEARCH_ENGINE; anything but the two engines stops the service at startup. */
export function parseSearchEngine(value: string | undefined): SearchEngine {
  const engine = (value ?? "").trim() || "elasticsearch";
  if (engine !== "elasticsearch" && engine !== "mysql") {
    throw new Error(`SEARCH_ENGINE must be elasticsearch or mysql, got ${JSON.stringify(value)}`);
  }
  return engine;
}

/** When room availability is extended: daily at 02:00 UTC unless ROOM_CRON says otherwise. */
export const DEFAULT_ROOM_CRON = "0 2 * * *";

/** Reads ROOM_CRON; an invalid expression stops the service at startup instead of never running. */
export function parseRoomCron(value: string | undefined): string {
  const expression = (value ?? "").trim() || DEFAULT_ROOM_CRON;
  if (!cron.validate(expression)) {
    throw new Error(`ROOM_CRON is not a valid cron expression: ${JSON.stringify(value)}`);
  }
  return expression;
}

type DBconfig = {
  DB_USER: string;
  DB_PASSWORD: string;
  DB_NAME: string;
  DB_HOST: string;
};

function loadEnv() {
  dotenv.config();
}

loadEnv();

export const serverConfig: ServerConfig = {
  PORT: Number(process.env.PORT) || 3001,
  REDIS_HOST: process.env.REDIS_HOST || "localhost",
  REDIS_PORT: Number(process.env.REDIS_PORT) || 6379,
  ROOM_CRON: parseRoomCron(process.env.ROOM_CRON),
  // Shared with the gateway and the other services; checked at startup in server.ts
  INTERNAL_SERVICE_TOKEN: process.env.INTERNAL_SERVICE_TOKEN ?? "",
  // elasticsearch (default): fuzzy, relevance-ranked search; needs Elasticsearch.
  // mysql: plain substring search on the hotels table; no Elasticsearch at all.
  SEARCH_ENGINE: parseSearchEngine(process.env.SEARCH_ENGINE),
};

export const dbConfig: DBconfig = {
  DB_USER: process.env.DB_USER || "root",
  DB_PASSWORD: process.env.DB_PASSWORD || "root",
  DB_NAME: process.env.DB_NAME || "test_db",
  DB_HOST: process.env.DB_HOST || "localhost",
};
