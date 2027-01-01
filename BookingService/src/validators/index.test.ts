import express, { Request, Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { validateQueryParams, validateRequestBody } from "./index";

// Keep tests hermetic: the real logger also writes rotating log files to disk
vi.mock("../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));

const bodySchema = z.object({
  name: z.string({ message: "name required" }),
  address: z.object({ city: z.string({ message: "city required" }) }),
});
const querySchema = z.object({
  page: z.string().regex(/^\d+$/, { message: "page must be a number" }),
});

describe("request validation middleware", () => {
  const handler = vi.fn((_req: Request, res: Response) => {
    res.status(200).json({ success: true });
  });

  const app = express();
  app.use(express.json());
  app.post("/body", validateRequestBody(bodySchema), handler);
  app.get("/query", validateQueryParams(querySchema), handler);

  // Braces matter: a function returned from beforeEach is run by Vitest as a cleanup hook
  beforeEach(() => {
    handler.mockClear();
  });

  describe("validateRequestBody", () => {
    it("passes a valid body to the handler", async () => {
      const res = await request(app)
        .post("/body")
        .send({ name: "Taj", address: { city: "Mumbai" } });

      expect(res.status).toBe(200);
      expect(handler).toHaveBeenCalledOnce();
    });

    it("rejects an invalid body with 400 and never calls the handler", async () => {
      const res = await request(app).post("/body").send({ address: {} });

      expect(res.status).toBe(400);
      expect(handler).not.toHaveBeenCalled();
    });

    it("returns a stable error shape with field paths, not the raw validation library error", async () => {
      const res = await request(app).post("/body").send({ address: {} });

      expect(res.body).toEqual({
        success: false,
        message: "Invalid request body",
        error: {
          code: "VALIDATION_FAILED",
          details: [
            { path: "name", message: "name required" },
            { path: "address.city", message: "city required" },
          ],
        },
      });
    });

    it("rejects a request with no body", async () => {
      const res = await request(app).post("/body");

      expect(res.status).toBe(400);
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe("validateQueryParams", () => {
    // A middleware that never calls next() leaves the request hanging: the short timeout turns that into a failure
    it("passes valid query params to the handler", { timeout: 2000 }, async () => {
      const res = await request(app).get("/query?page=2").timeout(1500);

      expect(res.status).toBe(200);
      expect(handler).toHaveBeenCalledOnce();
    });

    it("rejects invalid query params with 400 and never calls the handler", async () => {
      const res = await request(app).get("/query?page=two");

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ path: "page", message: "page must be a number" }]);
      expect(handler).not.toHaveBeenCalled();
    });
  });
});
