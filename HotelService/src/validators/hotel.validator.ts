import { z } from "zod";

// The fields an admin may set. rating and ratingCount are not among them: they
// are derived from guest reviews, and only ReviewService writes them, through
// the internal rating route.
const hotelFields = {
  name: z.string().min(1),
  address: z.string().min(1),
  location: z.string().min(1),
};

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "use HH:MM, 24-hour" });

// Listing details: optional on create, and each can be cleared with null
const listingFields = {
  description: z.string().trim().max(5000).nullable(),
  city: z.string().trim().min(1).max(100).nullable(),
  country: z.string().trim().min(1).max(100).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  checkInTime: time.nullable(),
  checkOutTime: time.nullable(),
  amenities: z.array(z.string().trim().min(1).max(50)).max(50).nullable(),
  // https only: the pages that show them are served over https
  imageUrls: z
    .array(z.url({ protocol: /^https$/ }).max(2000))
    .max(20)
    .nullable(),
};

export const HOTEL_FIELDS = [
  "name",
  "address",
  "location",
  ...(Object.keys(listingFields) as (keyof typeof listingFields)[]),
] as const;

// Strict objects: any other key (rating, ratingCount, id, deletedAt...) is a
// 400, not silently stored.
export const hotelSchema = z.strictObject({
  ...hotelFields,
  ...z.object(listingFields).partial().shape,
});

export const updateHotelSchema = z
  .strictObject({ ...hotelFields, ...listingFields })
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: "provide at least one field to change",
  });

export const MAX_PAGE_SIZE = 100;

// Query of the hotel list: ?page=1&limit=20. Query values arrive as strings.
export const listHotelsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});

// Query of hotel search: ?q=sea&location=goa&minRating=4&page=1&limit=20
export const searchHotelsQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  location: z.string().trim().min(1).max(100).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});

// Body of the internal rating route that ReviewService calls
export const hotelRatingSchema = z.strictObject({
  rating: z.number().min(0).max(5),
  ratingCount: z.number().int().min(0),
});
