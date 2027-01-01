export type CreateBookingDTO = {
  userId: number;
  contactEmail: string | null; // from the gateway, never the body
  hotelId: number;
  // No bookingAmount: the service computes it from HotelService's prices
  totalGuests: number;
  checkInDate: Date;
  checkOutDate: Date;
  roomCategoryId: number;
};
