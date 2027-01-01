import type { JobsOptions } from "bullmq";
import { NotificationDTO } from "../dto/notification.dto";
import { mailerQueue } from "../queues/mailer.queue";

export const EMAIL_PRODUCER = "email-producer";

// The same retries BookingService gives its mails: 30s, 1m, 2m, 4m, 8m
export const EMAIL_JOB_OPTIONS: JobsOptions = {
  attempts: 6,
  backoff: { type: "exponential", delay: 30_000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
};

export const addEmailToQueue = async (payload: NotificationDTO) => {
  await mailerQueue.add(EMAIL_PRODUCER, payload, EMAIL_JOB_OPTIONS);
};
