import "server-only";

/**
 * Where the API gateway listens. The browser never calls it directly: pages
 * render on the server, and the few browser calls go through this app's own
 * route handlers, which attach the session token.
 */
export const GATEWAY_URL = (process.env.GATEWAY_URL ?? "http://localhost:3000").replace(/\/+$/, "");

/** Each gateway call gives up after this; the gateway itself stops at 8 s. */
export const GATEWAY_TIMEOUT_MS = 10_000;

export const SESSION_COOKIE = "sw_session";

/** Secure cookies everywhere except `next dev`; browsers accept them on http://localhost. */
export const SECURE_COOKIES = process.env.NODE_ENV === "production";
