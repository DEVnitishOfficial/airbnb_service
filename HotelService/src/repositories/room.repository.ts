import { CreationAttributes } from "sequelize";
import Hotel from "../db/models/hotel";
import Room from "../db/models/room";
import RoomCategory from "../db/models/roomCategory";
import RoomBooking from "../db/models/roomBooking";
import BaseRepository from "./base.repository";
import { Op, UniqueConstraintError } from "sequelize";
import sequelize from "../db/models/sequelize";
import { ConflictError } from "../utils/errors/app.error";

class RoomRepository extends BaseRepository<Room> {
  constructor() {
    super(Room);
  }

  async findRoomCategoryByIdAndDate(roomCategoryId: number, currentDate: Date) {
    return await this.model.findOne({
      where: {
        roomCategoryId,
        dateOfAvailability: currentDate,
        deletedAt: null,
      },
    });
  }

  async findRoomsByCategoryAndDateRange(roomCategoryId: number, startDate: Date, endDate: Date) {
    return await this.model.findAll({
      where: {
        roomCategoryId,
        dateOfAvailability: {
          [Op.between]: [startDate, endDate],
        },
        deletedAt: null,
      },
    });
  }

  /**
   * Inserts inventory rows for a category, if it and its hotel are still live.
   * Resolves false, inserting nothing, when either has been deleted.
   *
   * The check and the insert share a transaction, and the check takes shared
   * locks on the hotel and category rows. Deleting a hotel or category updates
   * those rows, so it waits for this insert to commit, or this check waits for
   * the delete and then sees it. Without the locks a job that read a live
   * category could insert nights after the delete, and guests could book them.
   * Locks are taken hotel first, as the hotel delete does, so they cannot deadlock.
   *
   * Any date the category already has is skipped: the unique
   * (room_category_id, date_of_availability) key turns a second row for a
   * night, e.g. from two overlapping jobs, into a no-op instead of doubling
   * that night's rooms.
   */
  async createForLiveCategory(
    hotelId: number,
    roomCategoryId: number,
    rooms: CreationAttributes<Room>[],
  ): Promise<boolean> {
    return await sequelize.transaction(async (transaction) => {
      // Both models are paranoid: a deleted row is not found
      const hotel = await Hotel.findOne({
        where: { id: hotelId },
        lock: transaction.LOCK.SHARE,
        transaction,
      });
      const category =
        hotel &&
        (await RoomCategory.findOne({
          where: { id: roomCategoryId, hotelId },
          lock: transaction.LOCK.SHARE,
          transaction,
        }));
      if (!category) {
        return false;
      }
      await this.model.bulkCreate(rooms, { ignoreDuplicates: true, transaction });
      return true;
    });
  }

  async findLatestDatesForAllCategories(): Promise<
    Array<{ roomCategoryId: number; latestDate: Date }>
  > {
    const results = await this.model.findAll({
      where: {
        deletedAt: null,
      },
      attributes: [
        "roomCategoryId",
        [
          this.model.sequelize!.fn("MAX", this.model.sequelize!.col("date_of_availability")),
          "latestDate",
        ],
      ], // raw sql --->> SELECT roomCategoryId, MAX(date_of_availability) AS latestDate

      group: ["roomCategoryId"],
      raw: true,
    });
    return results.map((result: any) => ({
      roomCategoryId: result.roomCategoryId,
      latestDate: new Date(result.latestDate),
    }));
  }

  async findByRoomCategoryIdAndDateRange(
    roomCategoryId: number,
    checkInDate: Date,
    checkOutDate: Date,
  ) {
    return await this.model.findAll({
      where: {
        roomCategoryId,
        availableCount: { [Op.gt]: 0 },
        deletedAt: null,
        dateOfAvailability: {
          [Op.between]: [checkInDate, checkOutDate],
        },
      },
    });
  }

  /**
   * Takes one room from each night's inventory for the booking, all together or
   * not at all. The decrement only matches rows with a room left, so it cannot
   * oversell: when any night is sold out the count comes up short and the
   * transaction rolls back. The hold rows are what a release gives back; their
   * unique (booking, room) key stops a booking from holding a night twice.
   */
  async updateBookingIdToRooms(roomIds: number[], bookingId: number) {
    const ids = [...new Set(roomIds)];
    return await sequelize.transaction(async (transaction) => {
      const [affected] = await this.model.update(
        { availableCount: sequelize.literal("available_count - 1") },
        {
          where: {
            id: { [Op.in]: ids },
            availableCount: { [Op.gt]: 0 },
            deletedAt: null,
          },
          transaction,
        },
      );
      if (affected !== ids.length) {
        throw new ConflictError("One or more nights are sold out");
      }
      try {
        await RoomBooking.bulkCreate(
          ids.map((roomId) => ({ roomId, bookingId })),
          { transaction },
        );
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          throw new ConflictError("This booking already holds these rooms");
        }
        throw error;
      }
      return [affected];
    });
  }

  /**
   * Gives back every night the booking holds. The holds are locked first, so of
   * two releases at once the second waits, then finds none: a repeated release
   * (the expiry cron retries) never frees a room twice.
   */
  async deleteBookingIdFromRooms(bookingId: number) {
    return await sequelize.transaction(async (transaction) => {
      const holds = await RoomBooking.findAll({
        where: { bookingId },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (holds.length === 0) {
        return [0];
      }
      await this.model.update(
        { availableCount: sequelize.literal("available_count + 1") },
        { where: { id: { [Op.in]: holds.map((h) => h.roomId) } }, transaction },
      );
      await RoomBooking.destroy({ where: { bookingId }, transaction });
      return [holds.length];
    });
  }
}

export default RoomRepository;
