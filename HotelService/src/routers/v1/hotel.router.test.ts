import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The real router, validators, controller and service run; only the database and
// the search-index queue are replaced, so the tests see exactly what is written.
const repo = vi.hoisted(() => ({
  create: vi.fn(async (data: object) => ({ id: 1, ...data })),
  update: vi.fn(async (id: number, data: object) => ({ id, ...data })),
}));
vi.mock("../../repositories/hotel.repository", () => ({
  HotelRepository: vi.fn(function HotelRepository() {
    return repo;
  }),
}));
vi.mock("../../producers/hotelIndex.producer", () => ({
  addHotelIndexInESJobToQueue: vi.fn(),
  deleteHotelIndexInESJobToQueue: vi.fn(),
}));
vi.mock("../../config/logger.config", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import hotelRouter from "./hotel.router";

const app = express();
app.use(express.json());
app.use("/api/v1/hotels", hotelRouter);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("PUT /hotels/updateById/:id (admin, through the gateway)", () => {
  it("updates the descriptive fields", async () => {
    const res = await request(app).put("/api/v1/hotels/updateById/4").send({ name: "Sea View" });

    expect(res.status).toBe(200);
    expect(repo.update).toHaveBeenCalledWith(4, { name: "Sea View" });
  });

  it.each([
    ["rating", { name: "Sea View", rating: 5 }],
    ["ratingCount", { ratingCount: 10000 }],
    ["id", { name: "Sea View", id: 99 }],
    ["deletedAt", { deletedAt: null }],
  ])("rejects a body that sets %s with 400 and writes nothing", async (_, body) => {
    const res = await request(app).put("/api/v1/hotels/updateById/4").send(body);

    expect(res.status).toBe(400);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it("rejects an empty update with 400", async () => {
    const res = await request(app).put("/api/v1/hotels/updateById/4").send({});
    expect(res.status).toBe(400);
    expect(repo.update).not.toHaveBeenCalled();
  });
});

describe("POST /hotels (admin, through the gateway)", () => {
  const hotel = { name: "Sea View", address: "1 Beach Rd", location: "Goa" };

  it("creates a hotel from the descriptive fields only", async () => {
    const res = await request(app).post("/api/v1/hotels").send(hotel);

    expect(res.status).toBe(201);
    expect(repo.create).toHaveBeenCalledWith(hotel);
  });

  it("rejects a new hotel that arrives with a rating", async () => {
    const res = await request(app)
      .post("/api/v1/hotels")
      .send({ ...hotel, rating: 5, ratingCount: 10000 });

    expect(res.status).toBe(400);
    expect(repo.create).not.toHaveBeenCalled();
  });
});

describe("PUT /hotels/:id/rating (internal, ReviewService only)", () => {
  it("sets the rating and count", async () => {
    const res = await request(app)
      .put("/api/v1/hotels/4/rating")
      .send({ rating: 4.25, ratingCount: 12 });

    expect(res.status).toBe(200);
    expect(repo.update).toHaveBeenCalledWith(4, { rating: 4.25, ratingCount: 12 });
  });

  it.each([
    ["a rating above 5", { rating: 5.5, ratingCount: 1 }],
    ["a negative rating", { rating: -1, ratingCount: 1 }],
    ["a fractional count", { rating: 4, ratingCount: 1.5 }],
    ["a negative count", { rating: 4, ratingCount: -1 }],
    ["a missing count", { rating: 4 }],
    ["an extra field", { rating: 4, ratingCount: 1, name: "renamed" }],
  ])("rejects %s with 400", async (_, body) => {
    const res = await request(app).put("/api/v1/hotels/4/rating").send(body);

    expect(res.status).toBe(400);
    expect(repo.update).not.toHaveBeenCalled();
  });
});
