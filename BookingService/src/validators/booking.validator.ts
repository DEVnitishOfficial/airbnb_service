import { z } from "zod";
import { countStayNights, MAX_STAY_NIGHTS } from "../utils/helpers/bookingAmount";

export const bookingSchema = z
  .object({
    // No userId: the booking's owner comes from the gateway's X-User-ID header
    hotelId: z.number({ message: "hotelId required" }),
    totalGuests: z
      .number({ message: "totalGuests required" })
      .min(1, { message: "totalGuests must be at least 1" }),
    checkInDate: z.string({ message: "checkInDate required" }),
    checkOutDate: z.string({ message: "checkOutDate required" }),
    roomCategoryId: z.number({ message: "roomCategoryId required" }),
  })
  .superRefine(({ checkInDate, checkOutDate }, ctx) => {
    // Same rules the service enforces, rejected here before any work is done
    const nights = countStayNights(checkInDate, checkOutDate);
    if (nights === null) {
      ctx.addIssue({ code: "custom", path: ["checkInDate"], message: "dates must be valid" });
    } else if (nights < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["checkOutDate"],
        message: "checkOutDate must be after checkInDate",
      });
    } else if (nights > MAX_STAY_NIGHTS) {
      ctx.addIssue({
        code: "custom",
        path: ["checkOutDate"],
        message: `a booking can cover at most ${MAX_STAY_NIGHTS} nights`,
      });
    }
  });
