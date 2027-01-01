import express from "express";
import {
  createHotelHandler,
  deleteHotelHandler,
  getAllHotelsHandler,
  getHotelByIdHandler,
  updateHotelHandler,
  updateHotelRatingHandler,
} from "../../controller/hotel.controller";
import {
  hotelRatingSchema,
  hotelSchema,
  listHotelsQuerySchema,
  searchHotelsQuerySchema,
  updateHotelSchema,
} from "../../validators/hotel.validator";
import { validateQueryParams, validateRequestBody } from "../../validators";
import { searchHotelHandler } from "../../controller/hotelSearch.controller";

const hotelRouter = express.Router();

hotelRouter.post("/", validateRequestBody(hotelSchema), createHotelHandler);
hotelRouter.get("/allhotel", validateQueryParams(listHotelsQuerySchema), getAllHotelsHandler);
hotelRouter.get("/id/:id", getHotelByIdHandler);
hotelRouter.put("/updateById/:id", validateRequestBody(updateHotelSchema), updateHotelHandler);

// Internal: ReviewService sets the rating it computed from reviews. The gateway
// does not list this route, and like every route it needs the internal token.
hotelRouter.put("/:id/rating", validateRequestBody(hotelRatingSchema), updateHotelRatingHandler);
hotelRouter.delete("/deleteById/:id", deleteHotelHandler);

hotelRouter.get("/search", validateQueryParams(searchHotelsQuerySchema), searchHotelHandler);

export default hotelRouter;
