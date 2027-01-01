import { NextFunction, Request, Response } from "express";
import {
  createHotelService,
  deleteHotelService,
  getAllHotelService,
  getHotelByIdService,
  updateHotelRatingService,
  updateHotelService,
} from "../services/hotel.service";
import { StatusCodes } from "http-status-codes";
import { listHotelsQuerySchema } from "../validators/hotel.validator";
import {
  addHotelIndexInESJobToQueue,
  deleteHotelIndexInESJobToQueue,
} from "../producers/hotelIndex.producer";

export async function createHotelHandler(req: Request, res: Response, next: NextFunction) {
  // The gateway sets X-User-ID to the signed-in admin; the body cannot name an owner
  const userId = Number(req.get("X-User-ID"));
  const ownerId = Number.isSafeInteger(userId) && userId > 0 ? userId : null;
  const hotelResponse = await createHotelService(req.body, ownerId);

  // Enqueue a job to index the newly created hotel in Elasticsearch
  await addHotelIndexInESJobToQueue(hotelResponse.id);

  // Send a success response with the created hotel data
  res.status(StatusCodes.CREATED).json({
    success: true,
    message: "Hotel created successfully",
    data: hotelResponse,
  });
}

export async function getHotelByIdHandler(req: Request, res: Response, next: NextFunction) {
  // Call the service layer to get a hotel by ID
  const hotelResponse = await getHotelByIdService(Number(req.params.id));
  // Send a success response with the hotel data
  res.status(StatusCodes.OK).json({
    success: true,
    message: "Hotel fetched successfully",
    data: hotelResponse,
  });
}

export async function getAllHotelsHandler(req: Request, res: Response, next: NextFunction) {
  // Already validated by the route; parsed again for the numbers and defaults
  const { page, limit } = listHotelsQuerySchema.parse(req.query);
  const { hotels, meta } = await getAllHotelService(page, limit);
  res.status(StatusCodes.OK).json({
    success: true,
    message: "Hotels fetched successfully",
    data: hotels,
    meta,
  });
}

export async function updateHotelHandler(req: Request, res: Response, next: NextFunction) {
  // Call the service layer to update a hotel
  const updateHotelResponse = await updateHotelService(Number(req.params.id), req.body);

  // Enqueue a job to update the hotel in Elasticsearch
  await addHotelIndexInESJobToQueue(Number(req.params.id));

  // Send a success response with the updated hotel data
  res.status(StatusCodes.OK).json({
    success: true,
    message: "Hotel updated successfully",
    data: updateHotelResponse,
  });
}

export async function updateHotelRatingHandler(req: Request, res: Response) {
  const hotel = await updateHotelRatingService(Number(req.params.id), req.body);
  // The search index filters on the rating, so it must see the new one
  await addHotelIndexInESJobToQueue(Number(req.params.id));
  res.status(StatusCodes.OK).json({
    success: true,
    message: "Hotel rating updated successfully",
    data: hotel,
  });
}

export async function deleteHotelHandler(req: Request, res: Response, next: NextFunction) {
  // Call the service layer to delete a hotel
  await deleteHotelService(Number(req.params.id));

  // Enqueue a job to delete the hotel from Elasticsearch
  await deleteHotelIndexInESJobToQueue(Number(req.params.id));

  // Send a success response indicating the hotel was deleted
  res.status(StatusCodes.OK).json({
    success: true,
    message: "Hotel deleted successfully",
  });
}
