import nodemailer from "nodemailer";
import { MailConfig, serverConfig } from "../config";
import logger from "../config/logger.config";

export type SendEmail = (to: string, subject: string, html: string) => Promise<void>;

// Resend's API answers in well under a second; past this the job fails and retries
export const RESEND_TIMEOUT_MS = 10_000;

// Logs show who a mail went to without the full address
const domainOf = (address: string) => address.slice(address.lastIndexOf("@") + 1);

/** Builds the sender for the configured provider. */
export function createMailer(config: MailConfig, fetchImpl: typeof fetch = fetch): SendEmail {
  switch (config.provider) {
    case "log":
      return async (to, subject) => {
        logger.info(`MAIL_PROVIDER=log, not sent: "${subject}" to a recipient at ${domainOf(to)}`);
      };
    case "smtp": {
      const transport = nodemailer.createTransport({
        service: "gmail",
        auth: { user: config.user, pass: config.pass },
      });
      return async (to, subject, html) => {
        await transport.sendMail({ from: config.from, to, subject, html });
      };
    }
    case "resend":
      return async (to, subject, html) => {
        const res = await fetchImpl("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ from: config.from, to: [to], subject, html }),
          signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
        });
        if (!res.ok) {
          // The status says enough; the body may echo the request
          throw new Error(`Resend answered ${res.status}`);
        }
      };
  }
}

let mailer: SendEmail | undefined;

export async function sendEmail(to: string, subject: string, html: string) {
  mailer ??= createMailer(serverConfig.MAIL);
  await mailer(to, subject, html);
  logger.info(`Email "${subject}" sent to a recipient at ${domainOf(to)}`);
}
