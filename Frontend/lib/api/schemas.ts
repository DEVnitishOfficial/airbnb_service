import { z } from "zod";

// Response shapes, validated where data enters the app. The services send
// MySQL DECIMAL columns as strings ("4.50"), so numbers are read from either.

const num = z.union([z.number(), z.string().trim().min(1)]).pipe(z.coerce.number());
const id = num.pipe(z.number().int().positive());

export const userSchema = z.object({
  id,
  username: z.string(),
  email: z.string(),
});
export type User = z.infer<typeof userSchema>;

/** A search or list result: the fields the hotel cards show */
export const hotelSummarySchema = z.object({
  id,
  name: z.string(),
  address: z.string(),
  location: z.string(),
  rating: num.nullish(),
});
export type HotelSummary = z.infer<typeof hotelSummarySchema>;

export const hotelSchema = hotelSummarySchema.extend({
  ratingCount: num.nullish(),
  description: z.string().nullish(),
  city: z.string().nullish(),
  country: z.string().nullish(),
  latitude: num.nullish(),
  longitude: num.nullish(),
  checkInTime: z.string().nullish(),
  checkOutTime: z.string().nullish(),
  amenities: z.array(z.string()).nullish(),
  imageUrls: z.array(z.string()).nullish(),
});
export type Hotel = z.infer<typeof hotelSchema>;

export const ROOM_TYPES = ["SINGLE", "DOUBLE", "FAMILY", "DELUXE", "SUITE"] as const;

export const roomCategorySchema = z.object({
  id,
  hotelId: id,
  roomType: z.enum(ROOM_TYPES),
  /** Per night, whole currency units */
  price: num,
  roomCount: num,
});
export type RoomCategory = z.infer<typeof roomCategorySchema>;

/** One night of a room type's inventory */
export const roomNightSchema = z.object({
  id,
  dateOfAvailability: z.string(),
  /** Whole currency units */
  price: num,
  availableCount: num,
});
export type RoomNight = z.infer<typeof roomNightSchema>;

export const reviewSchema = z.object({
  userId: id,
  username: z.string().catch(""),
  comment: z.string(),
  rating: num,
  hotelId: id,
});
export type Review = z.infer<typeof reviewSchema>;

export const BOOKING_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "CANCELLED",
  "COMPLETED",
  "CHECKED_IN",
  "CHECKED_OUT",
  "EXPIRED",
  "FAILED",
  "REFUNDED",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** A new hold: what reserving a room answers */
export const heldBookingSchema = z.object({
  bookingId: id,
  bookingAmount: num,
  expiresAt: z.string().nullable(),
});

export const PAYMENT_STATUSES = [
  "PENDING",
  "SUCCEEDED",
  "CANCELED",
  "REFUND_PENDING",
  "REFUNDED",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** A booking's card payment */
export const paymentSchema = z.object({
  status: z.enum(PAYMENT_STATUSES),
  /** Minor units */
  amount: num,
  currency: z.string(),
});
export type Payment = z.infer<typeof paymentSchema>;

/** Starting a card payment: a client secret for Stripe.js, or already paid */
export const paymentStartSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("open"),
    clientSecret: z.string().min(1),
    amount: num,
    currency: z.string(),
  }),
  z.object({ status: z.literal("paid") }),
]);
export type PaymentStart = z.infer<typeof paymentStartSchema>;

/** One of the guest's bookings (a trip) */
export const tripSchema = z.object({
  id,
  hotelId: id,
  roomCategoryId: id,
  checkInDate: z.string(),
  checkOutDate: z.string(),
  totalGuests: num,
  /** Minor units */
  bookingAmount: num,
  status: z.enum(BOOKING_STATUSES),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
  /** The card payment, when it is paid by card */
  payment: paymentSchema.nullish().transform((v) => v ?? null),
  /** Only on a live hold: what confirming it takes. Never sent to the browser. */
  idempotencyKey: z.string().optional(),
});
export type Trip = z.infer<typeof tripSchema>;
