// controller/hotelSearch.controller.ts
import { Request, Response, NextFunction } from "express";
import { StatusCodes } from "http-status-codes";
import { SearchService } from "../services/search.service";
import { searchHotelsQuerySchema } from "../validators/hotel.validator";

export async function searchHotelHandler(req: Request, res: Response, next: NextFunction) {
  // Already validated by the route; parsed again for the numbers and defaults
  const params = searchHotelsQuerySchema.parse(req.query);
  const { hotels, meta } = await new SearchService().searchHotels(params);

  res.status(StatusCodes.OK).json({
    success: true,
    message: "Hotels fetched successfully",
    data: hotels,
    meta,
  });
}
