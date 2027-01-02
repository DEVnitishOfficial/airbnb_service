import dotenv from "dotenv";

type ServerConfig = {
  PORT: number;
  REDIS_SERVER_URL: string;
  LOCK_TTL: number;
  DATABASE_URL?: string;
  INTERNAL_SERVICE_TOKEN: string;
  HOTEL_SERVICE_URL: string;
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  PAYMENT_CURRENCY: string;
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
  // Card payments with Stripe: both set, or neither (then guests pay at the
  // property). Checked at startup in server.ts.
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY ?? "",
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  // Prices are in this currency; lower case ISO 4217, as Stripe writes it
  PAYMENT_CURRENCY: (process.env.PAYMENT_CURRENCY || "gbp").toLowerCase(),
};
