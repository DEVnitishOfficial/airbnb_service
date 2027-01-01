import "server-only";

import { cache } from "react";
import { z } from "zod";
import { gateway, type PageMeta } from "./gateway";
import { isApiError } from "./errors";
import {
  hotelSchema,
  hotelSummarySchema,
  reviewSchema,
  roomCategorySchema,
  roomNightSchema,
  type Hotel,
  type HotelSummary,
  type Review,
  type RoomCategory,
  type RoomNight,
} from "./schemas";

// Hotel data for pages. These reads are public: guests browse without an account.

export type HotelSearch = {
  q?: string;
  minRating?: number;
  page?: number;
  limit?: number;
};

export async function searchHotels(
  params: HotelSearch,
): Promise<{ hotels: HotelSummary[]; meta: PageMeta }> {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.minRating) query.set("minRating", String(params.minRating));
  query.set("page", String(params.page ?? 1));
  query.set("limit", String(params.limit ?? 12));

  const { data, meta } = await gateway(`/hotelService/api/v1/hotels/search?${query}`, {
    schema: z.array(hotelSummarySchema),
  });
  return {
    hotels: data,
    meta: meta ?? { page: 1, limit: data.length, total: data.length, totalPages: 1 },
  };
}

/** The hotel, or null when there is none with that id. Once per request. */
export const getHotel = cache(async (id: number): Promise<Hotel | null> => {
  try {
    const { data } = await gateway(`/hotelService/api/v1/hotels/id/${id}`, { schema: hotelSchema });
    return data;
  } catch (error) {
    if (isApiError(error) && error.code === "NOT_FOUND") return null;
    throw error;
  }
});

/** Once per request: the room list and the price card both need it. */
export const getRoomCategories = cache(async (hotelId: number): Promise<RoomCategory[]> => {
  try {
    const { data } = await gateway(`/hotelService/api/v1/room-categories/hotel/${hotelId}`, {
      schema: z.array(roomCategorySchema),
    });
    return data;
  } catch (error) {
    // A hotel without room types answers 404 here; that is an empty list
    if (isApiError(error) && error.code === "NOT_FOUND") return [];
    throw error;
  }
});

export async function getHotelReviews(hotelId: number): Promise<Review[]> {
  const { data } = await gateway(`/reviewService/reviews/hotel?hotelId=${hotelId}`, {
    schema: z.array(reviewSchema).nullable(),
  });
  return data ?? [];
}

export async function getAvailableNights(
  input: { roomCategoryId: number; checkInDate: string; checkOutDate: string },
  forwardedFor?: string | null,
): Promise<RoomNight[]> {
  const { data } = await gateway("/hotelService/api/v1/rooms/available", {
    method: "POST",
    body: input,
    schema: z.array(roomNightSchema),
    forwardedFor,
  });
  return data;
}
