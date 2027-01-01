import { Job, UnrecoverableError, Worker } from "bullmq";
import { emailJobSchema, NotificationDTO } from "../dto/notification.dto";
import { MAILER_QUEUE } from "../queues/mailer.queue";
import { getRedisConnObject } from "../config/redis.config";
import { EMAIL_PRODUCER } from "../producers/email.producer";
import { renderMailTemplate } from "../template/template.handler";
import { sendEmail } from "../services/mailer.service";
import logger from "../config/logger.config";

// Jobs come from other services through Redis: checked before anything is sent
export { emailJobSchema };

/** Renders and sends one email job. A malformed job is not retried. */
export async function processEmailJob(job: Pick<Job, "name" | "data">) {
  if (job.name !== EMAIL_PRODUCER) {
    throw new UnrecoverableError(`Invalid job name: ${job.name}`);
  }
  const parsed = emailJobSchema.safeParse(job.data);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new UnrecoverableError(`Invalid email job, bad fields: ${fields}`);
  }
  const { to, subject, templateId, params } = parsed.data;
  const html = await renderMailTemplate(templateId, params);
  // A provider failure throws, and BullMQ retries with the producer's backoff
  await sendEmail(to, subject, html);
}

export const setupEmailWorker = (): Worker<NotificationDTO> => {
  const emailProcessor = new Worker<NotificationDTO>(MAILER_QUEUE, processEmailJob, {
    connection: getRedisConnObject(),
  });

  emailProcessor.on("failed", (job, err) => {
    logger.error(`Email job ${job?.id} failed (attempt ${job?.attemptsMade}): ${err.message}`);
  });

  return emailProcessor;
};
