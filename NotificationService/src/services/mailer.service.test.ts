import { describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({ serverConfig: { MAIL: { provider: "log" } } }));
vi.mock("../config/logger.config", () => ({ default: { info: vi.fn(), error: vi.fn() } }));

import logger from "../config/logger.config";
import { createMailer } from "./mailer.service";

describe("createMailer", () => {
  it("posts to Resend's API with the key, sender and message", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const send = createMailer(
      { provider: "resend", apiKey: "re_secret", from: "Stays <mail@stays.dev>" },
      fetchImpl as never,
    );

    await send("guest@example.com", "Booking #11 confirmed", "<p>hi</p>");

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: { Authorization: "Bearer re_secret", "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "Stays <mail@stays.dev>",
          to: ["guest@example.com"],
          subject: "Booking #11 confirmed",
          html: "<p>hi</p>",
        }),
      }),
    );
  });

  it("fails the send when Resend refuses, so the job is retried", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 429 }));
    const send = createMailer(
      { provider: "resend", apiKey: "k", from: "a@b.dev" },
      fetchImpl as never,
    );

    await expect(send("guest@example.com", "s", "h")).rejects.toThrow("Resend answered 429");
  });

  it("only logs in log mode, without the full address", async () => {
    await createMailer({ provider: "log" })("guest@example.com", "Booking #11 confirmed", "h");

    const line = String(vi.mocked(logger.info).mock.calls.at(-1)?.[0]);
    expect(line).toContain("example.com");
    expect(line).not.toContain("guest@");
  });
});
