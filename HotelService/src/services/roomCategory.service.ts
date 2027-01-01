import { CreateRoomCategoryDto } from "../dto/roomCategory.dto";
import { HotelRepository } from "../repositories/hotel.repository";
import RoomCategoryRepository from "../repositories/roomCategory.repository";

const roomCategoryRepository = new RoomCategoryRepository();
const hotelRepository = new HotelRepository();

export async function createRoomCategoryService(roomCategoryData: CreateRoomCategoryDto) {
  const { hotelId, roomType, price, roomCount } = roomCategoryData;
  // 404 for a missing or deleted hotel, checked under a lock with the insert
  return await roomCategoryRepository.createForLiveHotel({ hotelId, roomType, price, roomCount });
}

export async function getRoomCategoryByIdService(id: number) {
  return await roomCategoryRepository.findById(id);
}

export async function getAllRoomCategoriesByHotelIdService(hotelId: number) {
  await hotelRepository.findById(hotelId); // 404 for a missing or deleted hotel
  return await roomCategoryRepository.findAllByHotelId(hotelId);
}

// Soft delete: see RoomCategoryRepository.softDeleteById
export async function deleteRoomCategoryByIdService(id: number) {
  await roomCategoryRepository.softDeleteById(id);
}
