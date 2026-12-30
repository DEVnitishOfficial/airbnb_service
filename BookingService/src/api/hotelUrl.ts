import { serverConfig } from "../config";

/**
 * Rejects a HOTEL_SERVICE_URL that isn't a plain http(s) base URL, so a typo
 * stops the service at startup instead of failing every booking. Returns the
 * base without a trailing slash.
 */
export function assertServiceBaseUrl(name: string, raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} is not a valid URL: "${raw}"`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${name} must start with http:// or https://: "${raw}"`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} must be a plain base URL, without credentials, query or fragment`);
  }
  return raw.replace(/\/+$/, "");
}

/** Full URL of a HotelService endpoint, e.g. hotelUrl("/api/v1/rooms/release"). */
export function hotelUrl(path: string): string {
  return `${serverConfig.HOTEL_SERVICE_URL.replace(/\/+$/, "")}${path}`;
}
