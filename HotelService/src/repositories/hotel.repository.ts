// Repository layer is just a layer that is used to interact with the database. It makes code more consistent,robust,extensiable, maintainable and predictable.

import logger from "../config/logger.config";
import Hotel from "../db/models/hotel";
import { Op, WhereOptions } from "sequelize";
import Room from "../db/models/room";
import RoomCategory from "../db/models/roomCategory";
import sequelize from "../db/models/sequelize";
import { NotFoundError } from "../utils/errors/app.error";
import BaseRepository from "./base.repository";

// The user's text matches literally: % and _ (LIKE wildcards) and \ are escaped
function likePattern(text: string) {
  return `%${text.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
}

export class HotelRepository extends BaseRepository<Hotel> {
  // here we are passing Hotel in the BaseRepository class as a generic type T, so that we can use the methods of BaseRepository class on Hotel model
  // HotelRepository is a child class of BaseRepository, so it can access the methods of BaseRepository class
  // BaseRepository is a generic class, so we can pass any model to it, here
  constructor() {
    super(Hotel); // Pass the Hotel model to the BaseRepository constructor
  }

  async getAllHotel() {
    // here if you want to override the parent class method, you can do that by using the same method name in the child class
    // and if you want to any new methods in the child class, that are not in the
    const hotels = await this.model.findAll({
      where: {
        deletedAt: null, // this will fetch all the hotels which are not soft deleted
      },
    });
    if (!hotels) {
      logger.error(`Hotels not found`);
      throw new NotFoundError(`Hotels not found`);
    }
    logger.info(`Hotels found : ${hotels.length}`);
    return hotels;
  }

  /**
   * Soft-deletes the hotel with its room categories and room nights, together.
   * The rows stay, so bookings and reviews that point at them keep working, and
   * a cancelled booking still gives its nights back; but the hotel is no longer
   * listed, found, updated or offered for booking.
   */
  async softDeleteHotelById(id: number): Promise<void> {
    await sequelize.transaction(async (transaction) => {
      const deleted = await this.model.destroy({ where: { id }, transaction });
      if (!deleted) {
        throw new NotFoundError(`Hotel with id ${id} not found`);
      }
      await RoomCategory.destroy({ where: { hotelId: id }, transaction });
      // Room is not paranoid: its queries filter on deleted_at themselves
      await Room.update(
        { deletedAt: new Date() },
        { where: { hotelId: id, deletedAt: { [Op.is]: null } }, transaction },
      );
    });
    logger.info(`Hotel soft deleted with its rooms: ${id}`);
  }

  /** One page of live hotels, oldest first so pages do not shift, and the total. */
  async findPage(page: number, limit: number) {
    const { rows, count } = await this.model.findAndCountAll({
      order: [["id", "ASC"]],
      limit,
      offset: (page - 1) * limit,
    });
    return { hotels: rows, total: count };
  }

  /**
   * Search for SEARCH_ENGINE=mysql: q is a substring of the name or address,
   * location a substring of the location; best rated first.
   */
  async search(params: {
    q?: string;
    location?: string;
    minRating?: number;
    page: number;
    limit: number;
  }) {
    const { q, location, minRating, page, limit } = params;
    const where: WhereOptions<Hotel>[] = [];
    if (q) {
      const pattern = likePattern(q);
      where.push({
        [Op.or]: [{ name: { [Op.like]: pattern } }, { address: { [Op.like]: pattern } }],
      });
    }
    if (location) {
      where.push({ location: { [Op.like]: likePattern(location) } });
    }
    if (minRating !== undefined) {
      where.push({ rating: { [Op.gte]: minRating } });
    }
    return await this.model.findAndCountAll({
      where: { [Op.and]: where },
      // MySQL sorts NULL last when descending: unrated hotels come after rated ones
      order: [
        ["rating", "DESC"],
        ["id", "ASC"],
      ],
      limit,
      offset: (page - 1) * limit,
    });
  }

  async getHotelById(hotelId: number) {
    logger.debug("fetching hotel with rooms info", { hotelId });
    const hotel = await this.model.findOne({
      where: { id: hotelId, deletedAt: null },
    });

    return hotel;
  }
}
