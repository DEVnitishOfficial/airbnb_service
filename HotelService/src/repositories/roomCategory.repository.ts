import { CreationAttributes, Op } from "sequelize";
import Hotel from "../db/models/hotel";
import Room from "../db/models/room";
import RoomCategory from "../db/models/roomCategory";
import sequelize from "../db/models/sequelize";
import { NotFoundError } from "../utils/errors/app.error";
import BaseRepository from "./base.repository";

class RoomCategoryRepository extends BaseRepository<RoomCategory> {
  constructor() {
    super(RoomCategory);
  }

  /**
   * Creates a category under a live hotel; 404 when the hotel is missing or
   * deleted. The hotel check takes a shared lock in the insert's transaction,
   * so a concurrent hotel delete (which updates that row) waits for the insert
   * and then deletes the new category with the rest, or the check waits for
   * the delete and sees it. Either way no live category is left on a deleted hotel.
   */
  async createForLiveHotel(data: CreationAttributes<RoomCategory>): Promise<RoomCategory> {
    return await sequelize.transaction(async (transaction) => {
      // Hotel is paranoid: a deleted hotel is not found
      const hotel = await Hotel.findOne({
        where: { id: data.hotelId },
        lock: transaction.LOCK.SHARE,
        transaction,
      });
      if (!hotel) {
        throw new NotFoundError(`Hotel with id ${data.hotelId} not found`);
      }
      return await this.model.create(data, { transaction });
    });
  }

  /** The hotel's live room categories; an empty list when it has none. */
  async findAllByHotelId(hotelId: number): Promise<RoomCategory[]> {
    // The model is paranoid: deleted categories are left out
    return await this.model.findAll({ where: { hotelId }, order: [["id", "ASC"]] });
  }

  /**
   * Soft-deletes the category with its room nights, together, so they are no
   * longer offered or extended. Existing bookings keep their holds, and a
   * cancelled booking still gives its nights back.
   */
  async softDeleteById(id: number): Promise<void> {
    await sequelize.transaction(async (transaction) => {
      const deleted = await this.model.destroy({ where: { id }, transaction });
      if (!deleted) {
        throw new NotFoundError(`Room category with id ${id} not found`);
      }
      await Room.update(
        { deletedAt: new Date() },
        { where: { roomCategoryId: id, deletedAt: { [Op.is]: null } }, transaction },
      );
    });
  }
}

export default RoomCategoryRepository;
