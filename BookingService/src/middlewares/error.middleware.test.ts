import express, { NextFunction, Request, Response } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { BadRequestError, internalServerError } from "../utils/errors/app.error";
import { genericErrorHandler } from "./error.middleware";

const appThrowing = (err: unknown) => {
  const app = express();
  app.get("/", (_req: Request, _res: Response, next: NextFunction) => next(err));
  app.use(genericErrorHandler);
  return app;
};

describe("genericErrorHandler", () => {
  it("returns an AppError's status and message", async () => {
    const res = await request(appThrowing(new BadRequestError("bad dates"))).get("/");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, message: "bad dates" });
  });

  it("hides the message of an unexpected error", async () => {
    const leaky = new Error("Invalid `prisma.booking.create()` invocation in C:\\app\\src\\x.ts");
    const res = await request(appThrowing(leaky)).get("/");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, message: "Internal server error" });
  });

  it("hides the message of a 5xx AppError too", async () => {
    const res = await request(
      appThrowing(new internalServerError("lock failed on redis:6379")),
    ).get("/");
    expect(res.status).toBe(500);
    expect(res.body.message).toBe("Internal server error");
    expect(res.body).not.toHaveProperty("stack");
  });
});
