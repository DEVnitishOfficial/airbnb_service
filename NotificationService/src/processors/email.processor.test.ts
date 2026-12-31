import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnrecoverableError } from "bullmq";

vi.mock("../services/mailer.service", () => ({ sendEmail: vi.fn(async () => {}) }));
vi.mock("../config/redis.config", () => ({ getRedisConnObject: vi.fn() }));
vi.mock("../config/logger.config", () => ({ default: { info: vi.fn(), error: vi.fn() } }));

import { sendEmail } from "../services/mailer.service";
import { processEmailJob } from "./email.processor";

const job = {
  name: "email-producer",
  data: {
    to: "guest@example.com",
    subject: "Booking #11 confirmed",
    templateId: "booking-confirmed",
    params: {
      bookingId: 11,
      hotelId: 4,
      checkIn: "2027-01-10",
      checkOut: "2027-01-12",
      amount: "1.00",
    },
  },
};

beforeEach(() => {
  vi.mocked(sendEmail).mockClear();
});

describe("processEmailJob", () => {
  it("renders the template and sends it", async () => {
    await processEmailJob(job);
    expect(sendEmail).toHaveBeenCalledWith(
      "guest@example.com",
      "Booking #11 confirmed",
      expect.stringContaining("#11"),
    );
  });

  it.each([
    ["an empty recipient", { to: "" }],
    ["an unknown template", { templateId: "../../.env" }],
    ["no subject", { subject: "" }],
  ])("fails %s for good, without retries or a send", async (_case, change) => {
    const bad = { ...job, data: { ...job.data, ...change } };
    await expect(processEmailJob(bad)).rejects.toBeInstanceOf(UnrecoverableError);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("lets a provider failure through, so BullMQ retries the job", async () => {
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error("Resend answered 500"));
    await expect(processEmailJob(job)).rejects.not.toBeInstanceOf(UnrecoverableError);
  });
});
