import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import {
  createRoomCategoryService,
  deleteRoomCategoryByIdService,
  getAllRoomCategoriesByHotelIdService,
  getRoomCategoryByIdService,
} from "../services/roomCategory.service";

export async function createRoomCategoryHandler(req: Request, res: Response) {
  const roomCategory = await createRoomCategoryService(req.body);
  res.status(StatusCodes.CREATED).json({
    success: true,
    message: "Room category created successfully",
    data: roomCategory,
  });
}

export async function getRoomCategoryHandler(req: Request, res: Response) {
  const roomCategory = await getRoomCategoryByIdService(Number(req.params.id));
  res.status(StatusCodes.OK).json({
    success: true,
    message: "Room category fetched successfully",
    data: roomCategory,
  });
}

export async function getHotelRoomCategoriesHandler(req: Request, res: Response) {
  const roomCategories = await getAllRoomCategoriesByHotelIdService(Number(req.params.hotelId));
  res.status(StatusCodes.OK).json({
    success: true,
    message: "Room categories fetched successfully",
    data: roomCategories,
  });
}

export async function deleteRoomCategoryHandler(req: Request, res: Response) {
  await deleteRoomCategoryByIdService(Number(req.params.id));
  res.status(StatusCodes.OK).json({ success: true, message: "Room category deleted successfully" });
}
