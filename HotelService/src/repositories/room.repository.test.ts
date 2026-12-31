import { beforeEach, describe, expect, it, vi } from "vitest";
import { Op, UniqueConstraintError } from "sequelize";

// No database: the models and the transaction are replaced, so the tests check
// the queries the repository sends and how it reads the results.
const transaction = vi.hoisted(() => ({ id: "tx", LOCK: { UPDATE: "UPDATE" } }));
vi.mock("../db/models/sequelize", () => ({
  default: {
    transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(transaction)),
    literal: vi.fn((sql: string) => ({ literal: sql })),
  },
}));
vi.mock("../db/models/room", () => ({ default: { update: vi.fn() } }));
vi.mock("../db/models/roomBooking", () => ({
  default: { bulkCreate: vi.fn(), findAll: vi.fn(), destroy: vi.fn() },
}));

import Room from "../db/models/room";
import RoomBooking from "../db/models/roomBooking";
import RoomRepository from "./room.repository";

const repo = new RoomRepository();

beforeEach(() => {
  vi.mocked(Room.update).mockReset();
  vi.mocked(RoomBooking.bulkCreate).mockReset();
  vi.mocked(RoomBooking.findAll).mockReset();
  vi.mocked(RoomBooking.destroy).mockReset();
});

describe("updateBookingIdToRooms", () => {
  it("takes one room from each night that has one left, and records the holds", async () => {
    vi.mocked(Room.update).mockResolvedValue([2] as never);

    await expect(repo.updateBookingIdToRooms([1, 2], 11)).resolves.toEqual([2]);
    expect(Room.update).toHaveBeenCalledWith(
      { availableCount: { literal: "available_count - 1" } },
      {
        where: { id: { [Op.in]: [1, 2] }, availableCount: { [Op.gt]: 0 }, deletedAt: null },
        transaction,
      },
    );
    expect(RoomBooking.bulkCreate).toHaveBeenCalledWith(
      [
        { roomId: 1, bookingId: 11 },
        { roomId: 2, bookingId: 11 },
      ],
      { transaction },
    );
  });

  it("rejects with 409, rolling back, when any night is sold out", async () => {
    vi.mocked(Room.update).mockResolvedValue([1] as never);

    await expect(repo.updateBookingIdToRooms([1, 2], 11)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(RoomBooking.bulkCreate).not.toHaveBeenCalled();
  });

  it("rejects with 409 when the booking already holds the rooms", async () => {
    vi.mocked(Room.update).mockResolvedValue([1] as never);
    vi.mocked(RoomBooking.bulkCreate).mockRejectedValue(new UniqueConstraintError({ errors: [] }));

    await expect(repo.updateBookingIdToRooms([1], 11)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it("counts a repeated room id once", async () => {
    vi.mocked(Room.update).mockResolvedValue([1] as never);

    await expect(repo.updateBookingIdToRooms([1, 1], 11)).resolves.toEqual([1]);
    expect(RoomBooking.bulkCreate).toHaveBeenCalledWith([{ roomId: 1, bookingId: 11 }], {
      transaction,
    });
  });
});

describe("deleteBookingIdFromRooms", () => {
  it("gives back each night the booking holds, then drops the holds", async () => {
    vi.mocked(RoomBooking.findAll).mockResolvedValue([{ roomId: 1 }, { roomId: 2 }] as never);

    await expect(repo.deleteBookingIdFromRooms(11)).resolves.toEqual([2]);
    expect(RoomBooking.findAll).toHaveBeenCalledWith({
      where: { bookingId: 11 },
      lock: "UPDATE",
      transaction,
    });
    expect(Room.update).toHaveBeenCalledWith(
      { availableCount: { literal: "available_count + 1" } },
      { where: { id: { [Op.in]: [1, 2] } }, transaction },
    );
    expect(RoomBooking.destroy).toHaveBeenCalledWith({ where: { bookingId: 11 }, transaction });
  });

  it("changes nothing when the booking holds no rooms, so a repeated release is safe", async () => {
    vi.mocked(RoomBooking.findAll).mockResolvedValue([] as never);

    await expect(repo.deleteBookingIdFromRooms(11)).resolves.toEqual([0]);
    expect(Room.update).not.toHaveBeenCalled();
    expect(RoomBooking.destroy).not.toHaveBeenCalled();
  });
});

describe("bulkCreate", () => {
  it("skips a night the category already has instead of adding a second row", async () => {
    const bulkCreate = vi.fn();
    (Room as unknown as { bulkCreate: typeof bulkCreate }).bulkCreate = bulkCreate;

    await repo.bulkCreate([]);

    expect(bulkCreate).toHaveBeenCalledWith([], { ignoreDuplicates: true });
  });
});
