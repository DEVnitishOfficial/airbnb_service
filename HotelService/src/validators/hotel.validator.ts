import { z } from "zod";

// The fields an admin may set. rating and ratingCount are not among them: they
// are derived from guest reviews, and only ReviewService writes them, through
// the internal rating route.
const hotelFields = {
  name: z.string().min(1),
  address: z.string().min(1),
  location: z.string().min(1),
};

// Strict objects: any other key (rating, ratingCount, id, deletedAt...) is a
// 400, not silently stored.
export const hotelSchema = z.strictObject(hotelFields);

export const updateHotelSchema = z
  .strictObject(hotelFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: "provide at least one of name, address or location",
  });

// Body of the internal rating route that ReviewService calls
export const hotelRatingSchema = z.strictObject({
  rating: z.number().min(0).max(5),
  ratingCount: z.number().int().min(0),
});
