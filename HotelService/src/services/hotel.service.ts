import { createHotelDto, updateHotelDto, updateHotelRatingDto } from "../dto/hotel.dto";
import { HotelRepository } from "../repositories/hotel.repository";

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

export async function createHotelService(hotelData: createHotelDto) {
  const { name, address, location } = hotelData;
  const hotel = await hotelRepository.create({ name, address, location });
  return hotel;
}

export async function getHotelByIdService(id: number) {
  const hotel = await hotelRepository.findById(id);
  return hotel;
}

export async function getAllHotelService() {
  const hotels = await hotelRepository.findAll();
  return hotels;
}

export async function updateHotelService(id: number, hotelData: updateHotelDto) {
  const changes = pickDefined(hotelData, ["name", "address", "location"]);
  const updatedHotel = await hotelRepository.update(id, changes);
  return updatedHotel;
}

// The only way to change a hotel's rating: called by ReviewService through the
// internal rating route, which the gateway does not expose.
export async function updateHotelRatingService(id: number, ratingData: updateHotelRatingDto) {
  const { rating, ratingCount } = ratingData;
  return await hotelRepository.update(id, { rating, ratingCount });
}

export async function deleteHotelService(id: number) {
  const hotel = await hotelRepository.findById(id);
  await hotelRepository.delete({ id });
  return;
}
