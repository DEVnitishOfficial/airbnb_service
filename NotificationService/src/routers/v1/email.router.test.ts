import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../producers/email.producer", () => ({ addEmailToQueue: vi.fn(async () => {}) }));

import { addEmailToQueue } from "../../producers/email.producer";
import { requireInternalToken } from "../../middlewares/internalToken.middleware";
import { genericErrorHandler } from "../../middlewares/error.middleware";
import v1Router from "./index.router";

const token = "t".repeat(32);
const app = express();
app.use(requireInternalToken(token));
app.use(express.json());
app.use("/api/v1", v1Router);
app.use(genericErrorHandler);

const welcome = {
  to: "ann@example.com",
  subject: "Welcome",
  templateId: "welcome",
  params: { name: "Ann" },
};

beforeEach(() => vi.mocked(addEmailToQueue).mockClear());

describe("POST /api/v1/emails", () => {
  it("queues a valid email and answers 202", async () => {
    const res = await request(app)
      .post("/api/v1/emails")
      .set("X-Internal-Token", token)
      .send(welcome);
    expect(res.status).toBe(202);
    expect(addEmailToQueue).toHaveBeenCalledWith(welcome);
  });

  it("refuses a template that does not exist, before queueing", async () => {
    const res = await request(app)
      .post("/api/v1/emails")
      .set("X-Internal-Token", token)
      .send({ ...welcome, templateId: "../../.env" });
    expect(res.status).toBe(400);
    expect(addEmailToQueue).not.toHaveBeenCalled();
  });

  it("refuses callers without the internal token", async () => {
    const res = await request(app).post("/api/v1/emails").send(welcome);
    expect(res.status).toBe(401);
    expect(addEmailToQueue).not.toHaveBeenCalled();
  });
});
