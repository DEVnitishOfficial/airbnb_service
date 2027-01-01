import type { DefaultJobOptions, Job } from "bullmq";
import logger from "../config/logger.config";

/**
 * Retry settings for HotelService's queues. A failed job is retried with
 * exponential backoff (delay, 2x delay, 4x delay...), so a dependency that is
 * briefly down (MySQL, Elasticsearch) does not lose the job. Finished jobs are
 * trimmed so Redis does not fill up; recent failures are kept to inspect.
 */
export function retryingJobOptions(attempts: number, firstDelayMs: number): DefaultJobOptions {
  return {
    attempts,
    backoff: { type: "exponential", delay: firstDelayMs },
    removeOnComplete: { count: 1000 },
    removeOnFail: { count: 5000 },
  };
}

/** Logs a failed attempt with what is needed to find the job again. */
export function logFailedJob(queue: string) {
  return (job: Job | undefined, error: Error) => {
    const attempts = job?.opts.attempts ?? 1;
    const final = job ? job.attemptsMade >= attempts : true;
    logger.error(
      `${queue} job ${job?.id ?? "?"} (${job?.name ?? "?"}) failed attempt ${job?.attemptsMade ?? "?"}/${attempts}` +
        `${final ? ", giving up" : ", will retry"}: ${error.message}`,
    );
  };
}
