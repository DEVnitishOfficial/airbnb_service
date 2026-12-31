import { createHotelDto, updateHotelDto, updateHotelRatingDto } from "../dto/hotel.dto";
import { HotelRepository } from "../repositories/hotel.repository";
import { HOTEL_FIELDS } from "../validators/hotel.validator";

const hotelRepository = new HotelRepository();

// Copies only the named fields. The route validates the body too, but whatever
// reaches here, no other column (rating, id, deletedAt...) can be written.
function pickDefined<T extends object, K extends keyof T>(data: T, keys: K[]): Pick<T, K> {
  const picked = {} as Pick<T, K>;
  for (const key of keys) {
    if (data[key] !== undefined) {
      picked[key] = data[key];
    }
  }
  return picked;
}

// ownerId: the gateway user who created it (from X-User-ID), never the body
export async function createHotelService(hotelData: createHotelDto, ownerId: number | null) {
  const fields = pickDefined(hotelData, [...HOTEL_FIELDS]);
  const hotel = await hotelRepository.create({ ...fields, ownerId });
  return hotel;
}

export async function getHotelByIdService(id: number) {
  const hotel = await hotelRepository.findById(id);
  return hotel;
}

export async function getAllHotelService(page: number, limit: number) {
  const { hotels, total } = await hotelRepository.findPage(page, limit);
  return { hotels, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function updateHotelService(id: number, hotelData: updateHotelDto) {
  const changes = pickDefined(hotelData, [...HOTEL_FIELDS]);
  const updatedHotel = await hotelRepository.update(id, changes);
  return updatedHotel;
}

// The only way to change a hotel's rating: called by ReviewService through the
// internal rating route, which the gateway does not expose.
export async function updateHotelRatingService(id: number, ratingData: updateHotelRatingDto) {
  const { rating, ratingCount } = ratingData;
  return await hotelRepository.update(id, { rating, ratingCount });
}

// Soft delete: see HotelRepository.softDeleteHotelById
export async function deleteHotelService(id: number) {
  await hotelRepository.softDeleteHotelById(id);
}
