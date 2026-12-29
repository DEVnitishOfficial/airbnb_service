export type createHotelDto = {
  name: string;
  address: string;
  location: string;
};

export type updateHotelDto = {
  name?: string;
  address?: string;
  location?: string;
};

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
};
