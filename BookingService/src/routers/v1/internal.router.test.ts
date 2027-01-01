import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../repositories/booking.repository", () => ({ getBookingById: vi.fn() }));
vi.mock("../../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));

import { getBookingById } from "../../repositories/booking.repository";
import { genericErrorHandler } from "../../middlewares/error.middleware";
import internalRouter from "./internal.router";

const app = express();
app.use("/api/v1/internal", internalRouter);
app.use(genericErrorHandler);

const stored = {
  id: 5,
  userId: 7,
  hotelId: 4,
  status: "CONFIRMED",
  checkInDate: new Date("2027-01-10T00:00:00Z"),
  checkOutDate: new Date("2027-01-12T00:00:00Z"),
  bookingAmount: 500000,
  roomCategoryId: 3,
  totalGuests: 2,
};

beforeEach(() => vi.mocked(getBookingById).mockReset());

describe("GET /internal/bookings/:id", () => {
  it("returns who booked which hotel, the status and the dates, and nothing else", async () => {
    vi.mocked(getBookingById).mockResolvedValue(stored as never);

    const res = await request(app).get("/api/v1/internal/bookings/5");

    expect(res.status).toBe(200);
    expect(getBookingById).toHaveBeenCalledWith(5);
    expect(res.body.data).toEqual({
      id: 5,
      userId: 7,
      hotelId: 4,
      status: "CONFIRMED",
      checkInDate: "2027-01-10T00:00:00.000Z",
      checkOutDate: "2027-01-12T00:00:00.000Z",
    });
  });

  it("answers 404 for an unknown booking", async () => {
    vi.mocked(getBookingById).mockResolvedValue(null);

    const res = await request(app).get("/api/v1/internal/bookings/99");

    expect(res.status).toBe(404);
  });

  it.each(["abc", "0", "-1", "1.5"])("answers 400 for the id %s", async (id) => {
    const res = await request(app).get(`/api/v1/internal/bookings/${id}`);

    expect(res.status).toBe(400);
    expect(getBookingById).not.toHaveBeenCalled();
  });
});
