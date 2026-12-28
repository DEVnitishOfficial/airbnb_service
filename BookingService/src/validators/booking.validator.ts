import { z } from "zod";

export const bookingSchema = z.object({
  // No userId: the booking's owner comes from the gateway's X-User-ID header
  hotelId: z.number({ message: "hotelId required" }),
  totalGuests: z
    .number({ message: "totalGuests required" })
    .min(1, { message: "totalGuests must be at least 1" }),
  bookingAmount: z
    .number({ message: "bookingAmount required" })
    .min(1, { message: "bookingAmount must be at least 1" }),
  checkInDate: z.string({ message: "checkInDate required" }),
  checkOutDate: z.string({ message: "checkOutDate required" }),
  roomCategoryId: z.number({ message: "roomCategoryId required" }),
});
