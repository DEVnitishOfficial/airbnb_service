import { serverConfig } from "../config";
import { CORRELATION_HEADER } from "../middlewares/correlation.middleware";
import { INTERNAL_TOKEN_HEADER } from "../middlewares/internalToken.middleware";
import { getCorrelationId } from "../utils/helpers/request.helpers";

// Sent on every call to another service: HotelService rejects requests without
// the token, and the correlation id ties its log lines to this request's.
export function internalHeaders(): Record<string, string> {
  const correlationId = getCorrelationId();
  return {
    [INTERNAL_TOKEN_HEADER]: serverConfig.INTERNAL_SERVICE_TOKEN,
    ...(correlationId ? { [CORRELATION_HEADER]: correlationId } : {}),
  };
}
