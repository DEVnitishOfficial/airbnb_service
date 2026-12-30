import dotenv from "dotenv";

type ServerConfig = {
  PORT: number;
  REDIS_SERVER_URL: string;
  LOCK_TTL: number;
  DATABASE_URL?: string;
  INTERNAL_SERVICE_TOKEN: string;
  HOTEL_SERVICE_URL: string;
};
export function loadEnv() {
  dotenv.config();
}

loadEnv();

export const serverConfig: ServerConfig = {
  PORT: Number(process.env.PORT) || 3005,
  REDIS_SERVER_URL: process.env.REDIS_SERVER_URL || "redis://localhost:6379",
  LOCK_TTL: Number(process.env.LOCK_TTL) || 60000, // Default to 60 seconds
  DATABASE_URL: process.env.DATABASE_URL,
  // Shared with the gateway and the other services; checked at startup in server.ts
  INTERNAL_SERVICE_TOKEN: process.env.INTERNAL_SERVICE_TOKEN ?? "",
  // Base URL of HotelService (e.g. http://hotel-service:3001 in Docker); checked at startup
  HOTEL_SERVICE_URL: process.env.HOTEL_SERVICE_URL || "http://localhost:3001",
};
