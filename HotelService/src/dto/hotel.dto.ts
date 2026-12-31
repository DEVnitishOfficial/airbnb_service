import { z } from "zod";
import { hotelSchema, updateHotelSchema } from "../validators/hotel.validator";

// The shapes the routes accept, from the validators so they cannot drift apart
export type createHotelDto = z.infer<typeof hotelSchema>;
export type updateHotelDto = z.infer<typeof updateHotelSchema>;

// Written only by ReviewService, from the reviews it has aggregated
export type updateHotelRatingDto = {
  rating: number;
  ratingCount: number;
};

export type HotelRecord = {
  id: number;
  name: string;
  address: string;
  location: string;
  // DECIMAL: Sequelize returns it as a string
  rating?: number | string | null;
};
