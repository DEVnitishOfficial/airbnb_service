import { describe, expect, it } from "vitest";
import { parseMailConfig } from ".";

describe("parseMailConfig", () => {
  it("logs mails by default", () => {
    expect(parseMailConfig({})).toEqual({ provider: "log" });
  });

  it("reads Resend's key and sender", () => {
    expect(
      parseMailConfig({ MAIL_PROVIDER: "resend", RESEND_API_KEY: "re_1", MAIL_FROM: "a@b.dev" }),
    ).toEqual({ provider: "resend", apiKey: "re_1", from: "a@b.dev" });
  });

  it("sends SMTP mail from the account unless MAIL_FROM says otherwise", () => {
    expect(
      parseMailConfig({ MAIL_PROVIDER: "smtp", MAIL_USER: "u@g.com", MAIL_PASS: "p" }),
    ).toEqual({ provider: "smtp", user: "u@g.com", pass: "p", from: "u@g.com" });
  });

  it.each([
    [{ MAIL_PROVIDER: "resend", MAIL_FROM: "a@b.dev" }, /RESEND_API_KEY/],
    [{ MAIL_PROVIDER: "resend", RESEND_API_KEY: "re_1" }, /MAIL_FROM/],
    [{ MAIL_PROVIDER: "smtp", MAIL_USER: "u@g.com" }, /MAIL_PASS/],
    [{ MAIL_PROVIDER: "carrier-pigeon" }, /log, smtp or resend/],
  ])("refuses to start with %j", (env, message) => {
    expect(() => parseMailConfig(env)).toThrow(message);
  });
});
