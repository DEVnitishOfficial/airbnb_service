import { z } from "zod";
import { RoomType } from "../db/models/roomCategory";

const id = z.coerce.number().int().positive().max(2147483647);

export const roomCategoryIdParamsSchema = z.object({ id });
export const hotelIdParamsSchema = z.object({ hotelId: id });

export const createRoomCategorySchema = z.strictObject({
  hotelId: z.number().int().positive(),
  roomType: z.enum(RoomType),
  price: z.number().int().positive(), // per night, in whole currency units
  roomCount: z.number().int().min(1).max(1000), // identical rooms of this type
});
