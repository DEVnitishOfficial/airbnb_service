import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The real router, validators and controller run; only the service is replaced.
const service = vi.hoisted(() => ({
  createRoomCategoryService: vi.fn(async (data: object) => ({ id: 1, ...data })),
  getRoomCategoryByIdService: vi.fn(async (id: number) => ({ id })),
  getAllRoomCategoriesByHotelIdService: vi.fn(async () => [{ id: 1 }]),
  deleteRoomCategoryByIdService: vi.fn(async () => {}),
}));
vi.mock("../../services/roomCategory.service", () => service);
vi.mock("../../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));

import roomCategoryRouter from "./roomCategory.router";

const app = express();
app.use(express.json());
app.use("/api/v1/room-categories", roomCategoryRouter);

beforeEach(() => {
  vi.clearAllMocks();
});

const category = { hotelId: 4, roomType: "DELUXE", price: 120, roomCount: 3 };

describe("POST /room-categories", () => {
  it("creates a category", async () => {
    const res = await request(app).post("/api/v1/room-categories").send(category);

    expect(res.status).toBe(201);
    expect(service.createRoomCategoryService).toHaveBeenCalledWith(category);
  });

  it.each([
    ["an unknown room type", { roomType: "PENTHOUSE" }],
    ["a zero price", { price: 0 }],
    ["no rooms", { roomCount: 0 }],
    ["a fractional count", { roomCount: 1.5 }],
    ["an extra field", { id: 9 }],
  ])("rejects %s with 400", async (_case, extra) => {
    const res = await request(app)
      .post("/api/v1/room-categories")
      .send({ ...category, ...extra });

    expect(res.status).toBe(400);
    expect(service.createRoomCategoryService).not.toHaveBeenCalled();
  });
});

describe("reading and deleting", () => {
  it("lists a hotel's categories", async () => {
    const res = await request(app).get("/api/v1/room-categories/hotel/4");

    expect(res.status).toBe(200);
    expect(service.getAllRoomCategoriesByHotelIdService).toHaveBeenCalledWith(4);
  });

  it("gets and deletes one category", async () => {
    expect((await request(app).get("/api/v1/room-categories/5")).status).toBe(200);
    expect(service.getRoomCategoryByIdService).toHaveBeenCalledWith(5);
    expect((await request(app).delete("/api/v1/room-categories/5")).status).toBe(200);
    expect(service.deleteRoomCategoryByIdService).toHaveBeenCalledWith(5);
  });

  it.each(["abc", "0", "1.5", "99999999999"])("rejects the id %s with 400", async (id) => {
    expect((await request(app).get(`/api/v1/room-categories/${id}`)).status).toBe(400);
    expect((await request(app).delete(`/api/v1/room-categories/${id}`)).status).toBe(400);
    expect((await request(app).get(`/api/v1/room-categories/hotel/${id}`)).status).toBe(400);
    expect(service.getRoomCategoryByIdService).not.toHaveBeenCalled();
  });
});
