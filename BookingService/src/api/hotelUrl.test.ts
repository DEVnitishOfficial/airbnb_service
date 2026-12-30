import { describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({
  serverConfig: { HOTEL_SERVICE_URL: "http://hotel-service:3001/" },
}));

import { ALLOW_PLAINTEXT_ENV, assertServiceBaseUrl, hotelUrl } from "./hotelUrl";

const NAME = "HOTEL_SERVICE_URL";

describe("hotelUrl", () => {
  it("joins the configured base and the endpoint path without a double slash", () => {
    expect(hotelUrl("/api/v1/rooms/release")).toBe(
      "http://hotel-service:3001/api/v1/rooms/release",
    );
  });
});

describe("assertServiceBaseUrl", () => {
  it.each([
    ["http://localhost:3001", "http://localhost:3001"],
    ["http://127.0.0.1:3001/", "http://127.0.0.1:3001"],
    ["http://[::1]:3001", "http://[::1]:3001"],
    ["https://hotel.internal", "https://hotel.internal"],
    ["https://hotel-service:3001/", "https://hotel-service:3001"],
  ])("accepts %s as origin %s", (value, origin) => {
    expect(assertServiceBaseUrl(NAME, value, false)).toBe(origin);
  });

  it.each([
    ["no scheme", "hotel-service:3001"],
    ["wrong scheme", "ftp://hotel-service"],
    ["not a URL", "not a url"],
    ["userinfo", "https://someone@hotel-service"],
    ["query", "https://hotel-service?x=1"],
    ["fragment", "https://hotel-service#x"],
    // The value the old .env.example used: hotelUrl would append a second path
    ["the old full endpoint", "http://localhost:3001/api/v1/rooms/available"],
    ["a base path", "https://hotel-service/api"],
  ])("rejects a value with %s, naming the variable", (_, value) => {
    expect(() => assertServiceBaseUrl(NAME, value, false)).toThrow(/HOTEL_SERVICE_URL/);
  });

  it("refuses http:// to a remote host unless plaintext is explicitly allowed", () => {
    expect(() => assertServiceBaseUrl(NAME, "http://hotel-service:3001", false)).toThrow(
      ALLOW_PLAINTEXT_ENV,
    );
    expect(assertServiceBaseUrl(NAME, "http://hotel-service:3001", true)).toBe(
      "http://hotel-service:3001",
    );
  });

  it("reads the opt-in from the environment by default", () => {
    vi.stubEnv(ALLOW_PLAINTEXT_ENV, "true");
    try {
      expect(assertServiceBaseUrl(NAME, "http://hotel-service:3001")).toBe(
        "http://hotel-service:3001",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
