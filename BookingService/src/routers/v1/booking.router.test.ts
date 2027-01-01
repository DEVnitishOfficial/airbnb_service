import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The service layer talks to MySQL, Redis and HotelService; the router only needs
// to hand it the right caller, so it is replaced with spies.
vi.mock("../../services/booking.service", () => ({
  createBookingService: vi.fn(async () => ({ bookingId: 1, idempotencyKey: "key-1" })),
  confirmBookingService: vi.fn(async () => ({ id: 1, status: "CONFIRMED" })),
}));
vi.mock("../../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));

import { confirmBookingService, createBookingService } from "../../services/booking.service";
import bookingRouter from "./booking.router";
import { genericErrorHandler } from "../../middlewares/error.middleware";

const app = express();
app.use(express.json());
app.use("/api/v1/booking", bookingRouter);
app.use(genericErrorHandler);

const booking = {
  hotelId: 4,
  totalGuests: 2,
  checkInDate: "2027-01-10",
  checkOutDate: "2027-01-12",
  roomCategoryId: 3,
};

describe("booking routes take the caller from X-User-ID", () => {
  beforeEach(() => {
    vi.mocked(createBookingService).mockClear();
    vi.mocked(confirmBookingService).mockClear();
  });

  it("creates the booking for the gateway user, ignoring userId and bookingAmount in the body", async () => {
    const res = await request(app)
      .post("/api/v1/booking")
      .set("X-User-ID", "7")
      .send({ ...booking, userId: 999, bookingAmount: 1 });

    expect(res.status).toBe(201);
    expect(createBookingService).toHaveBeenCalledTimes(1);
    expect(createBookingService).toHaveBeenCalledWith({
      ...booking,
      userId: 7,
      contactEmail: null,
    });
  });

  it("takes the contact email from the gateway's X-User-Email", async () => {
    const res = await request(app)
      .post("/api/v1/booking")
      .set("X-User-ID", "7")
      .set("X-User-Email", "guest@example.com")
      .send(booking);

    expect(res.status).toBe(201);
    expect(createBookingService).toHaveBeenCalledWith(
      expect.objectContaining({ contactEmail: "guest@example.com" }),
    );
  });

  it("stores no contact email when the header is not an email", async () => {
    await request(app)
      .post("/api/v1/booking")
      .set("X-User-ID", "7")
      .set("X-User-Email", "not an email")
      .send(booking);

    expect(createBookingService).toHaveBeenCalledWith(
      expect.objectContaining({ contactEmail: null }),
    );
  });

  it("no longer requires userId in the body", async () => {
    const res = await request(app).post("/api/v1/booking").set("X-User-ID", "7").send(booking);
    expect(res.status).toBe(201);
  });

  it.each([
    ["a stay over the night limit", "2027-01-01", "9999-12-31"],
    ["check-out before check-in", "2027-01-12", "2027-01-10"],
    ["an invalid date", "not-a-date", "2027-01-12"],
  ])(
    "rejects %s at the boundary, before the service runs",
    async (_, checkInDate, checkOutDate) => {
      const res = await request(app)
        .post("/api/v1/booking")
        .set("X-User-ID", "7")
        .send({ ...booking, checkInDate, checkOutDate });

      expect(res.status).toBe(400);
      expect(createBookingService).not.toHaveBeenCalled();
    },
  );

  it("confirms as the gateway user", async () => {
    const res = await request(app).post("/api/v1/booking/confirm/key-1").set("X-User-ID", "7");

    expect(res.status).toBe(200);
    expect(confirmBookingService).toHaveBeenCalledWith("key-1", "7");
  });

  it.each(["", "abc", "0", "-7", "7.5", "1e3", "9007199254740992", "99999999999999999999"])(
    "rejects X-User-ID %j with 401 before any booking work",
    async (id) => {
      const create = await request(app)
        .post("/api/v1/booking")
        .set("X-User-ID", id)
        .send({ ...booking, userId: 7 });
      const confirm = await request(app).post("/api/v1/booking/confirm/key-1").set("X-User-ID", id);

      expect(create.status).toBe(401);
      expect(confirm.status).toBe(401);
      expect(createBookingService).not.toHaveBeenCalled();
      expect(confirmBookingService).not.toHaveBeenCalled();
    },
  );

  it("rejects a request with no X-User-ID", async () => {
    const res = await request(app)
      .post("/api/v1/booking")
      .send({ ...booking, userId: 7 });
    expect(res.status).toBe(401);
    expect(createBookingService).not.toHaveBeenCalled();
  });
});
