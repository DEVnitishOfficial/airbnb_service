import { serverConfig } from "../config";
import { INTERNAL_TOKEN_HEADER } from "../middlewares/internalToken.middleware";

// Sent on every call to another service: HotelService rejects requests without it.
export function internalHeaders() {
  return { [INTERNAL_TOKEN_HEADER]: serverConfig.INTERNAL_SERVICE_TOKEN };
}
