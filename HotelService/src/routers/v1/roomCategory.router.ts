import express from "express";
import {
  createRoomCategoryHandler,
  deleteRoomCategoryHandler,
  getHotelRoomCategoriesHandler,
  getRoomCategoryHandler,
} from "../../controller/roomCategory.controller";
import { validatePathParams, validateRequestBody } from "../../validators";
import {
  createRoomCategorySchema,
  hotelIdParamsSchema,
  roomCategoryIdParamsSchema,
} from "../../validators/roomCategory.validator";

// Who may call which route is decided by the gateway (creating and deleting are
// admin only); this service only checks the internal token.
const roomCategoryRouter = express.Router();

roomCategoryRouter.post(
  "/",
  validateRequestBody(createRoomCategorySchema),
  createRoomCategoryHandler,
);
roomCategoryRouter.get(
  "/hotel/:hotelId",
  validatePathParams(hotelIdParamsSchema),
  getHotelRoomCategoriesHandler,
);
roomCategoryRouter.get(
  "/:id",
  validatePathParams(roomCategoryIdParamsSchema),
  getRoomCategoryHandler,
);
roomCategoryRouter.delete(
  "/:id",
  validatePathParams(roomCategoryIdParamsSchema),
  deleteRoomCategoryHandler,
);

export default roomCategoryRouter;
