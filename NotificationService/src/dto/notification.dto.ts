import { z } from "zod";
import { TEMPLATE_IDS } from "../template/template.handler";

// An email to send, from a queue job or the internal API. Checked before
// anything is queued or sent: the template id must be one we have, so it can
// never name a file path.
export const emailJobSchema = z.object({
  to: z.email().max(254),
  subject: z.string().min(1).max(200),
  templateId: z.enum(TEMPLATE_IDS),
  params: z.record(z.string(), z.unknown()),
});

export type NotificationDTO = z.infer<typeof emailJobSchema>;
