export type CreateBookingDTO = {
  userId: number;
  hotelId: number;
  // No bookingAmount: the service computes it from HotelService's prices
  totalGuests: number;
  checkInDate: Date;
  checkOutDate: Date;
  roomCategoryId: number;
};
