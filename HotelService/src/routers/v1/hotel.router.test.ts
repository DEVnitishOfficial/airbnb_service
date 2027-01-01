import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The real router, validators, controller and service run; only the database and
// the search-index queue are replaced, so the tests see exactly what is written.
const repo = vi.hoisted(() => ({
  create: vi.fn(async (data: object) => ({ id: 1, ...data })),
  update: vi.fn(async (id: number, data: object) => ({ id, ...data })),
  findPage: vi.fn(async () => ({ hotels: [{ id: 21 }], total: 45 })),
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
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));

import hotelRouter from "./hotel.router";

const app = express();
app.use(express.json());
app.use("/api/v1/hotels", hotelRouter);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /hotels/allhotel", () => {
  it("returns the first page of 20 by default, with the totals", async () => {
    const res = await request(app).get("/api/v1/hotels/allhotel");

    expect(res.status).toBe(200);
    expect(repo.findPage).toHaveBeenCalledWith(1, 20);
    expect(res.body.data).toEqual([{ id: 21 }]);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 45, totalPages: 3 });
  });

  it("returns the page asked for", async () => {
    const res = await request(app).get("/api/v1/hotels/allhotel?page=2&limit=10");

    expect(res.status).toBe(200);
    expect(repo.findPage).toHaveBeenCalledWith(2, 10);
    expect(res.body.meta).toEqual({ page: 2, limit: 10, total: 45, totalPages: 5 });
  });

  it.each([
    ["a page below 1", "page=0"],
    ["a fractional page", "page=1.5"],
    ["a limit above the maximum", "limit=101"],
    ["a limit that is not a number", "limit=all"],
  ])("rejects %s", async (_case, query) => {
    const res = await request(app).get(`/api/v1/hotels/allhotel?${query}`);

    expect(res.status).toBe(400);
    expect(repo.findPage).not.toHaveBeenCalled();
  });
});

describe("GET /hotels/search", () => {
  it.each([
    ["a rating above 5", "minRating=6"],
    ["empty text", "q="],
    ["a limit above the maximum", "limit=101"],
  ])("rejects %s", async (_case, query) => {
    const res = await request(app).get(`/api/v1/hotels/search?${query}`);

    expect(res.status).toBe(400);
  });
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

  it("updates and clears listing details", async () => {
    const res = await request(app)
      .put("/api/v1/hotels/updateById/4")
      .send({ city: "Panaji", description: null });

    expect(res.status).toBe(200);
    expect(repo.update).toHaveBeenCalledWith(4, { city: "Panaji", description: null });
  });

  it("rejects an empty update with 400", async () => {
    const res = await request(app).put("/api/v1/hotels/updateById/4").send({});
    expect(res.status).toBe(400);
    expect(repo.update).not.toHaveBeenCalled();
  });
});

describe("POST /hotels (admin, through the gateway)", () => {
  const hotel = { name: "Sea View", address: "1 Beach Rd", location: "Goa" };

  const listing = {
    description: "Rooms facing the sea",
    city: "Panaji",
    country: "India",
    latitude: 15.4909,
    longitude: 73.8278,
    checkInTime: "14:00",
    checkOutTime: "11:00",
    amenities: ["wifi", "pool"],
    imageUrls: ["https://img.example.com/1.jpg"],
  };

  it("creates a hotel from the descriptive fields only, owned by the signed-in admin", async () => {
    const res = await request(app).post("/api/v1/hotels").set("X-User-ID", "7").send(hotel);

    expect(res.status).toBe(201);
    expect(repo.create).toHaveBeenCalledWith({ ...hotel, ownerId: 7 });
  });

  it("stores the listing details", async () => {
    const res = await request(app)
      .post("/api/v1/hotels")
      .set("X-User-ID", "7")
      .send({ ...hotel, ...listing });

    expect(res.status).toBe(201);
    expect(repo.create).toHaveBeenCalledWith({ ...hotel, ...listing, ownerId: 7 });
  });

  it.each([
    ["an owner in the body", { ownerId: 1 }],
    ["a latitude past the pole", { latitude: 91 }],
    ["a longitude out of range", { longitude: -181 }],
    ["a 12-hour check-in time", { checkInTime: "2pm" }],
    ["an hour past 23", { checkOutTime: "24:00" }],
    ["a plain-http image", { imageUrls: ["http://img.example.com/1.jpg"] }],
    ["a script url as image", { imageUrls: ["javascript:alert(1)"] }],
    ["too many images", { imageUrls: Array(21).fill("https://img.example.com/1.jpg") }],
  ])("rejects %s with 400", async (_case, extra) => {
    const res = await request(app)
      .post("/api/v1/hotels")
      .send({ ...hotel, ...extra });

    expect(res.status).toBe(400);
    expect(repo.create).not.toHaveBeenCalled();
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
