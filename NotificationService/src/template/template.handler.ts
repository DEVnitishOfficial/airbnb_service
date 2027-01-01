import fs from "fs/promises";
import path from "path";
import Handlebars from "handlebars";

// The only templates a job may name. The id becomes a file path, so anything
// else (such as "../../.env") is refused before the disk is touched.
export const TEMPLATE_IDS = [
  "welcome",
  "booking-pending",
  "booking-confirmed",
  "booking-expired",
  "review-reminder",
] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export function isTemplateId(id: string): id is TemplateId {
  return (TEMPLATE_IDS as readonly string[]).includes(id);
}

const compiled = new Map<TemplateId, Handlebars.TemplateDelegate>();

/** Renders a template to HTML. {{value}} is HTML-escaped by Handlebars. */
export async function renderMailTemplate(
  templateId: string,
  params: Record<string, unknown>,
): Promise<string> {
  if (!isTemplateId(templateId)) {
    throw new Error(`Unknown email template: ${JSON.stringify(templateId)}`);
  }
  let template = compiled.get(templateId);
  if (!template) {
    const content = await fs.readFile(path.join(__dirname, "mailer", `${templateId}.hbs`), "utf-8");
    template = Handlebars.compile(content, { strict: true });
    compiled.set(templateId, template);
  }
  return template(params);
}
