import { beforeEach, describe, expect, it, vi } from "vitest";
import { Op } from "sequelize";

// No database: the models and the transaction are replaced, so the tests check
// what the repository asks the database to do.
const transaction = vi.hoisted(() => ({ id: "tx" }));
vi.mock("../db/models/sequelize", () => ({
  default: { transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(transaction)) },
}));
vi.mock("../db/models/hotel", () => ({
  default: { destroy: vi.fn(), findAndCountAll: vi.fn(async () => ({ rows: [], count: 0 })) },
}));
vi.mock("../db/models/roomCategory", () => ({ default: { destroy: vi.fn() } }));
vi.mock("../db/models/room", () => ({ default: { update: vi.fn() } }));
vi.mock("../config/logger.config", () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), log: vi.fn() },
  errorField: (e: unknown) => ({ error: String(e) }),
}));

import Hotel from "../db/models/hotel";
import Room from "../db/models/room";
import RoomCategory from "../db/models/roomCategory";
import { NotFoundError } from "../utils/errors/app.error";
import { HotelRepository } from "./hotel.repository";

const repo = new HotelRepository();

beforeEach(() => {
  vi.mocked(Hotel.destroy).mockReset();
  vi.mocked(RoomCategory.destroy).mockReset();
  vi.mocked(Room.update).mockReset();
});

describe("softDeleteHotelById", () => {
  it("retires the hotel, its room categories and its room nights in one transaction", async () => {
    vi.mocked(Hotel.destroy).mockResolvedValue(1);

    await repo.softDeleteHotelById(4);

    expect(Hotel.destroy).toHaveBeenCalledWith({ where: { id: 4 }, transaction });
    expect(RoomCategory.destroy).toHaveBeenCalledWith({ where: { hotelId: 4 }, transaction });
    expect(Room.update).toHaveBeenCalledWith(
      { deletedAt: expect.any(Date) },
      { where: { hotelId: 4, deletedAt: { [Op.is]: null } }, transaction },
    );
  });

  it("is a 404 for a hotel that does not exist or is already deleted, and touches no rooms", async () => {
    vi.mocked(Hotel.destroy).mockResolvedValue(0);

    await expect(repo.softDeleteHotelById(4)).rejects.toBeInstanceOf(NotFoundError);
    expect(RoomCategory.destroy).not.toHaveBeenCalled();
    expect(Room.update).not.toHaveBeenCalled();
  });
});

describe("search (SEARCH_ENGINE=mysql)", () => {
  it("matches the text in the name or address, filters, and pages", async () => {
    await repo.search({ q: "sea", location: "goa", minRating: 4, page: 3, limit: 10 });

    expect(Hotel.findAndCountAll).toHaveBeenCalledWith({
      where: {
        [Op.and]: [
          { [Op.or]: [{ name: { [Op.like]: "%sea%" } }, { address: { [Op.like]: "%sea%" } }] },
          { location: { [Op.like]: "%goa%" } },
          { rating: { [Op.gte]: 4 } },
        ],
      },
      order: [
        ["rating", "DESC"],
        ["id", "ASC"],
      ],
      limit: 10,
      offset: 20,
    });
  });

  it("takes LIKE wildcards in the text literally", async () => {
    await repo.search({ location: "50%_off\\", page: 1, limit: 20 });

    expect(Hotel.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { [Op.and]: [{ location: { [Op.like]: "%50\\%\\_off\\\\%" } }] },
      }),
    );
  });
});
