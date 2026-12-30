import { serverConfig } from "../config";

/**
 * Set to true to allow http:// to hosts other than localhost. Calls to other
 * services carry the internal token, so only set it where the network between
 * services is private and trusted (for example a Docker network on one host).
 */
export const ALLOW_PLAINTEXT_ENV = "ALLOW_PLAINTEXT_SERVICE_URLS";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isLoopback(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase()) || /^127\.\d+\.\d+\.\d+$/.test(hostname);
}

/**
 * Rejects a service URL this service can't safely call, so a mistake stops it
 * at startup instead of failing every booking. Accepts only scheme://host[:port]
 * (one trailing slash is dropped): the code appends each endpoint's full path,
 * so a path here would be doubled. Returns the origin.
 */
export function assertServiceBaseUrl(
  name: string,
  raw: string,
  allowPlaintext: boolean = process.env[ALLOW_PLAINTEXT_ENV] === "true",
): string {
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
    throw new Error(`${name} must be a plain base URL, without userinfo, query or fragment`);
  }
  if (url.pathname !== "/") {
    throw new Error(
      `${name} must not have a path (got "${url.pathname}"): give only scheme, host and port, e.g. http://localhost:3001`,
    );
  }
  if (url.protocol === "http:" && !isLoopback(url.hostname) && !allowPlaintext) {
    throw new Error(
      `${name} uses http:// on a non-local host, which would send the internal token in cleartext; ` +
        `use https:// or set ${ALLOW_PLAINTEXT_ENV}=true on a trusted private network`,
    );
  }
  return url.origin;
}

/** Full URL of a HotelService endpoint, e.g. hotelUrl("/api/v1/rooms/release"). */
export function hotelUrl(path: string): string {
  return `${serverConfig.HOTEL_SERVICE_URL.replace(/\/+$/, "")}${path}`;
}
