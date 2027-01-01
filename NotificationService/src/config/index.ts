import dotenv from "dotenv";

export type MailProvider = "log" | "smtp" | "resend";

export type MailConfig =
  | { provider: "log" }
  | { provider: "smtp"; from: string; user: string; pass: string }
  | { provider: "resend"; from: string; apiKey: string };

type ServerConfig = {
  PORT: number;
  REDIS_HOST: string;
  REDIS_PORT: number;
  MAIL: MailConfig;
  INTERNAL_SERVICE_TOKEN: string;
};
function loadEnv() {
  dotenv.config();
}

loadEnv();

/**
 * Reads how mail is sent. Throws at startup on an unknown provider or missing
 * credentials, rather than failing on the first email.
 * - log (default): mails are logged, not sent; for development
 * - smtp: Gmail SMTP with an app password; cloud hosts often block SMTP ports
 * - resend: Resend's HTTP API over https, which cloud hosts do not block
 */
export function parseMailConfig(env: NodeJS.ProcessEnv): MailConfig {
  const provider = (env.MAIL_PROVIDER ?? "").trim() || "log";
  const need = (name: string) => {
    const value = (env[name] ?? "").trim();
    if (!value) {
      throw new Error(`MAIL_PROVIDER=${provider} needs ${name}`);
    }
    return value;
  };
  switch (provider) {
    case "log":
      return { provider };
    case "smtp": {
      const user = need("MAIL_USER");
      return {
        provider,
        user,
        pass: need("MAIL_PASS"),
        from: (env.MAIL_FROM ?? "").trim() || user,
      };
    }
    case "resend":
      return { provider, apiKey: need("RESEND_API_KEY"), from: need("MAIL_FROM") };
    default:
      throw new Error(`MAIL_PROVIDER must be log, smtp or resend, got ${JSON.stringify(provider)}`);
  }
}

export const serverConfig: ServerConfig = {
  PORT: Number(process.env.PORT) || 3003,
  REDIS_HOST: process.env.REDIS_HOST || "localhost",
  REDIS_PORT: Number(process.env.REDIS_PORT) || 6379,
  MAIL: parseMailConfig(process.env),
  // Shared with the gateway and the other services; checked at startup in server.ts
  INTERNAL_SERVICE_TOKEN: process.env.INTERNAL_SERVICE_TOKEN ?? "",
};
