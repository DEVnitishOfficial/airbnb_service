import winston from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import { getCorrelationId } from "../utils/helpers/request.helpers";

// One JSON object per line on stdout, which Docker and log collectors read.
// LOG_LEVEL picks the least severe level written (debug, info, warn, error);
// LOG_TO_FILE=true also writes daily rotated files under logs/.
const logger = winston.createLogger({
  level: (process.env.LOG_LEVEL ?? "").trim() || "info",
  format: winston.format.combine(
    winston.format.timestamp(), // ISO 8601, UTC
    winston.format.printf(({ timestamp, level, message, ...data }) => {
      const correlationId = getCorrelationId();
      return JSON.stringify({
        timestamp,
        level,
        message,
        ...(correlationId ? { correlationId } : {}),
        ...(Object.keys(data).length > 0 ? { data } : {}),
      });
    }),
  ),
  transports: [
    new winston.transports.Console(),
    ...(process.env.LOG_TO_FILE === "true"
      ? [
          new DailyRotateFile({
            filename: "logs/application-%DATE%-app.log",
            datePattern: "YYYY-MM-DD",
            maxSize: "20m",
            maxFiles: "14d",
          }),
        ]
      : []),
  ],
});

/** An error as a log field: its message and, in development, its stack. */
export function errorField(error: unknown) {
  if (error instanceof Error) {
    return process.env.NODE_ENV === "production"
      ? { error: error.message }
      : { error: error.message, stack: error.stack };
  }
  // Our AppErrors are plain objects with a message
  const message = (error as { message?: unknown } | null)?.message;
  return { error: typeof message === "string" ? message : String(error) };
}

export default logger;
