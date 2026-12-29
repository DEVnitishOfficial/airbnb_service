import { beforeEach, describe, expect, it, vi } from "vitest";
import { Op } from "sequelize";

// No database: the model's update and the transaction are replaced, so the test
// checks the query the repository sends and how it reads the result.
const transaction = { id: "tx" };
vi.mock("../db/models/sequelize", () => ({
  default: { transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(transaction)) },
}));
vi.mock("../db/models/room", () => ({ default: { update: vi.fn() } }));

import Room from "../db/models/room";
import RoomRepository from "./room.repository";

const repo = new RoomRepository();

describe("updateBookingIdToRooms", () => {
  beforeEach(() => {
    vi.mocked(Room.update).mockReset();
  });

  it("assigns only rooms that are still free, inside the transaction", async () => {
    vi.mocked(Room.update).mockResolvedValue([2] as never);

    await expect(repo.updateBookingIdToRooms([1, 2], 11)).resolves.toEqual([2]);
    expect(Room.update).toHaveBeenCalledWith(
      { bookingId: 11 },
      { where: { id: { [Op.in]: [1, 2] }, bookingId: null }, transaction },
    );
  });

  it("rejects with 409, rolling back, when any room is already booked", async () => {
    vi.mocked(Room.update).mockResolvedValue([1] as never);

    await expect(repo.updateBookingIdToRooms([1, 2], 11)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it("counts a repeated room id once", async () => {
    vi.mocked(Room.update).mockResolvedValue([1] as never);

    await expect(repo.updateBookingIdToRooms([1, 1], 11)).resolves.toEqual([1]);
  });
});
