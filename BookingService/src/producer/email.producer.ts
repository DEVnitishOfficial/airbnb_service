import { NotificationDTO } from "../dto/notification.dto";
import { mailerQueue } from "../queues/email.queue";

export const EMAIL_PRODUCER = "email-producer";

// A mail provider can be briefly down or rate-limit us: retry over about 15
// minutes (30s, 1m, 2m, 4m, 8m), then give up. Finished jobs are not kept in
// Redis: they hold the guest's email address.
export const EMAIL_JOB_OPTIONS = {
  attempts: 6,
  backoff: { type: "exponential", delay: 30_000 },
  removeOnComplete: true,
  removeOnFail: 1000,
} as const;

/**
 * Queues one mail. With a jobId, BullMQ ignores a second job with the same id
 * while the first is still queued, so a retried enqueue whose first attempt
 * did land (it only looked failed, say after a timeout) is not sent twice.
 */
export const addEmailToQueue = async (payload: NotificationDTO, jobId?: string) => {
  await mailerQueue.add(
    EMAIL_PRODUCER,
    payload,
    jobId ? { ...EMAIL_JOB_OPTIONS, jobId } : EMAIL_JOB_OPTIONS,
  );
};
