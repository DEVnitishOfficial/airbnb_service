import { Op } from "sequelize";
import Room from "../db/models/room";
import RoomCategory from "../db/models/roomCategory";
import sequelize from "../db/models/sequelize";
import { NotFoundError } from "../utils/errors/app.error";
import BaseRepository from "./base.repository";

class RoomCategoryRepository extends BaseRepository<RoomCategory> {
  constructor() {
    super(RoomCategory);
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
